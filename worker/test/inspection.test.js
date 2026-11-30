import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, DEAL, PHOTO } from './helpers.js';

// Step 2: the seller chooses the buyer's inspection window (12 hours to 3 days); the order pages show
// the expected release time, and "held for review" (no countdown) while a report is open.

async function deliveredOrder(t, inspectionHours) {
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller, { ...DEAL, ...(inspectionHours ? { inspection_hours: inspectionHours } : {}) });
  const { trackToken, track } = await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box' }, seller);
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  assert.equal((await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin })).status, 200);
  return { seller, deal, trackToken, order: await t.one('SELECT * FROM orders WHERE id = ?', order.id) };
}

test('the seller chooses 12 hours to 3 days; anything else is refused; the default is 24 hours', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  assert.deepEqual((await t.get('/api/config')).data.inspection_options, [12, 24, 48, 72]);
  const bad = await t.post('/api/seller/deals', { ...DEAL, inspection_hours: 30 }, seller);
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /12 hours, 24 hours, 2 days or 3 days/);
  const plain = await createDeal(t, seller);
  assert.equal((await t.get(`/api/deals/${plain.token}`)).data.deal.inspection_hours, 24);
  const long = await createDeal(t, seller, { ...DEAL, inspection_hours: 72 });
  const view = (await t.get(`/api/deals/${long.token}`)).data;
  assert.equal(view.deal.inspection_hours, 72);
  assert.ok(view.rules.some((r) => /3 days \(set by the seller/.test(r)), 'the buyer sees the seller’s window before paying');
  assert.ok(!view.rules.some((r) => /automatic/i.test(r)), 'no “automatic” promise');
});

test('a 2-day window: expected release shown in both pages, SMS in Lagos time, released only after 48 hours', async () => {
  const t = boot();
  const { seller, trackToken, order } = await deliveredOrder(t, 48);
  const hours = (new Date(order.inspection_ends_at) - new Date(order.delivered_at)) / 3_600_000;
  assert.equal(hours, 48);
  const buyerView = (await t.get(`/api/track/${trackToken}`)).data.order.release;
  assert.deepEqual([buyerView.state, buyerView.expected_at], ['counting', order.inspection_ends_at]);
  const sellerView = (await t.get(`/api/seller/orders/${order.id}`, seller)).data.order.release;
  assert.equal(sellerView.state, 'counting');
  const sms = (await t.db("SELECT event, sms FROM outbox WHERE event IN ('delivered_buyer', 'delivered_seller')"));
  assert.ok(sms.every((m) => /Lagos time/.test(m.sms) && /expected/i.test(m.sms) && !/automatic/i.test(m.sms)), JSON.stringify(sms));
  assert.match(sms.find((m) => m.event === 'delivered_buyer').sms, /2-day inspection window/);

  t.advanceHours(25);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'delivered', 'not released after 25 hours');
  t.advanceHours(24);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'completed');
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.release.state, 'released');
});

test('a report pauses it: "held for review", no expected time, and the timers don’t release it', async () => {
  const t = boot();
  const { seller, trackToken, order } = await deliveredOrder(t, 12);
  const r = await t.post(`/api/track/${trackToken}/dispute`, { category: 'damaged', description: 'The sole is torn on the left shoe.', photos: [PHOTO] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const held = (await t.get(`/api/track/${trackToken}`)).data.order.release;
  assert.deepEqual([held.state, held.expected_at], ['held', null]);
  assert.equal((await t.get(`/api/seller/orders/${order.id}`, seller)).data.order.release.state, 'held');
  t.advanceHours(30);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'disputed');
  assert.equal((await t.db("SELECT * FROM ledger WHERE kind = 'seller_payout'")).length, 0);
});

test('before delivery the page says when the window starts, not a time', async () => {
  const t = boot();
  const deal = await createDeal(t, await onboardSeller(t), { ...DEAL, inspection_hours: 12 });
  const { track } = await buyerPays(t, deal.token);
  assert.deepEqual([track.order.release.state, track.order.inspection_hours], ['after_delivery', 12]);
});
