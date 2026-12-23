import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays } from './helpers.js';

// A rider who sends many wrong PINs at the same moment must still get only 5 tries in total.
test('delivery PIN: a burst of guesses cannot get past the attempt limit', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller);
  await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  const track = (await t.get(`/api/track/${order.buyer_token}`)).data;
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box, size tag 42' }, seller);
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  const wrong = String((Number(track.order.pin) + 1) % 10000).padStart(4, '0');
  const burst = await Promise.all(Array.from({ length: 20 }, () => t.post(`/api/rider/${rt}/pin`, { pin: wrong })));
  assert.ok(burst.every((r) => r.status === 400));
  assert.equal((await t.one('SELECT pin_attempts FROM orders WHERE id = ?', order.id)).pin_attempts, 5);
  const right = await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin });
  assert.equal(right.status, 400);
  assert.match(right.data.error, /Too many wrong PINs/);
  assert.equal((await t.one('SELECT status FROM orders WHERE id = ?', order.id)).status, 'shipping');
});

test('delivery PIN: the right PIN after a wrong one still works and is not counted', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller);
  await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  const track = (await t.get(`/api/track/${order.buyer_token}`)).data;
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box, size tag 42' }, seller);
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  const wrong = String((Number(track.order.pin) + 1) % 10000).padStart(4, '0');
  const w = await t.post(`/api/rider/${rt}/pin`, { pin: wrong });
  assert.match(w.data.error, /4 attempt\(s\) left/);
  assert.equal((await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin })).status, 200);
  const o = await t.one('SELECT status, pin_attempts FROM orders WHERE id = ?', order.id);
  assert.deepEqual([o.status, o.pin_attempts], ['delivered', 1]);
});

test('login code: a burst of guesses cannot get past the attempt limit', async () => {
  const t = boot();
  await onboardSeller(t);
  const phone = '0803 123 4567';
  const sent = await t.post('/api/auth/login', { phone });
  const wrong = String((Number(sent.data.dev_code) + 1) % 1e6).padStart(String(sent.data.dev_code).length, '0');
  const burst = await Promise.all(Array.from({ length: 20 }, () => t.post('/api/auth/verify', { phone, code: wrong })));
  assert.ok(burst.every((r) => r.status === 400));
  assert.equal((await t.one('SELECT attempts FROM otps ORDER BY id DESC LIMIT 1')).attempts, 5);
  const right = await t.post('/api/auth/verify', { phone, code: sent.data.dev_code });
  assert.equal(right.status, 400);
  assert.match(right.data.error, /Too many wrong codes/);
});
