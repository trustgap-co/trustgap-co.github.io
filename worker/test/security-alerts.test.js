import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, SELLER } from './helpers.js';

const DEVICE_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const DEVICE_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
async function loginOn(t, device) {
  t.advanceHours(1); // past the per-phone limit on login codes
  const r = await t.post('/api/auth/login', { phone: SELLER.phone });
  const v = await t.post('/api/auth/verify', { phone: SELLER.phone, code: r.data.dev_code, device });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  return v.data.token;
}
const alerts = async (t, event) => (await t.env.DB.prepare('SELECT sms FROM outbox WHERE event = ?').bind(event).all()).results;

test('an official-looking business name is refused at sign-up', async () => {
  const t = boot();
  for (const name of ['TrustGap Support NG', 'Trust-Gap Payments', 'TRU5TGAP', 'Customer Care Desk', 'Refund Desk Lagos']) {
    const r = await t.post('/api/auth/signup', { ...SELLER, business_name: name });
    assert.equal(r.status, 400, name);
    assert.match(r.data.error, /isn’t TrustGap’s/);
  }
  assert.equal((await t.post('/api/auth/signup', { ...SELLER, business_name: 'Trusty Gadgets' })).status, 200);
});

test('a login on a new device is reported to the seller; known devices and first records are quiet', async () => {
  const t = boot();
  await onboardSeller(t); // signed up without a device ID (an older website), so nothing is on record
  await loginOn(t, DEVICE_A);
  assert.equal((await alerts(t, 'login_new_device')).length, 0, 'first device on record: no alarm');
  await loginOn(t, DEVICE_A);
  assert.equal((await alerts(t, 'login_new_device')).length, 0, 'same device: no alarm');
  const token = await loginOn(t, DEVICE_B);
  const sent = await alerts(t, 'login_new_device');
  assert.equal(sent.length, 1);
  assert.match(sent[0].sms, /logged in to your seller account/);
  assert.match(sent[0].sms, /never ask you for your login code/);
  const bell = JSON.stringify((await t.get('/api/seller/notifications', token)).data);
  assert.match(bell, /New login to your TrustGap account/);
  // A browser that keeps no ID (private mode) is treated as new too.
  await loginOn(t, '');
  assert.equal((await alerts(t, 'login_new_device')).length, 2);
  // Only a hash of the ID is kept.
  const rows = (await t.env.DB.prepare('SELECT device_hash FROM seller_devices').all()).results;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => !r.device_hash.includes('aaaa') && !r.device_hash.includes('bbbb')));
});

test('changing the payout account is reported; adding the first one is not', async () => {
  const t = boot();
  const token = await onboardSeller(t); // adds the first payout account
  assert.equal((await alerts(t, 'payout_account_changed')).length, 0);
  await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000001' }, token);
  assert.equal((await alerts(t, 'payout_account_changed')).length, 0, 'saving the same account again');
  const r = await t.post('/api/seller/payout', { bank_code: '044', account_number: '0000000001' }, token);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const sent = await alerts(t, 'payout_account_changed');
  assert.equal(sent.length, 1);
  assert.match(sent[0].sms, /payout account was changed to .* ••••0001/);
});
