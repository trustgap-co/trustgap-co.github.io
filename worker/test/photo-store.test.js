import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, DEAL, PHOTO } from './helpers.js';

const all = async (t, sql) => (await t.env.DB.prepare(sql).all()).results;

// A stand-in for an R2 bucket bound as PHOTOS.
function fakeBucket() {
  const store = new Map();
  return {
    store,
    async put(key, value) { store.set(key, new Uint8Array(value)); },
    async get(key) {
      const v = store.get(key);
      return v ? { arrayBuffer: async () => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) } : null;
    },
    async delete(key) { store.delete(key); },
  };
}

describe('photos in R2', () => {
  test('without a bucket, photos stay in the database as before', async () => {
    const t = boot();
    const seller = await onboardSeller(t);
    await createDeal(t, seller, { ...DEAL, photos: [PHOTO] });
    await t.scheduled();
    const row = await t.one('SELECT in_r2, length(data) AS n FROM deal_photos');
    assert.equal(row.in_r2, 0);
    assert.ok(row.n > 0);
  });

  test('the cron job moves photos to the bucket, and they are still served the same', async () => {
    const PHOTOS = fakeBucket();
    const t = boot({ PHOTOS });
    const seller = await onboardSeller(t);
    const deal = await createDeal(t, seller, { ...DEAL, photos: [PHOTO, PHOTO] });
    const before = await t.get(`/api/deals/${deal.token}/photos/1`);
    assert.equal(before.status, 200);

    await t.scheduled();
    const rows = await all(t, 'SELECT in_r2, length(data) AS n, sha256 FROM deal_photos');
    assert.ok(rows.every((r) => r.in_r2 === 1 && r.n === 0), 'moved out of the database');
    assert.equal(PHOTOS.store.size, 1, 'two copies of the same photo share one object');
    assert.ok(PHOTOS.store.has(`photos/${rows[0].sha256}`));

    const after = await t.get(`/api/deals/${deal.token}/photos/1`);
    assert.equal(after.status, 200);
    assert.equal(after.headers.get('Content-Type'), 'image/jpeg');
    assert.equal(after.data, before.data, 'same bytes as before the move');
  });

  test('a photo leaves the bucket only when nothing uses it any more', async () => {
    const PHOTOS = fakeBucket();
    const t = boot({ PHOTOS });
    const seller = await onboardSeller(t);
    const tpl = (await t.post('/api/seller/templates', { ...DEAL, name: 'Shoes', photos: [PHOTO] }, seller)).data.template;
    await createDeal(t, seller, { ...DEAL, photos: [PHOTO] });
    await t.scheduled();
    assert.equal(PHOTOS.store.size, 1);

    await t.post(`/api/seller/templates/${tpl.id}/delete`, {}, seller);
    assert.equal(PHOTOS.store.size, 1, 'the link still uses the photo');
    const after = await all(t, 'SELECT in_r2 FROM deal_photos');
    assert.equal(after[0].in_r2, 1);
  });

  test('deleting the last thing that uses a photo removes it from the bucket', async () => {
    const PHOTOS = fakeBucket();
    const t = boot({ PHOTOS });
    const seller = await onboardSeller(t);
    const tpl = (await t.post('/api/seller/templates', { ...DEAL, name: 'Shoes', photos: [PHOTO] }, seller)).data.template;
    await t.scheduled();
    assert.equal(PHOTOS.store.size, 1);
    assert.equal((await t.one('SELECT in_r2 FROM template_photos')).in_r2, 1);
    await t.post(`/api/seller/templates/${tpl.id}/delete`, {}, seller);
    assert.equal(PHOTOS.store.size, 0);
  });
});
