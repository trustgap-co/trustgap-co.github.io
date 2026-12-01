import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, BUYER, adminLogin } from './helpers.js';
import { createContext } from '../src/context.js';

// Pay by bank transfer: a temporary account number per payment attempt (simulator in tests).

async function transferOrder(t, env = {}) {
  Object.assign(t.env, env);
  const deal = await createDeal(t, await onboardSeller(t));
  const accept = await t.post(`/api/deals/${deal.token}/accept`, { penalty_acknowledged: true, terms_accepted: true });
  const total = (await t.get(`/api/deals/${deal.token}`)).data.deal.price.total;
  const r = await t.post(`/api/deals/${deal.token}/pay`, { ...BUYER, checkout_id: accept.data.checkout_id, expected_total: total, pay_method: 'transfer' });
  return { deal, r, total, trackToken: r.data.track_token };
}
const account = (t, token) => t.get(`/api/track/${token}`).then((x) => x.data.order.transfer);
const bankSends = (t, txRef, naira) => t.post(`/mock/transfer/${txRef}`, { amount: String(naira) });
const latestRef = async (t) => (await t.one('SELECT tx_ref FROM transfer_accounts ORDER BY id DESC LIMIT 1')).tx_ref;
const adminToken = async (t) => (await adminLogin(t));

test('the buyer gets an account number on their tracking page and by SMS; the right amount pays the order', async () => {
  const t = boot();
  const { r, total, trackToken } = await transferOrder(t);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.payment_url, /track\.html\?t=.+&pay=transfer$/);
  const a = await account(t, trackToken);
  assert.equal(a.amount, total);
  assert.match(a.account_number, /^\d{10}$/);
  assert.equal(a.expired, false);
  assert.ok(a.test_bank_url.includes('/mock/transfer/'));
  const sms = await t.one("SELECT sms FROM outbox WHERE event = 'transfer_account'");
  assert.match(sms.sms, new RegExp(a.account_number));
  assert.match(sms.sms, /exactly ₦/);
  // Asking again gives the same number while it's valid.
  assert.equal((await t.post(`/api/track/${trackToken}/transfer-account`)).data.transfer.account_number, a.account_number);
  assert.equal((await t.one('SELECT COUNT(*) n FROM transfer_accounts')).n, 1);

  await bankSends(t, await latestRef(t), total / 100);
  const track = (await t.get(`/api/track/${trackToken}`)).data.order;
  assert.equal(track.status, 'paid');
  assert.equal(track.pay_method, 'transfer');
  assert.equal(track.transfer, null);
  assert.equal((await t.one("SELECT status FROM transfer_accounts")).status, 'paid');
});

test('an expired number is replaced, and money sent to the old one still pays the order', async () => {
  const t = boot();
  const { total, trackToken } = await transferOrder(t);
  const oldRef = await latestRef(t);
  t.advanceHours(1.1);
  assert.equal((await account(t, trackToken)).expired, true);
  const fresh = (await t.post(`/api/track/${trackToken}/transfer-account`)).data.transfer;
  assert.equal(fresh.expired, false);
  assert.notEqual(await latestRef(t), oldRef);
  // The buyer had already sent money to the first number, a little late.
  await bankSends(t, oldRef, total / 100);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.status, 'paid');
});

test('too little: nothing moves, the buyer is told to stop, staff are alerted; a refund keeps the order payable', async () => {
  const t = boot({ ADMIN_ALERT_PHONE: '08030000000' });
  const { total, trackToken } = await transferOrder(t);
  const ref = await latestRef(t);
  await bankSends(t, ref, total / 100 - 1000);
  let track = (await t.get(`/api/track/${trackToken}`)).data.order;
  assert.equal(track.status, 'awaiting_payment');
  assert.deepEqual(track.payment_review.map((x) => [x.reason, x.got]), [['amount', total - 100000]]);
  assert.equal(track.can_retry_payment, false);
  assert.equal(track.transfer, null);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'payment_review_buyer'")).sms, /don’t send any more money/);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'staff_alert_payment'")).sms, /but the deal is/);
  // No new number and no card retry while a person checks it.
  assert.equal((await t.post(`/api/track/${trackToken}/transfer-account`)).status, 409);
  assert.equal((await t.post(`/api/track/${trackToken}/retry`)).status, 409);
  // The timers don't cancel an order that's under review.
  t.advanceHours(5);
  await t.scheduled();
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.status, 'awaiting_payment');

  const token = await adminToken(t);
  const order = await t.one('SELECT id FROM orders');
  const view = (await t.get(`/api/admin/orders/${order.id}`, token)).data;
  assert.equal(view.order.payment_review.length, 1);
  assert.equal(view.transfer_accounts[0].status, 'review');
  assert.equal((await t.post(`/api/admin/orders/${order.id}/payment-review`, { tx_ref: ref, action: 'accept' }, token)).status, 400, 'too little can’t be accepted');
  const done = await t.post(`/api/admin/orders/${order.id}/payment-review`, { tx_ref: ref, action: 'refund' }, token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.deepEqual(done.data.payment_review, []);
  const refund = await t.one("SELECT amount, status FROM ledger WHERE kind = 'buyer_refund'");
  assert.equal(refund.amount, total - 100000);
  assert.equal((await t.post(`/api/admin/orders/${order.id}/payment-review`, { tx_ref: ref, action: 'refund' }, token)).status, 409, 'never refunded twice');
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'payment_review_refund'")).sms, /is being refunded to your/);
  // The buyer can now pay the right amount to a new number.
  const again = (await t.post(`/api/track/${trackToken}/transfer-account`)).data.transfer;
  assert.ok(again.account_number);
});

test('too much: accepted by staff, the order is paid and the extra is refunded', async () => {
  const t = boot();
  const { total, trackToken } = await transferOrder(t);
  const ref = await latestRef(t);
  await bankSends(t, ref, total / 100 + 500);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.status, 'awaiting_payment');
  const token = await adminToken(t);
  const order = await t.one('SELECT id FROM orders');
  const done = await t.post(`/api/admin/orders/${order.id}/payment-review`, { tx_ref: ref, action: 'accept' }, token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.order_status, 'paid');
  assert.equal((await t.one("SELECT amount FROM ledger WHERE kind = 'collected'")).amount, total + 50000);
  assert.equal((await t.one("SELECT amount FROM ledger WHERE kind = 'buyer_refund'")).amount, 50000);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.payment_review.length, 0);
});

test('money arriving on an old number after the order was paid is put up for a refund', async () => {
  const t = boot();
  const { total, trackToken } = await transferOrder(t);
  const first = await latestRef(t);
  t.advanceHours(1.1);
  await t.post(`/api/track/${trackToken}/transfer-account`);
  await bankSends(t, await latestRef(t), total / 100);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.status, 'paid');
  await bankSends(t, first, total / 100);
  const track = (await t.get(`/api/track/${trackToken}`)).data.order;
  assert.equal(track.status, 'paid');
  assert.deepEqual(track.payment_review.map((x) => x.reason), ['paid_twice']);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'payment_review_buyer'")).sms, /already paid/);
});

test('switched off: the buyer is told to pay by card', async () => {
  const t = boot({ PAY_BY_TRANSFER: 'false' });
  const { r } = await transferOrder(t);
  assert.equal(r.status, 503);
  assert.match(r.data.error, /pay with card/);
  assert.equal((await t.get('/api/config')).data.pay_by_transfer, false);
});

let realFetch;
beforeEach(() => (realFetch = globalThis.fetch));
afterEach(() => (globalThis.fetch = realFetch));

test('Flutterwave: the dynamic account request, and a bank-transfer webhook read as a payment', async () => {
  const t = boot({ PAYMENT_PROVIDER: 'flutterwave', FLW_SECRET_KEY: 'FLWSECK_TEST-abc', FLW_WEBHOOK_HASH: 'hook-secret' });
  const ctx = createContext(t.env, { waitUntil: () => {} });
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ status: 'success', data: { account_number: '7824822527', bank_name: 'WEMA BANK', flw_ref: 'FLW-1', expiry_date: '2026-11-07 15:00:00' } }), { status: 200 });
  };
  const a = await ctx.payments.createTransferAccount({ order: { amount: 5_150_000, buyer_email: 'b@x.ng', buyer_name: 'Chioma Ngozi Okafor', buyer_phone: '+2348091234567' }, txRef: 'TGTX-1' });
  assert.equal(sent.url, 'https://api.flutterwave.com/v3/virtual-account-numbers');
  assert.equal(sent.body.amount, 51500);
  assert.equal(sent.body.is_permanent, false);
  assert.equal(sent.body.tx_ref, 'TGTX-1');
  assert.equal(sent.body.narration, 'TrustGap');
  assert.equal(sent.body.lastname, 'Ngozi Okafor');
  assert.equal(sent.body.phonenumber, '08091234567');
  assert.equal(a.accountNumber, '7824822527');
  assert.equal(a.bankName, 'WEMA BANK');
  assert.ok(a.expiresAt instanceof Date);
  const hint = await ctx.payments.parseWebhook(new Request('https://x', { headers: { 'verif-hash': 'hook-secret' } }),
    { event: 'charge.completed', data: { tx_ref: 'TGTX-1', payment_type: 'bank_transfer', account_number: '0123456789' } });
  assert.deepEqual(hint, { kind: 'charge', txRef: 'TGTX-1' });
});

test('Flutterwave: with bank transfer on, a buyer checkout is card only (debt payments keep every option)', async () => {
  const t = boot({ PAYMENT_PROVIDER: 'flutterwave', FLW_SECRET_KEY: 'FLWSECK_TEST-abc', PAY_BY_TRANSFER: 'true' });
  const ctx = createContext(t.env, { waitUntil: () => {} });
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify({ status: 'success', data: { link: 'https://checkout.test/x' } }), { status: 200 }); };
  const order = { tx_ref: 'TGTX-2', amount: 100000, buyer_email: 'b@x.ng', buyer_phone: '+2348091234567', buyer_name: 'A B', ref: 'TG-1' };
  await ctx.payments.createCheckout({ order, title: 'Phone', buyerOrder: true });
  await ctx.payments.createCheckout({ order, title: 'Debt' });
  assert.equal(bodies[0].payment_options, 'card');
  assert.equal(bodies[1].payment_options, undefined);
  const off = createContext({ ...t.env, PAY_BY_TRANSFER: 'false' }, { waitUntil: () => {} });
  await off.payments.createCheckout({ order, title: 'Phone', buyerOrder: true });
  assert.equal(bodies[2].payment_options, undefined, 'transfer off: Flutterwave’s checkout offers everything');
});
