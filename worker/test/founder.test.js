import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, adminLogin } from './helpers.js';

const ALERT = '08030000001';

test('admin login: password, then a code texted to ADMIN_ALERT_PHONE', async () => {
  const t = boot({ ADMIN_ALERT_PHONE: ALERT });
  const step1 = await t.post('/api/admin/login', { password: 'test-admin-password' });
  assert.equal(step1.data.needs_code, true);
  assert.equal(step1.data.token, undefined, 'no session from the password alone');
  assert.equal(step1.data.phone_hint, '••••0001');
  const sms = await t.one("SELECT to_phone, sms FROM outbox WHERE event = 'admin_login_code'");
  assert.equal(sms.to_phone, '+2348030000001');
  assert.match(sms.sms, /admin login code is \d{6}/);
  assert.equal((await t.post('/api/admin/login', { password: 'test-admin-password', code: '000000' })).status, 401);
  assert.equal((await t.post('/api/admin/login', { password: 'wrong', code: step1.data.dev_code })).status, 401, 'the code needs the password too');
  const ok = await t.post('/api/admin/login', { password: 'test-admin-password', code: step1.data.dev_code });
  assert.ok(ok.data.token);
  assert.equal((await t.post('/api/admin/login', { password: 'test-admin-password', code: step1.data.dev_code })).status, 401, 'a code works once');
});

test('admin recovery code: logs in when SMS can’t, and texts a warning', async () => {
  const t = boot({ ADMIN_ALERT_PHONE: ALERT, ADMIN_RECOVERY_CODE: 'long-recovery-code-123' });
  assert.equal((await t.post('/api/admin/login', { password: 'test-admin-password', recovery_code: 'nope' })).status, 401);
  const r = await t.post('/api/admin/login', { password: 'test-admin-password', recovery_code: 'long-recovery-code-123' });
  assert.ok(r.data.token);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'admin_recovery_used'")).sms, /recovery code/);
  // A short recovery code is never accepted.
  const weak = boot({ ADMIN_ALERT_PHONE: ALERT, ADMIN_RECOVERY_CODE: 'short' });
  assert.equal((await weak.post('/api/admin/login', { password: 'test-admin-password', recovery_code: 'short' })).status, 401);
});

test('a new seller gets the founder’s welcome email (HTML), once, when their phone is verified', async () => {
  const t = boot();
  await onboardSeller(t);
  const rows = await t.db("SELECT to_email, email_subject, email_html, sms FROM outbox WHERE event = 'seller_welcome_email'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email_subject, 'Welcome to TrustGap, Adebayo: a note from our founder');
  assert.match(rows[0].email_html, /<img src="https:\/\/site\.test\/assets\/images\/founder\.png"/);
  assert.match(rows[0].email_html, /Facebook Marketplace/);
  assert.match(rows[0].email_html, /Bayo Kicks/);
  assert.match(rows[0].email_html, /Tubalcain M\./);
  assert.doesNotMatch(rows[0].email_html, /escrow|guarantee/i);
  assert.match(rows[0].sms, /^Hi Adebayo,/, 'a plain-text version too');
  // Logging in again: no second welcome.
  const r = await t.post('/api/auth/login', { phone: '08031234567' });
  await t.post('/api/auth/verify', { phone: '08031234567', code: r.data.dev_code });
  assert.equal((await t.db("SELECT id FROM outbox WHERE event = 'seller_welcome_email'")).length, 1);
});

test('newsletter: sign up, a welcome tailored to buyer / seller / both, stop link, and announcements', async () => {
  const t = boot();
  assert.equal((await t.post('/api/newsletter', { name: 'Ngozi Eze', phone: '08061112222', email: 'ngozi@example.com', role: 'seller' })).status, 400, 'needs consent');
  for (const [name, email, phone, role] of [['Ngozi Eze', 'ngozi@example.com', '08061112222', 'seller'], ['Kunle Ade', 'kunle@example.com', '08062223333', 'buyer'], ['Amaka Obi', 'amaka@example.com', '08063334444', 'both']]) {
    assert.equal((await t.post('/api/newsletter', { name, email, phone, role, consent: true, source: 'quiz' })).status, 200);
  }
  const mail = async (to) => t.one("SELECT email_subject, email_html FROM outbox WHERE event = 'newsletter_welcome' AND to_email = ?", to);
  const seller = await mail('ngozi@example.com'), buyer = await mail('kunle@example.com'), both = await mail('amaka@example.com');
  assert.equal(seller.email_subject, 'You’re in, Ngozi! Welcome to the TrustGap newsletter');
  assert.match(seller.email_html, /Sell with payment secured/);
  assert.doesNotMatch(seller.email_html, /How to pay safely/);
  assert.match(buyer.email_html, /How to pay safely/);
  assert.doesNotMatch(buyer.email_html, /Sell with payment secured/);
  assert.match(both.email_html, /Sell with payment secured[\s\S]*How to pay safely/);
  // Joining again: no second welcome.
  await t.post('/api/newsletter', { name: 'Ngozi Eze', email: 'ngozi@example.com', phone: '08061112222', role: 'both', consent: true });
  assert.equal((await t.db("SELECT id FROM outbox WHERE event = 'newsletter_welcome'")).length, 3);
  // Announcements can go to subscribers, with a stop link in every one.
  const admin = await adminLogin(t);
  const notice = { kind: 'service', audiences: ['subscribers'], channels: ['sms', 'email'], title: 'Hi {first_name}', body: 'New scam alert this week.', sms: 'Hi {first_name}, new scam alert.' };
  assert.deepEqual((await t.post('/api/admin/announcements/preview', notice, admin)).data.preview.by_audience, { subscribers: 3 });
  const sent = (await t.post('/api/admin/announcements', { ...notice, confirm: true }, admin)).data;
  const row = await t.one("SELECT sms FROM outbox WHERE announcement_id = ? AND to_phone = '+2348062223333'", sent.id);
  assert.match(row.sms, /^TrustGap: Hi Kunle, new scam alert\. Stop: https:\/\/api\.test\/u\/l2\./);
  // The stop link takes them off the list.
  const path = new URL(seller.email_html.match(/href="([^"]+\/u\/l1\.[^"]+)"/)[1]).pathname;
  assert.match((await t.post(path, {})).data, /left the TrustGap newsletter/);
  assert.deepEqual((await t.post('/api/admin/announcements/preview', notice, admin)).data.preview.by_audience, { subscribers: 2 });
});

test('the email is sent to Make with its HTML', async () => {
  const realFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  try {
    const t = boot({ MAKE_WEBHOOK_URL: 'https://hook.make.test/x' });
    await t.post('/api/newsletter', { name: 'Kunle Ade', email: 'kunle@example.com', phone: '08062223333', role: 'buyer', consent: true });
    const b = bodies.find((x) => x.event === 'newsletter_welcome');
    assert.match(b.email_html, /^<!doctype html>/);
    assert.match(b.email_body, /^Hi Kunle,/);
    assert.equal(b.to_email, 'kunle@example.com');
  } finally { globalThis.fetch = realFetch; }
});
