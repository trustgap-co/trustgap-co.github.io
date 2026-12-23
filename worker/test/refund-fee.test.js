import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerCheckout, buyerPays, completePayment, BUYER, adminLogin, REFUND_FEE } from './helpers.js';

// Every refund: the buyer gets everything back minus the payment partner's transfer fee (₦40 up to ₦50,000, ₦70 above).
const ledger = (t, orderId) => t.db('SELECT kind, amount, status, counterparty FROM ledger WHERE order_id = ? ORDER BY id', orderId);
const of = (rows, kind) => rows.filter((r) => r.kind === kind);

async function booksBalance(t, orderId) {
  const rows = await ledger(t, orderId);
  const sum = (kind) => of(rows, kind).reduce((s, r) => s + r.amount, 0);
  return { rows, sum };
}

describe('refund transfer fee', () => {
  test('a dispute refund above ₦50,000 keeps ₦70, even when the seller is at fault; the ledger shows it', async () => {
    const t = boot(REFUND_FEE);
    const seller = await onboardSeller(t);
    const deal = await createDeal(t, seller);
    await buyerPays(t, deal.token);
    const order = await t.one('SELECT * FROM orders');
    await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue sneakers size 42' }, seller);
    const rt = new URL((await t.one('SELECT rider_url FROM orders')).rider_url).searchParams.get('t');
    await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
    await t.post(`/api/rider/${rt}/status`, { status: 'refused', note: 'Wrong size' });
    const dispute = await t.one('SELECT * FROM disputes');
    const admin = await adminLogin(t);
    const decided = await t.post(`/api/admin/disputes/${dispute.id}/resolve`,
      { finding: 'other', automatable: 'no',  buyer_refund: '50025', seller_payout: '0', seller_charge: '0', note: 'Seller sent the wrong size, full refund.' }, admin);
    assert.equal(decided.status, 200, JSON.stringify(decided.data));
    const pin = (await t.get(`/api/seller/orders/${order.id}`, seller)).data.return.pin;
    assert.equal((await t.post(`/api/rider/${rt}/return-pin`, { pin })).status, 200);

    const { rows } = await booksBalance(t, order.id);
    assert.equal(of(rows, 'buyer_refund')[0].amount, 5_002_500 - 7_000);
    assert.deepEqual(of(rows, 'refund_fee'), [{ kind: 'refund_fee', amount: 7_000, status: 'success', counterparty: 'buyer' }]);
    assert.ok((await t.db('SELECT sms FROM outbox')).some((m) => /₦49,955 after the ₦70 transfer fee/.test(m.sms)), 'the buyer is told the amount they receive');
  });

  test('a duplicate payment is refunded minus the fee', async () => {
    const t = boot(REFUND_FEE);
    const deal = await createDeal(t, await onboardSeller(t));
    const a = await buyerCheckout(t, deal.token);
    await buyerPays(t, deal.token, { ...BUYER, buyer_name: 'Emeka Nwosu', refund_account_number: '0000000005' });
    const aTrack = await completePayment(t, a.data.payment_url);
    const orderA = await t.one('SELECT * FROM orders WHERE buyer_token = ?', aTrack);
    const rows = await ledger(t, orderA.id);
    assert.equal(of(rows, 'buyer_refund')[0].amount, orderA.amount - 7_000);
    assert.equal(of(rows, 'refund_fee')[0].amount, 7_000);
  });

  test('a small refund keeps ₦40; never more than the refund itself', async () => {
    const t = boot(REFUND_FEE);
    const { refundRows } = await import('../src/core/orders.js');
    const ctx = { config: { refundFee: { smallKobo: 4_000, largeKobo: 7_000, tierKobo: 5_000_000 } }, now: () => new Date() };
    const small = refundRows(ctx, 1, 50_000);
    assert.deepEqual(small.map((r) => [r.kind, r.amount]), [['buyer_refund', 46_000], ['refund_fee', 4_000]]);
    const tiny = refundRows(ctx, 1, 3_000);
    assert.deepEqual(tiny.map((r) => [r.kind, r.amount]), [['refund_fee', 3_000]]);
    assert.ok(t);
  });
});
