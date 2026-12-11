import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays } from './helpers.js';

let realFetch;
let calls;
const PLACE = {
  rating: 4.8,
  userRatingCount: 23,
  googleMapsUri: 'https://maps.google.com/?cid=1',
  reviews: Array.from({ length: 6 }, (_, i) => ({
    rating: 5 - (i % 2),
    text: { text: i === 0 ? 'x'.repeat(900) : `Great deal ${i}` },
    relativePublishTimeDescription: `${i + 1} weeks ago`,
    authorAttribution: { displayName: `Reviewer ${i}`, uri: `https://maps.google.com/contrib/${i}`, photoUri: `https://lh3.googleusercontent.com/${i}` },
  })),
};
beforeEach(() => {
  realFetch = globalThis.fetch;
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers });
    return new Response(JSON.stringify(PLACE), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
});
afterEach(() => (globalThis.fetch = realFetch));

const ON = { GOOGLE_PLACES_API_KEY: 'test-key', GOOGLE_PLACE_ID: 'ChIJtest', GOOGLE_REVIEWS_CACHE_MINUTES: '0' };

test('without a key the home page gets only the review link; Google is never called', async () => {
  const t = boot();
  const r = (await t.get('/api/reviews')).data;
  assert.deepEqual(r, { enabled: false, review_url: 'https://g.page/r/CdA_kBeEHhQSECE/review' });
  assert.equal(calls.length, 0);
  assert.equal((await t.get('/api/config')).data.review_url, 'https://g.page/r/CdA_kBeEHhQSECE/review');
});

test('with a key: rating, count and up to 5 reviews with the reviewer’s name; the key stays on the server', async () => {
  const t = boot(ON);
  const res = await t.get('/api/reviews');
  const r = res.data;
  assert.equal(r.enabled, true);
  assert.equal(r.rating, 4.8);
  assert.equal(r.count, 23);
  assert.equal(r.reviews.length, 5);
  assert.equal(r.reviews[0].author, 'Reviewer 0');
  assert.equal(r.reviews[0].author_url, 'https://maps.google.com/contrib/0');
  assert.ok(r.reviews[0].text.length <= 600 && r.reviews[0].text.endsWith('…'));
  assert.equal(r.reviews[1].when, '2 weeks ago');
  assert.match(calls[0].url, /places\.googleapis\.com\/v1\/places\/ChIJtest/);
  assert.equal(calls[0].headers['X-Goog-Api-Key'], 'test-key');
  assert.equal(calls[0].headers['X-Goog-FieldMask'], 'rating,userRatingCount,reviews,googleMapsUri');
  assert.ok(!JSON.stringify(r).includes('test-key'));
});

test('if Google fails, the page still gets the review link', async () => {
  globalThis.fetch = async () => new Response('denied', { status: 403 });
  const t = boot(ON);
  assert.deepEqual((await t.get('/api/reviews')).data, { enabled: false, review_url: 'https://g.page/r/CdA_kBeEHhQSECE/review' });
});

test('a completed deal asks the seller and the buyer for a review', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller);
  const { trackToken, track } = await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders');
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box' }, seller);
  const rt = new URL((await t.one('SELECT rider_url FROM orders')).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin });
  await t.post(`/api/track/${trackToken}/accept`);
  const msgs = await t.db("SELECT event, sms FROM outbox WHERE event IN ('payout_released', 'order_complete')");
  assert.equal(msgs.length, 2, JSON.stringify(await t.db('SELECT event FROM outbox')));
  for (const m of msgs) assert.match(m.sms, /leave us a Google review: https:\/\/g\.page\/r\/CdA_kBeEHhQSECE\/review/);
});
