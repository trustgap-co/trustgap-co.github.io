import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, SELLER } from './helpers.js';

const ON = { TRUST_PROFILES: 'on' };

test('trust profiles are off unless TRUST_PROFILES is on', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  assert.equal((await t.get('/api/seller/profile', seller)).data.profile.on, false);
  assert.equal((await t.post('/api/seller/profile', { handle: 'bayokicks' }, seller)).status, 403);
  assert.equal((await t.get('/api/profiles/bayokicks')).data.found, false);
});

test('a verified seller picks a handle; the profile shows the record and never contact details', async () => {
  const t = boot(ON);
  const seller = await onboardSeller(t);
  const view = (await t.get('/api/seller/profile', seller)).data.profile;
  assert.equal(view.can, true);
  assert.equal(view.suggestion, 'bayokicks');
  for (const bad of ['ab', 'trustgap_ng', 'official.kicks', 'admin', '08031234567', 'bad..dots', '-x-']) {
    assert.equal((await t.post('/api/seller/profile', { handle: bad }, seller)).status, 400, bad);
  }
  const r = await t.post('/api/seller/profile', { handle: '@BayoKicks' }, seller);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.profile.handle, 'bayokicks');
  assert.equal(r.data.profile.url, 'https://site.test/s/bayokicks');

  const p = (await t.get('/api/profiles/bayokicks')).data;
  assert.equal(p.found, true);
  assert.equal(p.business_name, 'Bayo Kicks');
  assert.equal(p.badge.name, 'Verified seller');
  assert.equal(p.record.completed, 0);
  assert.equal(p.registered_name, null);
  const text = JSON.stringify(p);
  for (const secret of [SELLER.phone, SELLER.full_name, '0000000001']) assert.equal(text.includes(secret), false, secret);

  // The payment link points to it.
  const deal = await createDeal(t, seller);
  assert.equal((await t.get(`/api/deals/${deal.token}`)).data.deal.seller.profile_url, 'https://site.test/s/bayokicks');

  // Someone else can't take the name; a full address pasted in works too.
  const other = await onboardSeller(t, { ...SELLER, phone: '08035550000', email: 'o@example.com', business_name: 'Other' });
  assert.equal((await t.post('/api/seller/profile', { handle: 'https://trustgap.co/s/bayokicks' }, other)).status, 409);
  // Clearing the name takes the page down.
  await t.post('/api/seller/profile', { handle: '' }, seller);
  assert.equal((await t.get('/api/profiles/bayokicks')).data.found, false);
});

test('an unverified seller has no profile', async () => {
  const t = boot(ON);
  const seller = await onboardSeller(t, SELLER, { identity: false });
  assert.equal((await t.get('/api/seller/profile', seller)).data.profile.can, false);
  assert.equal((await t.post('/api/seller/profile', { handle: 'bayokicks' }, seller)).status, 403);
});

test('a seller can change the name only a few times a day', async () => {
  const t = boot(ON);
  const seller = await onboardSeller(t);
  for (const h of ['kicks.one', 'kicks.two', 'kicks.three']) assert.equal((await t.post('/api/seller/profile', { handle: h }, seller)).status, 200);
  assert.equal((await t.post('/api/seller/profile', { handle: 'kicks.four' }, seller)).status, 429);
});
