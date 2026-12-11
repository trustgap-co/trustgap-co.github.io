import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, adminLogin, PHOTO } from './helpers.js';

const ON = { SELLER_PHOTOS: 'on' };

test('seller photos are off unless SELLER_PHOTOS is on', async () => {
  const t = boot();
  const token = await onboardSeller(t);
  assert.equal((await t.get('/api/config')).data.seller_photos, false);
  assert.equal((await t.post('/api/seller/photo', { photo: PHOTO }, token)).status, 403);
});

test('a seller photo waits for the team, then shows on the payment link', async () => {
  const t = boot(ON);
  const token = await onboardSeller(t);
  const deal = await createDeal(t, token);
  const up = await t.post('/api/seller/photo', { photo: PHOTO }, token);
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.ok(up.data.pending.preview.startsWith('data:image/jpeg;base64,'));
  assert.equal(up.data.url, null);
  // Not public yet.
  assert.equal((await t.get(`/api/deals/${deal.token}`)).data.deal.seller.photo_url, null);

  const admin = await adminLogin(t);
  const list = await t.get('/api/admin/seller-photos', admin);
  assert.equal(list.data.photos.length, 1);
  assert.equal(list.data.photos[0].business_name, 'Bayo Kicks');
  // The stored photo has no hidden camera details (the test photo carries an EXIF block).
  const bytes = Buffer.from(list.data.photos[0].preview.split(',')[1], 'base64');
  assert.equal(bytes.includes(Buffer.from('Exif')), false);

  assert.equal((await t.post(`/api/admin/seller-photos/${list.data.photos[0].id}`, { approve: true }, admin)).status, 200);
  const url = (await t.get(`/api/deals/${deal.token}`)).data.deal.seller.photo_url;
  assert.match(url, /\/api\/sellers\/photos\/\d+\?v=[0-9a-f]{10}$/);
  const img = await t.get(new URL(url).pathname);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('Content-Type'), 'image/jpeg');
  // The seller is told under the bell.
  const inbox = await t.get('/api/seller/notifications', token);
  assert.ok(inbox.data.items.some((n) => n.title === 'Your profile photo is live'));

  // Removing it takes it off the link and stops serving it.
  await t.post('/api/seller/photo/remove', {}, token);
  assert.equal((await t.get(`/api/deals/${deal.token}`)).data.deal.seller.photo_url, null);
  assert.equal((await t.get(new URL(url).pathname)).status, 404);
});

test('a declined photo tells the seller why and never goes public', async () => {
  const t = boot(ON);
  const token = await onboardSeller(t);
  await t.post('/api/seller/photo', { photo: PHOTO }, token);
  const admin = await adminLogin(t);
  const id = (await t.get('/api/admin/seller-photos', admin)).data.photos[0].id;
  assert.equal((await t.post(`/api/admin/seller-photos/${id}`, { approve: false }, admin)).status, 400);
  assert.equal((await t.post(`/api/admin/seller-photos/${id}`, { approve: false, reason: 'not_yours' }, admin)).status, 200);
  const view = (await t.get('/api/seller/photo', token)).data;
  assert.equal(view.url, null);
  assert.match(view.rejected.reason, /another business/);
  assert.equal((await t.get(`/api/sellers/photos/${id}`)).status, 404);
  // Twice is refused: it was already dealt with.
  assert.equal((await t.post(`/api/admin/seller-photos/${id}`, { approve: true }, admin)).status, 409);
});

test('only JPEG photos, and a few uploads a day', async () => {
  const t = boot(ON);
  const token = await onboardSeller(t);
  assert.equal((await t.post('/api/seller/photo', { photo: 'data:image/png;base64,iVBORw0KGgo=' }, token)).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await t.post('/api/seller/photo', { photo: PHOTO }, token)).status, 200);
  assert.equal((await t.post('/api/seller/photo', { photo: PHOTO }, token)).status, 429);
  // Only the newest waits for review.
  const admin = await adminLogin(t);
  assert.equal((await t.get('/api/admin/seller-photos', admin)).data.photos.length, 1);
});
