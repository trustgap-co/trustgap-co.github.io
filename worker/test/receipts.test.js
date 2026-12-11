import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, BUYER, SELLER } from './helpers.js';

const ON = { STATUS_RECEIPTS: 'on' };

// An order delivered, accepted by the buyer, and (optionally) the seller's payout sent.
async function completedOrder(t, { paidOut = true } = {}) {
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller);
  const { trackToken, track } = await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Packed, serial 42' }, seller);
  const rider = new URL((await t.one('SELECT rider_url FROM orders')).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rider}/status`, { status: 'out_for_delivery' });
  await t.post(`/api/rider/${rider}/pin`, { pin: track.order.pin });
  await t.post(`/api/track/${trackToken}/accept`);
  if (paidOut) { t.advanceHours(24 * 5); await t.scheduled(); }
  return { seller, orderId: order.id, trackToken };
}

test('receipts are off unless STATUS_RECEIPTS is on', async () => {
  const t = boot();
  const { seller, orderId } = await completedOrder(t);
  assert.equal((await t.get(`/api/seller/orders/${orderId}`, seller)).data.receipt, null);
  assert.equal((await t.post(`/api/seller/orders/${orderId}/receipt`, { item_line: 'Sneakers' }, seller)).status, 403);
  assert.equal((await t.get('/api/receipts/ABCDEFGHJK')).data.found, false);
});

test('a receipt waits for the payout, then its check page shows the facts and nothing about the buyer', async () => {
  const t = boot(ON);
  const { seller, orderId } = await completedOrder(t, { paidOut: false });
  const before = (await t.get(`/api/seller/orders/${orderId}`, seller)).data.receipt;
  assert.equal(before.ready, false);
  assert.match(before.available, /payout/);
  assert.equal((await t.post(`/api/seller/orders/${orderId}/receipt`, { item_line: 'Sneakers' }, seller)).status, 400);

  t.advanceHours(24 * 5); await t.scheduled();
  assert.equal((await t.get(`/api/seller/orders/${orderId}`, seller)).data.receipt.ready, true);
  // No contact details on a public picture.
  assert.equal((await t.post(`/api/seller/orders/${orderId}/receipt`, { item_line: 'Call 08031234567' }, seller)).status, 400);
  const r = await t.post(`/api/seller/orders/${orderId}/receipt`, { item_line: 'Nike sneakers, size 42', show_amount: true }, seller);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.receipt.code, /^TG-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const code = new URL(r.data.receipt.url).searchParams.get('c');

  const pub = (await t.get(`/api/receipts/${code}`)).data;
  assert.equal(pub.found, true);
  assert.equal(pub.valid, true);
  assert.equal(pub.item, 'Nike sneakers, size 42');
  assert.equal(pub.amount, 4_500_000);
  assert.equal(pub.state, 'Lagos');
  assert.equal(pub.seller.business_name, 'Bayo Kicks');
  assert.equal(pub.seller.badge.name, 'Verified seller');
  const text = JSON.stringify(pub);
  for (const secret of ['Chioma', '0809', 'Admiralty', 'chioma@']) assert.equal(text.includes(secret), false, secret);
  // The pretty code works too, and saving again keeps the same code.
  assert.equal((await t.get(`/api/receipts/${encodeURIComponent(r.data.receipt.code)}`)).data.found, true);
  const again = await t.post(`/api/seller/orders/${orderId}/receipt`, { item_line: 'Sneakers', show_amount: false }, seller);
  assert.equal(again.data.receipt.code, r.data.receipt.code);
  assert.equal((await t.get(`/api/receipts/${code}`)).data.amount, null);
  // A made-up code.
  assert.equal((await t.get('/api/receipts/TG-AAAAA-BBBBB')).data.found, false);
});

const BUYER_ON = { BUYER_RECEIPTS: 'on' };

test('buyer receipts are off unless BUYER_RECEIPTS is on', async () => {
  const t = boot();
  const { trackToken } = await completedOrder(t);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.receipt, null);
  assert.equal((await t.post(`/api/track/${trackToken}/receipt`, { item_line: 'Sneakers' })).status, 403);
});

test('a buyer receipt hides the price, state and exact date unless shown, and nothing about the buyer', async () => {
  const t = boot(BUYER_ON);
  const { seller, trackToken } = await completedOrder(t, { paidOut: false });
  const view = (await t.get(`/api/track/${trackToken}`)).data.receipt;
  assert.ok(view, 'available once completed');
  assert.equal(view.code, null);
  assert.equal(view.show_amount, false);
  assert.equal(view.show_state, false);
  assert.match(view.listing_photo, /\/api\/deals\/.+\/photos\/\d/);
  assert.equal((await t.post(`/api/track/${trackToken}/receipt`, { item_line: 'wa.me/2348031234567' })).status, 400);

  const r = await t.post(`/api/track/${trackToken}/receipt`, { item_line: 'Nike sneakers' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const code = new URL(r.data.receipt.url).searchParams.get('c');
  let pub = (await t.get(`/api/receipts/${code}`)).data;
  assert.equal(pub.found, true);
  assert.equal(pub.kind, 'buyer');
  assert.equal(pub.item, 'Nike sneakers');
  assert.equal(pub.amount, null);
  assert.equal(pub.state, null);
  assert.match(pub.month, /^\d{4}-\d{2}$/);
  assert.equal(pub.seller.business_name, 'Bayo Kicks');
  const text = JSON.stringify(pub);
  for (const secret of ['Chioma', '0809', 'Admiralty', 'chioma@', 'paid_at', 'completed_at']) assert.equal(text.includes(secret), false, secret);

  // Showing more is the buyer's choice; the code stays the same.
  const again = await t.post(`/api/track/${trackToken}/receipt`, { item_line: 'Nike sneakers', show_amount: true, show_state: true });
  assert.equal(again.data.receipt.code, r.data.receipt.code);
  pub = (await t.get(`/api/receipts/${code}`)).data;
  assert.equal(pub.amount, 4_500_000);
  assert.equal(pub.state, 'Lagos');

  // The seller can stop buyers using the listing photo.
  assert.equal((await t.post('/api/seller/buyer-photos', { ok: false }, seller)).data.ok, false);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.receipt.listing_photo, null);
});

test('no buyer receipt before completion, or when the buyer is the seller', async () => {
  const t = boot(BUYER_ON);
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller);
  const { trackToken } = await buyerPays(t, deal.token);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.receipt, null);
  assert.equal((await t.post(`/api/track/${trackToken}/receipt`, { item_line: 'Sneakers' })).status, 400);

  const t2 = boot(BUYER_ON);
  // The seller "buying" from themselves: the same name as the seller (then, the same phone number).
  const self = await completedOrder(t2);
  await t2.db('UPDATE orders SET buyer_name = (SELECT full_name FROM sellers LIMIT 1)');
  assert.equal((await t2.get(`/api/track/${self.trackToken}`)).data.receipt, null);
  assert.equal((await t2.post(`/api/track/${self.trackToken}/receipt`, { item_line: 'Sneakers' })).status, 400);
  await t2.db('UPDATE orders SET buyer_name = ?, buyer_phone = ?', BUYER.buyer_name, SELLER.phone);
  assert.equal((await t2.get(`/api/track/${self.trackToken}`)).data.receipt, null);
});
