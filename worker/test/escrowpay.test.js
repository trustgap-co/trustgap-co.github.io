import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, BUYER, SELLER, login, adminLogin } from './helpers.js';
import { hmacHex } from '../src/lib/crypto.js';
import { createContext } from '../src/context.js';
import { sendTransfer } from '../src/core/orders.js';
import { escrowPayFee, debtCharge } from '../src/providers/payments/escrowpay.js';
import { businessNamesMatch } from '../src/lib/names.js';

// EscrowPay (PAYMENT_PROVIDER = escrowpay), against a fake EscrowPay API that answers like the
// documented one: { message, data }, kobo amounts, PAR_/PAC_/PAM_/TXN_/RLS_/RFD_ ids.

const SECRET = 'whsec_test';
const ENV = { PAYMENT_PROVIDER: 'escrowpay', ESCROWPAY_API_KEY: 'ep_test_sk_abc', ESCROWPAY_WEBHOOK_SECRET: SECRET };
const PEOPLE = {
  '11111111111': { dob: '1990-01-15', first_name: 'ADEBAYO', middle_name: 'OLUWASEUN', last_name: 'JOHN' },
  '22222222222': { dob: '1994-06-02', first_name: 'CHIOMA', middle_name: 'NGOZI', last_name: 'OKAFOR' },
};
const ACCOUNTS = { '0000000001': 'ADEBAYO OLUWASEUN JOHN', '0000000002': 'CHIOMA NGOZI OKAFOR', '0000000003': 'MUSA IBRAHIM BELLO', '0000000009': 'ADEBAYO STORES LTD' };

let realFetch;
let ep;
beforeEach(() => {
  realFetch = globalThis.fetch;
  ep = fakeEscrowPay();
  globalThis.fetch = ep.fetch;
});
afterEach(() => (globalThis.fetch = realFetch));

// Answers in the shapes the real sandbox returned (checked against it on 28 November 2026).
function fakeEscrowPay({ feePayer = 'business', liveRefunds = true, payoutStatus = 'completed' } = {}) {
  const calls = [];
  const txns = {};
  const records = {};
  const moves = {};
  const payouts = {};
  const parties = {}; // external_reference → party
  const identities = new Set();
  let n = 0;
  const id = (p) => `${p}_${++n}`;
  const reply = (data, status = 200) => new Response(JSON.stringify({ success: true, message: 'ok', data }), { status, headers: { 'Content-Type': 'application/json' } });
  const fail = (status, code, message, data) => new Response(JSON.stringify({ detail: { code, message, ...(data ? { data } : {}) } }), { status, headers: { 'Content-Type': 'application/json' } });
  const verifyFailed = (reason) => fail(422, 'identity_verification_failed', `Identity verification did not succeed; party was not created (${reason}).`,
    { party: null, identity: { verification_status: 'failed', verification_reason: reason, verification_details: null } });
  const fee = (amount) => Math.ceil(Math.min(amount, 25_000_000) * 0.015 + Math.max(0, amount - 25_000_000) * 0.0125) + 15_000;
  async function fetch(url, init = {}) {
    const u = new URL(url);
    assert.equal(u.origin, 'https://production-business-api.escrowpay.app');
    const path = u.pathname.replace('/api/v1', '');
    const body = init.body ? JSON.parse(init.body) : null;
    const headers = new Headers(init.headers);
    assert.equal(headers.get('X-API-Key'), 'ep_test_sk_abc');
    calls.push({ method: init.method || 'GET', path, query: u.search, body, idem: headers.get('Idempotency-Key') });
    let m;
    if (path === '/banks') return reply({ environment: 'test', banks: [{ bank_code: '058', bank_name: 'Guaranty Trust Bank' }, { bank_code: '044', bank_name: 'Access Bank' }] });
    if (path === '/bank-accounts/resolve') {
      return ACCOUNTS[body.account_number] ? reply({ account_name: ACCOUNTS[body.account_number], status: 'verified' }) : fail(422, 'destination_invalid', 'Account could not be resolved.');
    }
    if (path === '/parties' && u.searchParams.get('external_reference')) {
      const p = parties[u.searchParams.get('external_reference')];
      return reply({ items: p ? [p] : [], meta: { page: 1 } });
    }
    if (path === '/parties/onboard') {
      if (!body.consent) return fail(400, 'validation_error', 'consent must be true to onboard a party.');
      const key = `${body.type}:${body.identifier}`;
      if (identities.has(key)) return fail(409, 'identity_already_exists', 'An identity with this identifier already exists in this environment.');
      let identity;
      if (body.type === 'business_registration') {
        if (body.identifier !== 'RC1234567' || body.company_type !== 'rc') return verifyFailed('not_found');
        if (body.email !== SELLER.email) return verifyFailed('data_mismatch');
        identity = { verification_status: 'verified', verification_details: { company_name: 'ADEBAYO STORES LIMITED', company_status: 'ACTIVE' } };
      } else {
        if (!body.date_of_birth) return fail(422, 'date_of_birth_required', 'date_of_birth is required.');
        const p = PEOPLE[body.identifier];
        if (!p) return verifyFailed('not_found');
        if (p.dob !== body.date_of_birth) return verifyFailed('data_mismatch');
        identity = { verification_status: 'verified', verification_details: { full_name: `${p.first_name} ${p.middle_name} ${p.last_name}`, first_name: p.first_name, date_of_birth: p.dob } };
      }
      identities.add(key);
      const party = { id: body.type === 'business_registration' ? 'PAR_BIZ' : `PAR_${body.identifier.slice(-4)}`, external_reference: body.external_reference, identity };
      parties[body.external_reference] = party;
      return reply({ party, identity, billing: { charged: false, waived: true }, status: 'ok' }, 201);
    }
    if (path === '/payout-accounts') return reply({ id: 'PAC_' + body.account_number.slice(-4), status: 'verified', resolved_account_name: ACCOUNTS[body.account_number] }, 201);
    if ((m = path.match(/^\/payout-accounts\/(PAC_\w+)\/verify$/))) return reply({ id: m[1], status: 'verified' });
    if (path === '/transactions') {
      const t = { id: id('TXN'), status: 'draft', version: 1, funded_minor: 0, released_minor: 0, refunded_minor: 0, ...body };
      txns[t.id] = t;
      records[t.id] = [];
      return reply(t, 201);
    }
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/activate$/))) {
      txns[m[1]].status = 'pending_funding';
      txns[m[1]].version++;
      return reply(txns[m[1]]);
    }
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/payment-accounts$/))) {
      if (txns[m[1]].status === 'draft') return fail(409, 'invalid_state', 'Transaction must be activated first');
      const pa = { id: id('PAM'), transaction_id: m[1], status: 'active', account_number: '90' + String(n).padStart(8, '0'), bank_code: '000', expected_amount_minor: body.expected_amount_minor, expires_at: body.expires_at };
      txns[m[1]].account = pa;
      return reply(pa, 201);
    }
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/checkout-sessions$/))) {
      const t = txns[m[1]];
      return reply({ id: id('CSN'), status: 'open', allowed_channels: ['bank_transfer'], payment_instructions: { payment_account_id: t.account.id, account_number: t.account.account_number, bank_code: '000',
        account_name: 'Tubalcain Ads Enterprise', amount_minor: t.amount_minor + (feePayer === 'payer' ? fee(t.amount_minor) : 0), currency: 'NGN', expires_at: t.account.expires_at },
        hosted_url: 'https://business.escrowpay.app/checkout/TOKEN_' + m[1] }, 201);
    }
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/funding-records$/))) {
      const items = records[m[1]];
      return reply({ items, meta: { page: 1 }, totals: { verified_minor: items.reduce((a, r) => a + r.amount_minor, 0), currency: 'NGN' } });
    }
    if ((m = path.match(/^\/transactions\/(TXN_\d+)$/))) return reply(txns[m[1]]);
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/(releases|refunds)$/))) {
      if (txns[m[1]].status === 'pending_funding') return fail(422, `${m[2] === 'releases' ? 'release' : 'refund'}_unavailable`, `Transaction in 'pending_funding' cannot be ${m[2] === 'releases' ? 'released' : 'refunded'}.`);
      const t = txns[m[1]];
      const held = t.funded_minor - t.released_minor - t.refunded_minor;
      if (body.amount_minor > held) return fail(422, 'insufficient_escrow_balance', 'Amount exceeds the held balance.');
      // As the sandbox does: the commission comes out of each release.
      const commission = m[2] === 'releases' ? Math.floor((body.amount_minor * (t.marketplace_commission_bps || 0)) / 10_000) : 0;
      if (m[2] === 'refunds' && !liveRefunds) return fail(422, 'provider_unavailable', 'Refunds to the original bank transfer are not available yet.');
      // As the sandbox does: a release is completed at once (into the wallet); a refund is processed.
      const mv = { id: id(m[2] === 'releases' ? 'RLS' : 'RFD'), transaction_id: m[1], status: m[2] === 'releases' ? 'completed' : 'processing', marketplace_commission_minor: commission, net_minor: body.amount_minor - commission, ...body };
      if (m[2] === 'releases') t.released_minor += body.amount_minor; else t.refunded_minor += body.amount_minor;
      moves[mv.id] = mv;
      return reply(mv, 201);
    }
    if ((m = path.match(/^\/(releases|refunds)\/((RLS|RFD)_\d+)$/))) return reply(moves[m[2]]);
    if (path === '/releases') return reply({ items: Object.values(moves).filter((mv) => mv.id.startsWith('RLS') && mv.transaction_id === u.searchParams.get('transaction_id')), meta: { page: 1 } });
    if ((m = path.match(/^\/transactions\/(TXN_\d+)\/cancel$/))) {
      const t = txns[m[1]];
      if (t.funded_minor > 0) return fail(422, 'invalid_state', 'Funded transactions cannot be cancelled.');
      if (body.version !== t.version) return fail(409, 'version_conflict', 'Stale version.');
      t.status = 'cancelled';
      t.version++;
      return reply(t);
    }
    if (path === '/wallets') return reply({ items: [{ id: 'WLT_1', currency: 'NGN', enabled: true }], meta: { page: 1 } });
    if (path === '/wallets/WLT_1/payouts') {
      // With transaction_id: at most what was released to that transaction's beneficiary, less commission.
      if (body.transaction_id) {
        const released = Object.values(moves).filter((mv) => mv.id.startsWith('RLS') && mv.transaction_id === body.transaction_id).reduce((a, mv) => a + mv.net_minor, 0);
        const paid = Object.values(payouts).filter((p) => p.transaction_id === body.transaction_id && p.status !== 'failed').reduce((a, p) => a + p.amount_minor, 0);
        if (body.amount_minor > released - paid) return fail(422, 'destination_ineligible', 'Payout amount exceeds beneficiary-eligible balance after marketplace commission.');
      }
      const p = { id: id('POT'), status: payoutStatus, fee_minor: body.amount_minor > 5_000_000 ? 7000 : 4000, ...body };
      payouts[p.id] = p;
      return reply(p, 201);
    }
    if ((m = path.match(/^\/payouts\/(POT_\d+)$/))) return reply(payouts[m[1]]);
    return new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 });
  }
  return {
    fetch,
    calls,
    txns,
    moves,
    payouts,
    // The buyer's bank sends money to a payment account.
    fund(txnId, paymentAccountId, amount) {
      records[txnId].push({ id: id('FND'), payment_account_id: paymentAccountId, amount_minor: amount, currency: 'NGN', status: 'verified' });
      txns[txnId].status = 'funded';
      txns[txnId].funded_minor += amount - (feePayer === 'business' ? fee(amount) : 0); // the fee is taken when the money arrives
    },
    find: (method, re) => calls.filter((c) => c.method === method && re.test(c.path)),
  };
}

async function webhook(t, event, { secret = SECRET, eventId = event.id } = {}) {
  const raw = JSON.stringify(event);
  const ts = Math.floor((Date.now() + t.clock.offsetMs) / 1000);
  const sig = `t=${ts},v1=${await hmacHex(secret, `${ts}.${raw}`)}`;
  const res = await realFetchless(t, raw, { 'EscrowPay-Signature': sig, 'EscrowPay-Event-Id': eventId, 'EscrowPay-Delivery-Id': 'WHDL_1' });
  return res;
}
// The test helper sends JSON bodies; a webhook must be sent as exact bytes.
async function realFetchless(t, raw, headers) {
  const worker = (await import(process.env.WORKER_ENTRY || '../src/index.js')).default;
  const res = await worker.fetch(new Request('https://api.test/webhooks/escrowpay', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw }), t.env, { waitUntil: () => {} });
  return { status: res.status, text: await res.text() };
}

const BUYER_ID = { buyer_id_type: 'bvn', buyer_id_number: '22222222222', buyer_dob: '1994-06-02', buyer_id_consent: true };

async function placeOrder(t, dealToken, extra = {}) {
  const accept = await t.post(`/api/deals/${dealToken}/accept`, { penalty_acknowledged: true, terms_accepted: true });
  const total = (await t.get(`/api/deals/${dealToken}`)).data.deal.price.total;
  return t.post(`/api/deals/${dealToken}/pay`, { ...BUYER, checkout_id: accept.data.checkout_id, expected_total: total, ...extra });
}

async function riderDeliver(t, sellerToken, order, pin) {
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box' }, sellerToken);
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  return t.post(`/api/rider/${rt}/pin`, { pin });
}

test('EscrowPay end to end: verified seller and buyer, held at the bank, paid on webhook, released to the seller', async () => {
  const t = boot(ENV);
  const config = (await t.get('/api/config')).data;
  assert.equal(config.card_payments, false);
  assert.equal(config.buyer_verification, true);
  assert.equal(config.pay_by_transfer, true);

  const sellerToken = await onboardSeller(t);
  const seller = await t.one('SELECT * FROM sellers');
  assert.equal(seller.escrow_party_id, 'PAR_1111');
  assert.equal(seller.id_last4, '1111');
  assert.ok(!JSON.stringify(seller).includes('11111111111'), 'the NIN is never stored');
  const ref = ep.find('POST', /^\/parties\/onboard$/)[0].body.external_reference;
  assert.match(ref, /^tg-nin-[0-9a-f]{40}$/, 'a keyed fingerprint, not the NIN');
  const deal = await createDeal(t, sellerToken);

  // No NIN or BVN yet: the buyer is asked for one (once).
  const missing = await placeOrder(t, deal.token);
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /NIN or BVN/);
  const wrongDob = await placeOrder(t, deal.token, { ...BUYER_ID, buyer_dob: '1994-06-03' });
  assert.match(wrongDob.data.error, /don’t match the official record/);

  const r = await placeOrder(t, deal.token, BUYER_ID);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.payment_url, /&pay=transfer$/);
  const order = await t.one('SELECT * FROM orders');
  assert.equal(order.buyer_party_id, 'PAR_2222');
  assert.equal(order.pay_method, 'transfer');

  // One transaction for the order: buyer pays, seller receives, TrustGap releases.
  const [create] = ep.find('POST', /^\/transactions$/);
  assert.equal(create.idem, `tg-order-${order.ref}-create-retain_in_wallet`);
  assert.deepEqual(
    { ...create.body, description: undefined, metadata: undefined },
    {
      type: 'standard', amount_minor: order.amount, currency: 'NGN', funding_mode: 'exact',
      payer: { party_type: 'party', party_id: 'PAR_2222' }, beneficiary: { party_type: 'party', party_id: 'PAR_1111' },
      release_policy: 'manual_only', refund_policy: 'manual_only', payout_preference: 'retain_in_wallet', payout_account_id: 'PAC_1111',
      marketplace_commission_bps: Math.floor(((order.amount - escrowPayFee(order.amount) - order.seller_payout) * 10000) / (order.amount - escrowPayFee(order.amount))),
      external_reference: order.ref, description: undefined, metadata: undefined,
    },
  );
  assert.match(order.escrow_txn_id, /^TXN_/);
  assert.equal(ep.find('POST', /\/activate$/).length, 1);
  const [pa] = ep.find('POST', /\/payment-accounts$/);
  assert.equal(pa.body.expected_amount_minor, order.amount);
  assert.ok(pa.idem.startsWith('tg-pa-TGTX-'));
  const acct = await t.one('SELECT * FROM transfer_accounts');
  assert.equal(acct.bank_name, 'EscrowPay test bank');
  assert.equal(acct.account_name, 'EscrowPay / Tubalcain Ads Enterprise', 'the name the buyer’s bank will show');
  const paymentAccountId = acct.provider_ref.split('|')[1];
  assert.match(paymentAccountId, /^PAM_/);
  // Test key: the buyer's page links to EscrowPay's hosted test checkout (the sandbox account is pretend).
  assert.equal((await t.get(`/api/track/${order.buyer_token}`)).data.order.transfer.test_bank_url, `https://business.escrowpay.app/checkout/TOKEN_${order.escrow_txn_id}`);

  // A webhook with a bad signature changes nothing.
  ep.fund(order.escrow_txn_id, paymentAccountId, order.amount);
  const funded = { id: 'WHEV_1', type: 'transaction.funded', api_version: '2026-01-01', created_at: new Date().toISOString(), object: 'transaction', object_id: order.escrow_txn_id, data: { object: { id: order.escrow_txn_id } } };
  assert.equal((await webhook(t, funded, { secret: 'wrong' })).status, 401);
  assert.equal((await t.one('SELECT status FROM orders')).status, 'awaiting_payment');

  assert.equal((await webhook(t, funded)).status, 200);
  assert.equal((await t.one('SELECT status FROM orders')).status, 'paid');
  assert.equal((await webhook(t, funded)).text, 'ok (already handled)');
  assert.equal((await t.one('SELECT COUNT(*) n FROM escrowpay_events')).n, 1);

  // Delivered and accepted: a release of the seller's amount, straight away (no settlement wait).
  const track = (await t.get(`/api/track/${order.buyer_token}`)).data;
  assert.equal((await riderDeliver(t, sellerToken, order, track.order.pin)).status, 200);
  assert.equal((await t.post(`/api/track/${order.buyer_token}/accept`)).status, 200);
  const [release] = ep.find('POST', /\/releases$/);
  assert.equal(release.path, `/transactions/${order.escrow_txn_id}/releases`);
  // Everything held is released; after EscrowPay's commission the seller gets at least their amount
  // (a few naira more at most), and the commission is TrustGap's share.
  const txn = ep.txns[order.escrow_txn_id];
  assert.equal(release.body.amount_minor, txn.funded_minor);
  const done = Object.values(ep.moves).find((mv) => mv.amount_minor === release.body.amount_minor);
  assert.ok(done.net_minor >= order.seller_payout && done.net_minor - order.seller_payout < 1000, `seller nets ${done.net_minor}`);
  assert.equal(done.marketplace_commission_minor + done.net_minor, txn.funded_minor);
  const payout = await t.one("SELECT * FROM ledger WHERE kind = 'seller_payout'");
  assert.equal(release.idem, `trustgap-${payout.transfer_ref}-release`);
  assert.equal(payout.escrow_release_id, done.id);
  // The release only reaches TrustGap's wallet: the seller is then paid from it, to their payout
  // account, for exactly their amount, tied to the transaction.
  const [paid] = ep.find('POST', /^\/wallets\/WLT_1\/payouts$/);
  assert.deepEqual([paid.body.amount_minor, paid.body.payout_account_id, paid.body.transaction_id, paid.idem],
    [order.seller_payout, 'PAC_1111', order.escrow_txn_id, `trustgap-${payout.transfer_ref}-payout`]);
  assert.equal(payout.status, 'success', 'the sandbox completes payouts at once');
  assert.match(payout.provider_ref, /^payout:POT_\d+$/);
});

test('a seller payout still processing at EscrowPay counts as paid only once EscrowPay says completed', async () => {
  ep = fakeEscrowPay({ payoutStatus: 'processing' });
  globalThis.fetch = ep.fetch;
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  await placeOrder(t, (await createDeal(t, sellerToken)).token, BUYER_ID);
  const order = await t.one('SELECT * FROM orders');
  ep.fund(order.escrow_txn_id, (await t.one('SELECT provider_ref FROM transfer_accounts')).provider_ref.split('|')[1], order.amount);
  await webhook(t, { id: 'WHEV_P1', type: 'transaction.funded', object_id: order.escrow_txn_id, data: { object: { id: order.escrow_txn_id } } });
  const track = (await t.get(`/api/track/${order.buyer_token}`)).data;
  await riderDeliver(t, sellerToken, order, track.order.pin);
  await t.post(`/api/track/${order.buyer_token}/accept`);
  const row = await t.one("SELECT * FROM ledger WHERE kind = 'seller_payout'");
  assert.equal(row.status, 'submitted');
  const potId = row.provider_ref.split(':')[1];
  ep.payouts[potId].status = 'completed';
  await webhook(t, { id: 'WHEV_P2', type: 'payout.completed', object: 'payout', object_id: potId, data: { object: { id: potId } } });
  assert.equal((await t.one("SELECT status FROM ledger WHERE kind = 'seller_payout'")).status, 'success');
});

test('a failed payout is tried again without releasing twice', async () => {
  ep = fakeEscrowPay({ payoutStatus: 'failed' });
  globalThis.fetch = ep.fetch;
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  await placeOrder(t, (await createDeal(t, sellerToken)).token, BUYER_ID);
  const order = await t.one('SELECT * FROM orders');
  ep.fund(order.escrow_txn_id, (await t.one('SELECT provider_ref FROM transfer_accounts')).provider_ref.split('|')[1], order.amount);
  await webhook(t, { id: 'WHEV_F1', type: 'transaction.funded', object_id: order.escrow_txn_id, data: { object: { id: order.escrow_txn_id } } });
  const track = (await t.get(`/api/track/${order.buyer_token}`)).data;
  await riderDeliver(t, sellerToken, order, track.order.pin);
  await t.post(`/api/track/${order.buyer_token}/accept`);
  const row = await t.one("SELECT * FROM ledger WHERE kind = 'seller_payout'");
  assert.equal(row.status, 'failed');
  ep.payouts[Object.keys(ep.payouts)[0]].status = 'failed';
  const retried = await sendTransfer(createContext(t.env, { waitUntil: () => {} }), row.id);
  assert.equal(retried.transfer_ref, `TGT-${row.id}-2`);
  assert.equal(ep.find('POST', /\/releases$/).length, 1, 'released once');
  assert.equal(ep.find('POST', /^\/wallets\/WLT_1\/payouts$/).length, 2, 'paid out again');
});

test('a returning buyer leaves the ID fields empty: the same EscrowPay party, no second check', async () => {
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  assert.equal((await placeOrder(t, (await createDeal(t, sellerToken)).token, BUYER_ID)).status, 200);
  const second = await placeOrder(t, (await createDeal(t, sellerToken)).token);
  assert.equal(second.status, 200, JSON.stringify(second.data));
  assert.equal(ep.find('POST', /^\/parties\/onboard$/).filter((c) => c.body.type === 'bvn').length, 1);
  assert.deepEqual((await t.db('SELECT buyer_party_id FROM orders')).map((o) => o.buyer_party_id), ['PAR_2222', 'PAR_2222']);
  const known = await t.one('SELECT * FROM escrow_buyers');
  assert.equal(known.verified_name, 'CHIOMA NGOZI OKAFOR');
  assert.equal(known.id_type, 'bvn');
  // Someone else typing that phone number with another name doesn't get the verified buyer's party.
  const other = await placeOrder(t, (await createDeal(t, sellerToken)).token, { buyer_name: 'Musa Bello', refund_account_number: '0000000003' });
  assert.match(other.data.error, /verified under a different name/);
});

test('buyer identity checks are limited to 3 a day per phone number', async () => {
  const t = boot(ENV);
  const deal = await createDeal(t, await onboardSeller(t));
  for (let i = 0; i < 3; i++) assert.equal((await placeOrder(t, deal.token, { ...BUYER_ID, buyer_dob: '2000-01-01' })).status, 400);
  const fourth = await placeOrder(t, deal.token, BUYER_ID);
  assert.equal(fourth.status, 429);
});

test('no card with EscrowPay: card retry and card debt payment are refused with a clear message', async () => {
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  const r = await placeOrder(t, (await createDeal(t, sellerToken)).token, { ...BUYER_ID, pay_method: 'card' });
  assert.match(r.data.payment_url, /&pay=transfer$/, 'card asked for, bank transfer given');
  const order = await t.one('SELECT * FROM orders');
  assert.match((await t.post(`/api/track/${order.buyer_token}/retry`)).data.error, /Card payments aren’t available/);
});

test('a seller pays what they owe by bank transfer to an account number of their own; it all goes to TrustGap', async () => {
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  await t.env.DB.prepare('UPDATE sellers SET amount_owed = 500000').run();
  const r = await t.post('/api/seller/debt/pay', {}, sellerToken);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const tf = r.data.transfer;
  assert.equal(tf.owed, 500000);
  assert.equal(tf.amount, debtCharge(500000));
  assert.ok(tf.amount - escrowPayFee(tf.amount) >= 500000 && tf.fee < 30000, `charge ${tf.amount}`);
  assert.match(tf.account_number, /^90/);
  assert.match(tf.test_url, /^https:\/\/business\.escrowpay\.app\/checkout\//);
  const [create] = ep.find('POST', /^\/transactions$/);
  assert.deepEqual([create.body.payer.party_id, create.body.beneficiary.party_id, create.body.marketplace_commission_bps, create.body.payout_preference],
    ['PAR_1111', 'PAR_1111', 10000, 'retain_in_wallet']);
  // Asking again gives the same account number while it's open.
  assert.equal((await t.post('/api/seller/debt/pay', {}, sellerToken)).data.transfer.account_number, tf.account_number);
  assert.equal(ep.find('POST', /^\/transactions$/).length, 1);

  // Not here yet.
  assert.equal((await t.post('/api/seller/debt/check', { tx_ref: tf.tx_ref }, sellerToken)).data.status, 'pending');
  const d = await t.one('SELECT * FROM debt_payments');
  ep.fund(d.escrow_txn_id, 'PAM_x', tf.amount);
  await webhook(t, { id: 'WHEV_D1', type: 'transaction.funded', object_id: d.escrow_txn_id, data: { object: { id: d.escrow_txn_id } } });
  assert.equal((await t.one('SELECT amount_owed FROM sellers')).amount_owed, 0);
  assert.equal((await t.one('SELECT status FROM debt_payments')).status, 'paid');
  const [rel] = ep.find('POST', /\/releases$/);
  assert.equal(rel.body.amount_minor, ep.txns[d.escrow_txn_id].funded_minor, 'everything into TrustGap’s wallet');
  assert.equal((await t.one("SELECT * FROM ledger WHERE kind = 'debt_recovered'")).amount, 500000);
  assert.equal((await t.post('/api/seller/debt/check', { tx_ref: tf.tx_ref }, sellerToken)).data.status, 'paid');
});

test('a buyer refund is an EscrowPay refund from the held money, keyed by the TrustGap reference', async () => {
  const t = boot(ENV);
  await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID);
  const order = await t.one('SELECT * FROM orders');
  const pam = (await t.one('SELECT provider_ref FROM transfer_accounts')).provider_ref.split('|')[1];
  // Before the money arrives, EscrowPay refuses: nothing can be refunded yet.
  await t.env.DB.prepare("INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (?, 'buyer_refund', 1, 'buyer', 'pending', ?)")
    .bind(order.id, new Date().toISOString()).run();
  const early = await sendTransfer(createContext(t.env, { waitUntil: () => {} }), (await t.one("SELECT id FROM ledger WHERE kind = 'buyer_refund'")).id);
  assert.equal(early.status, 'failed');
  assert.match(early.last_error, /cannot be refunded/);
  await t.env.DB.prepare("DELETE FROM ledger WHERE kind = 'buyer_refund'").run();
  ep.fund(order.escrow_txn_id, pam, order.amount);
  await t.env.DB.prepare("INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (?, 'buyer_refund', 120000, 'buyer', 'pending', ?)")
    .bind(order.id, new Date().toISOString()).run();
  const row = await t.one("SELECT id FROM ledger WHERE kind = 'buyer_refund'");
  const ctx = createContext(t.env, { waitUntil: () => {} });
  const sent = await sendTransfer(ctx, row.id);
  assert.equal(sent.status, 'submitted');
  assert.match(sent.provider_ref, /^refund:RFD_/);
  const call = ep.find('POST', /\/refunds$/).at(-1);
  assert.deepEqual([call.body.amount_minor, call.body.source, call.idem], [120000, 'escrow_held', `trustgap-TGT-${row.id}-1-refund`]);
});

test('where EscrowPay can’t refund to the original transfer yet, the buyer is refunded from the wallet to their refund account', async () => {
  ep = fakeEscrowPay({ liveRefunds: false });
  globalThis.fetch = ep.fetch;
  const t = boot(ENV);
  await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID);
  const order = await t.one('SELECT * FROM orders');
  ep.fund(order.escrow_txn_id, (await t.one('SELECT provider_ref FROM transfer_accounts')).provider_ref.split('|')[1], order.amount);
  await t.env.DB.prepare("INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (?, 'buyer_refund', 120000, 'buyer', 'pending', ?)")
    .bind(order.id, new Date().toISOString()).run();
  const row = await t.one("SELECT id FROM ledger WHERE kind = 'buyer_refund'");
  const sent = await sendTransfer(createContext(t.env, { waitUntil: () => {} }), row.id);
  assert.equal(sent.status, 'success');
  const [rel] = ep.find('POST', /\/releases$/);
  assert.equal(rel.body.amount_minor, 120000);
  const [pac] = ep.find('POST', /^\/payout-accounts$/).filter((c) => c.body.owner_id === 'PAR_2222');
  assert.equal(pac.body.account_number, order.refund_account_last4.padStart(10, '0'));
  const [paid] = ep.find('POST', /^\/wallets\/WLT_1\/payouts$/);
  assert.deepEqual([paid.body.amount_minor, paid.body.transaction_id], [120000, undefined]);
});

test('sellers verified before EscrowPay (no EscrowPay party) verify once more before creating links', async () => {
  const t = boot(ENV);
  const token = await onboardSeller(t);
  await t.env.DB.prepare('UPDATE sellers SET escrow_party_id = NULL').run();
  const me = (await t.get('/api/seller/me', token)).data.seller;
  assert.equal(me.identity_verified, false);
  assert.equal(me.identity_needs_renewal, true);
  const blocked = await t.post('/api/seller/deals', { title: 'x' }, token);
  assert.match(blocked.data.error, /verify you once more/);
  assert.equal((await t.post('/api/seller/identity', { nin: '11111111111', dob: '1990-01-15' }, token)).status, 200);
  assert.equal((await t.get('/api/seller/me', token)).data.seller.identity_verified, true);
});

test('a registered business: CAC check, then payouts only to an account in the business’s name', async () => {
  const t = boot(ENV);
  const s = await t.post('/api/auth/signup', { ...SELLER, seller_type: 'business' });
  const token = (await t.post('/api/auth/verify', { phone: SELLER.phone, code: s.data.dev_code })).data.token;
  assert.match((await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000009' }, token)).data.error, /Verify your business/);

  const bad = await t.post('/api/seller/identity', { seller_type: 'business', cac_number: 'RC 1234567', company_type: 'bn' }, token);
  assert.match(bad.data.error, /Business check failed/);
  const ok = await t.post('/api/seller/identity', { seller_type: 'business', cac_number: 'RC 1234567', company_type: 'rc' }, token);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.seller.verified_business_name, 'ADEBAYO STORES LIMITED');
  assert.equal(ok.data.seller.seller_type, 'business');
  const onboard = ep.find('POST', /^\/parties\/onboard$/).at(-1).body;
  assert.deepEqual([onboard.type, onboard.identifier, onboard.company_type, onboard.email, onboard.date_of_birth], ['business_registration', 'RC1234567', 'rc', SELLER.email, undefined]);

  // The owner's personal account is refused; the business account is accepted (LTD vs LIMITED).
  assert.match((await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000001' }, token)).data.error, /in the business’s name/);
  const payout = await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000009' }, token);
  assert.equal(payout.status, 200, JSON.stringify(payout.data));
  assert.equal((await t.one('SELECT escrow_party_id FROM sellers')).escrow_party_id, 'PAR_BIZ');
  const row = await t.one('SELECT * FROM sellers');
  assert.equal(row.cac_number, '•••4567', 'only the last 4 digits of the CAC number are kept');
});

test('business names match without the company-type words', () => {
  assert.equal(businessNamesMatch('ADEBAYO STORES LIMITED', 'Adebayo Stores Ltd'), true);
  assert.equal(businessNamesMatch('CHIOMA FASHION ENTERPRISES', 'CHIOMA FASHION ENT'), true);
  assert.equal(businessNamesMatch('CHIOMA FASHION ENTERPRISES', 'ADEBAYO STORES LTD'), false);
  assert.equal(businessNamesMatch('BAYO KICKS LIMITED', 'BAYO OLUWASEUN JOHN'), false);
});

test('with the simulator: BUYER_VERIFICATION = true asks buyers for a test NIN or BVN', async () => {
  globalThis.fetch = realFetch;
  const t = boot({ BUYER_VERIFICATION: 'true' });
  const deal = await createDeal(t, await onboardSeller(t));
  assert.match((await placeOrder(t, deal.token)).data.error, /NIN or BVN/);
  const r = await placeOrder(t, deal.token, { buyer_id_type: 'bvn', buyer_id_number: '22222222220', buyer_dob: '1994-06-02', buyer_id_consent: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match((await t.one('SELECT buyer_party_id FROM orders')).buyer_party_id, /^mock-PAR-bvn/);
});

test('a seller who later buys (same NIN) is matched to their existing EscrowPay party; the date of birth is still checked', async () => {
  const t = boot(ENV);
  await onboardSeller(t); // the seller's NIN 11111111111 is now verified at EscrowPay
  // They buy from another seller (a seller can't pay for their own link).
  const other = { full_name: 'Chioma Ngozi Okafor', business_name: 'Chi Styles', phone: '0805 555 1212', email: 'chi@example.com', terms_accepted: true };
  const s = await t.post('/api/auth/signup', other);
  const otherToken = (await t.post('/api/auth/verify', { phone: other.phone, code: s.data.dev_code })).data.token;
  await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000002' }, otherToken);
  assert.equal((await t.post('/api/seller/identity', { id_type: 'nin', id_number: '22222222222', dob: '1994-06-02' }, otherToken)).status, 200);
  const deal = await createDeal(t, otherToken);
  const asBuyer = { buyer_name: 'Adebayo Oluwaseun John', buyer_phone: '08097776655', refund_account_number: '0000000001', buyer_id_type: 'nin', buyer_id_number: '11111111111', buyer_id_consent: true };
  const wrong = await placeOrder(t, deal.token, { ...asBuyer, buyer_dob: '1990-01-16' });
  assert.match(wrong.data.error, /don’t match the official record/);
  const r = await placeOrder(t, deal.token, { ...asBuyer, buyer_dob: '1990-01-15' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await t.one('SELECT buyer_party_id FROM orders')).buyer_party_id, 'PAR_1111');
  assert.ok(ep.find('GET', /^\/parties$/).length >= 1, 'looked up by its fingerprint reference');
});

test('if EscrowPay would add its fee on top of TrustGap’s total, no account number is given (the buyer would pay twice)', async () => {
  ep = fakeEscrowPay({ feePayer: 'payer' });
  globalThis.fetch = ep.fetch;
  const t = boot(ENV);
  const r = await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID);
  assert.equal(r.status, 503);
  assert.match(r.data.error, /couldn’t create an account number/);
});

test('an unpaid order’s EscrowPay transaction is cancelled after the late-money window; paying later makes a new one', async () => {
  const t = boot(ENV);
  await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID);
  const order = await t.one('SELECT * FROM orders');
  const first = order.escrow_txn_id;
  const acct = await t.one('SELECT * FROM transfer_accounts');
  assert.ok(new Date(acct.expires_at) - Date.now() <= 30 * 60_000 + 5000, 'EscrowPay account numbers last 30 minutes');
  t.advanceHours(3);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'cancelled');
  assert.equal(ep.txns[first].status, 'pending_funding', 'not yet: late money is still matched for 3 hours');
  t.advanceHours(4);
  await t.scheduled();
  assert.equal(ep.txns[first].status, 'cancelled');
  const after = await t.one('SELECT * FROM orders');
  assert.equal(after.escrow_txn_id, null);
  assert.equal(after.escrow_txn_attempt, 1);
  // The buyer comes back: a new transaction, with a new Idempotency-Key.
  const again = await t.post(`/api/track/${order.buyer_token}/transfer-account`);
  assert.equal(again.status, 200, JSON.stringify(again.data));
  const creates = ep.find('POST', /^\/transactions$/);
  assert.equal(creates.length, 2);
  assert.equal(creates[1].idem, `tg-order-${order.ref}-create-retain_in_wallet-1`);
});

test('with EscrowPay, items are priced at most ₦9,000,000 (EscrowPay holds up to ₦10,000,000 per transaction)', async () => {
  const t = boot({ ...ENV, MAX_DEAL_NAIRA: '50000000' });
  const token = await onboardSeller(t);
  const r = await t.post('/api/seller/quote', { item_price: 9_500_000, pickup_state: 'Lagos', delivery_state: 'Lagos', delivery_payer: 'buyer', fee_payer: 'buyer' }, token);
  assert.match(r.data.error, /Deals above ₦9,000,000/);
});

test('a live NIN or BVN check is recorded as a cost in the ledger; sandbox checks are free', async () => {
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  await placeOrder(t, (await createDeal(t, sellerToken)).token, BUYER_ID);
  assert.equal((await t.one("SELECT COUNT(*) n FROM ledger WHERE kind = 'id_check'")).n, 0);
  const { recordIdCheck } = await import('../src/core/buyers.js');
  const ctx = createContext({ ...t.env, ESCROWPAY_API_KEY: 'sk_live_x', ALLOW_LIVE_PAYMENTS: 'true' }, { waitUntil: () => {} });
  await recordIdCheck(ctx);
  const cost = await t.one("SELECT * FROM ledger WHERE kind = 'id_check'");
  assert.deepEqual([cost.amount, cost.order_id, cost.counterparty], [8000, null, 'escrowpay']);
});

test('a partial payout (after a dispute) is grossed up so the seller nets exactly their share; never more than is held', async () => {
  const { grossRelease } = await import('../src/providers/payments/escrowpay.js');
  for (const [net, bps, remaining] of [[2_000_000, 810, 4_897_097], [4_500_000, 810, 4_897_097], [100, 9_000, 50_000], [10_000, 0, 50_000]]) {
    const g = grossRelease(net, bps, { remaining, untouched: false, fullPayout: false });
    assert.ok(g <= remaining);
    if (g < remaining) assert.ok(g - Math.ceil((g * bps) / 10_000) >= net, `${net} at ${bps}: ${g}`);
  }
  assert.equal(grossRelease(4_500_000, 810, { remaining: 4_897_097, untouched: true, fullPayout: true }), 4_897_097);
});

test('EscrowPay keys: the dashboard’s sk_test_/sk_live_ and the documented ep_test_sk_/ep_live_sk_ are both recognised', async () => {
  const { keyKind } = await import('../src/providers/escrowpay/client.js');
  assert.deepEqual(['sk_test_85def8b123', 'ep_test_sk_abc', 'sk_live_9x', 'ep_live_sk_9x', 'pk_test_1', ' sk_test_x ', 'nonsense', ''].map(keyKind),
    ['test', 'test', 'live', 'live', 'publishable', 'test', 'unknown', 'unknown']);
  const t = boot({ ...ENV, ESCROWPAY_API_KEY: 'sk_test_dashboard_style' });
  ep = fakeEscrowPay();
  globalThis.fetch = async (url, init = {}) => { const h = new Headers(init.headers); h.set('X-API-Key', 'ep_test_sk_abc'); return ep.fetch(url, { ...init, headers: h }); };
  const health = (await t.get('/api/health')).data;
  assert.equal(health.ok, true, JSON.stringify(health));
  const cfg = (await t.get('/api/config')).data;
  assert.equal(cfg.test_accounts, 'escrowpay', 'a sk_test_ key is a test key');
});

test('when EscrowPay refuses the seller’s payout account, the buyer is told the seller must fix it (test mode: with the reason), and the order records why', async () => {
  ep = fakeEscrowPay();
  const inner = ep.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).endsWith('/payout-accounts') && init.method === 'POST'
    ? new Response(JSON.stringify({ detail: { code: 'account_name_mismatch', message: 'The bank account name does not match the verified identity name.' } }), { status: 422 })
    : inner(url, init));
  const t = boot(ENV);
  const r = await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID);
  assert.equal(r.status, 409);
  assert.match(r.data.error, /seller needs to finish verifying/);
  assert.match(r.data.error, /Test mode: EscrowPay refused the seller’s payout account: The bank account name does not match/);
  const ev = await t.one("SELECT detail FROM order_events WHERE type = 'transfer_account_failed'");
  assert.match(ev.detail, /does not match/);
});

test('a payout account saved with the old CBN bank code (e.g. 058) is sent to EscrowPay with its transfer code (000013); an unknown one asks the seller to choose again', async () => {
  const t = boot(ENV);
  const sellerToken = await onboardSeller(t);
  const deal = await createDeal(t, sellerToken);
  // EscrowPay's list uses NIP codes; the seller's account was saved under GTBank's CBN code.
  const inner = ep.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).endsWith('/banks')
    ? new Response(JSON.stringify({ success: true, data: { banks: [{ bank_code: '000013', bank_name: 'GTBANK PLC' }, { bank_code: '000014', bank_name: 'ACCESS BANK' }] } }), { status: 200 })
    : inner(url, init));
  t.env[Symbol.for('trustgap.escrowpay.banks')] = undefined; // forget the bank list read at sign-up
  await t.env.DB.prepare("UPDATE sellers SET payout_bank_code = '058', escrow_payout_account_id = NULL").run();
  const r = await placeOrder(t, deal.token, { ...BUYER_ID, refund_bank_code: '000014' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(ep.find('POST', /^\/payout-accounts$/).at(-1).body.bank_code, '000013');
  assert.equal((await t.one('SELECT payout_bank_code FROM sellers')).payout_bank_code, '000013', 'remembered');

  // A code EscrowPay doesn't list and can't translate: the seller is asked to choose their bank again.
  await t.env.DB.prepare("UPDATE sellers SET payout_bank_code = '12345', escrow_payout_account_id = NULL").run();
  assert.equal((await t.get('/api/seller/me', sellerToken)).data.seller.payout_bank_outdated, true);
  const again = await placeOrder(t, (await createDeal(t, sellerToken)).token, { refund_bank_code: '000014', buyer_phone: '08094443322', buyer_id_type: 'bvn', buyer_id_number: '22222222222', buyer_dob: '1994-06-02', buyer_id_consent: true });
  assert.equal(again.status, 409);
  assert.match(again.data.error, /choose their bank again/);
});

test('admin can see buyers locked out of identity checks and reset a phone number', async () => {
  const t = boot(ENV);
  const deal = await createDeal(t, await onboardSeller(t));
  for (let i = 0; i < 3; i++) await placeOrder(t, deal.token, { ...BUYER_ID, buyer_dob: '2000-01-01' });
  assert.equal((await placeOrder(t, deal.token, BUYER_ID)).status, 429);
  const admin = await adminLogin(t);
  const { buyers } = (await t.get('/api/admin/buyer-checks', admin)).data;
  assert.deepEqual(buyers.map((b) => [b.phone, b.locked]), [['+2348091234567', true]]);
  assert.equal((await t.post('/api/admin/buyer-checks/reset', { phone: '0809 123 4567' }, admin)).data.reset, true);
  assert.equal((await placeOrder(t, deal.token, BUYER_ID)).status, 200, 'can try again straight away');
  assert.equal((await t.get('/api/admin/buyer-checks')).status, 401);
});

test('with a test key, the seller is registered at EscrowPay with the sandbox account matching their test NIN, whatever number they typed', async () => {
  const t = boot(ENV);
  await placeOrder(t, (await createDeal(t, await onboardSeller(t))).token, BUYER_ID); // seller NIN 11111111111, account 0000000001
  assert.equal(ep.find('POST', /^\/payout-accounts$/).at(-1).body.account_number, '0000001111');
  assert.equal((await t.one('SELECT payout_account_number FROM sellers')).payout_account_number, '0000000001', 'the seller’s own record is unchanged');
});

test('a reversal (a payment pulled back, or a payout returned by the bank) texts the admin', async () => {
  const t = boot({ ...ENV, ADMIN_ALERT_PHONE: '0803 000 0000' });
  assert.equal((await webhook(t, { id: 'WHEV_R1', type: 'funding_record.reversed', object: 'funding_record', object_id: 'FND_9', data: { object: { id: 'FND_9' } } })).status, 200);
  const alert = await t.one("SELECT sms FROM outbox WHERE event = 'staff_alert_escrowpay'");
  assert.match(alert.sms, /funding_record\.reversed/);
});
