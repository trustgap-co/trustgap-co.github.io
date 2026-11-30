import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, login, SELLER, BUYER, adminLogin } from './helpers.js';

const adminToken = async (t) => (await adminLogin(t));
const NORA = { name: 'Nora', email: 'nora@trustgap.ng', phone: '08051112222', role: 'cr_admin', password: 'temporary-pass-1' };
const ADA = { name: 'Ada', email: 'ada@trustgap.ng', phone: '08053334444', role: 'customer_relations', password: 'temporary-pass-2' };

async function noraToken(t) {
  const a = await t.post('/api/team/login', { email: NORA.email, password: NORA.password });
  const b = await t.post('/api/team/login', { email: NORA.email, password: NORA.password, code: a.data.dev_code });
  await t.post('/api/team/password', { current_password: NORA.password, new_password: 'nora-own-password-1' }, b.data.token);
  const c = await t.post('/api/team/login', { email: NORA.email, password: 'nora-own-password-1' });
  return (await t.post('/api/team/login', { email: NORA.email, password: 'nora-own-password-1', code: c.data.dev_code })).data.token;
}

// Two sellers (one opted in to news), one buyer who paid (opted in), two team members.
async function world() {
  const t = boot();
  const admin = await adminToken(t);
  const s1 = await onboardSeller(t);
  await t.post('/api/seller/marketing', { opt_in: true }, s1);
  const s2 = await onboardSeller(t, { ...SELLER, phone: '08022223333', email: 'two@example.com' });
  const deal = await createDeal(t, s1);
  const { trackToken } = await buyerPays(t, deal.token, { ...BUYER, marketing_opt_in: 'yes' });
  await t.post('/api/admin/team', NORA, admin);
  await t.post('/api/admin/team', ADA, admin);
  return { t, admin, s1, s2, trackToken, nora: await noraToken(t) };
}
const NOTICE = { kind: 'service', audiences: ['sellers', 'buyers', 'team'], channels: ['banner', 'sms', 'email'], title: 'New fees from 1 December', body: 'The TrustGap fee changes on 1 December. See the details on our site.', sms: 'Fees change on 1 Dec. Details on trustgap-co.github.io' };

test('preview counts each audience and the SMS cost; the Customer Relations Admin can use it too', async () => {
  const { t, admin, nora } = await world();
  const p = (await t.post('/api/admin/announcements/preview', NOTICE, admin)).data.preview;
  assert.deepEqual(p.by_audience, { sellers: 2, buyers: 1, team: 2 });
  assert.equal(p.people, 5);
  assert.equal(p.sms_to, 5);
  assert.equal(p.sms_pages, 1);
  assert.equal(p.sms_cost_naira, 25);
  assert.match(p.sms_sample, /^TrustGap: Fees change/);
  const offer = (await t.post('/api/admin/announcements/preview', { ...NOTICE, kind: 'marketing' }, nora)).data.preview;
  assert.deepEqual(offer.by_audience, { sellers: 1, buyers: 1 }, 'offers: opted-in only, never the team');
  assert.match(offer.sms_sample, /Stop: https:\/\/api\.test\/u\/s1\./);
  // Team members (not the Customer Relations Admin) can't.
  const ada = await t.post('/api/team/login', { email: ADA.email, password: ADA.password });
  assert.equal((await t.get('/api/admin/announcements', ada.data.token)).status, 401);
});

test('sending: banners show at once, texts go out a few per timer run, and can be stopped', async () => {
  const { t, admin, s1, trackToken, nora } = await world();
  t.env.ANNOUNCE_PER_RUN = '2';
  assert.equal((await t.post('/api/admin/announcements', NOTICE, nora)).status, 400, 'needs confirm');
  const sent = (await t.post('/api/admin/announcements', { ...NOTICE, confirm: true }, nora)).data;
  assert.equal(sent.queued, 5);
  // Banners: seller dashboard, buyer tracking page, team portal.
  assert.equal((await t.get('/api/seller/announcements', s1)).data.announcements[0].title, NOTICE.title);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.announcements[0].title, NOTICE.title);
  assert.equal((await t.get('/api/team/announcements', nora)).data.announcements.length, 1);
  // Two went out straight away; the rest wait for the timer.
  const count = async (s) => (await t.one("SELECT COUNT(*) n FROM outbox WHERE announcement_id = ? AND status = ?", sent.id, s)).n;
  assert.equal(await count('queued'), 3);
  await t.scheduled();
  assert.equal(await count('queued'), 1);
  const list = (await t.get('/api/admin/announcements', admin)).data.announcements;
  assert.equal(list[0].created_by, 'team:Nora');
  const stop = (await t.post(`/api/admin/announcements/${sent.id}/stop`, {}, admin)).data;
  assert.equal(stop.not_sent, 1);
  assert.equal((await t.get('/api/seller/announcements', s1)).data.announcements.length, 0);
  await t.scheduled();
  assert.equal(await count('stopped'), 1);
  const row = await t.one("SELECT sms, email_subject, email_body, sms_route FROM outbox WHERE announcement_id = ? LIMIT 1", sent.id);
  assert.match(row.sms, /^TrustGap: Fees change/);
  assert.equal(row.email_subject, NOTICE.title);
  assert.match(row.email_body, /The TrustGap fee changes/);
  assert.equal(row.sms_route, null, 'service notices use the normal route');
});

test('offers: opted-in only, promotional route, a working stop link; banners only for the opted-in', async () => {
  const { t, admin, s1, s2 } = await world();
  const sent = (await t.post('/api/admin/announcements', { ...NOTICE, kind: 'marketing', audiences: ['sellers', 'buyers'], confirm: true }, admin)).data;
  assert.equal(sent.queued, 2);
  assert.equal((await t.get('/api/seller/announcements', s1)).data.announcements.length, 1);
  assert.equal((await t.get('/api/seller/announcements', s2)).data.announcements.length, 0, 'not opted in: no offer banner');
  const row = await t.one("SELECT sms, sms_route, email_body FROM outbox WHERE announcement_id = ? AND to_phone = '+2348031234567'", sent.id);
  assert.equal(row.sms_route, 'bulk');
  assert.match(row.email_body, /Stop them here/);
  const link = row.sms.match(/Stop: (\S+)/)[1];
  const path = new URL(link).pathname;
  assert.match((await t.get(path)).data, /Stop TrustGap news and offers\?/);
  assert.ok((await t.one('SELECT marketing_opt_in_at FROM sellers WHERE id = 1')).marketing_opt_in_at, 'opening the link alone changes nothing');
  assert.match((await t.post(path, {})).data, /won’t get TrustGap news/);
  assert.equal((await t.one('SELECT marketing_opt_in_at FROM sellers WHERE id = 1')).marketing_opt_in_at, null);
  assert.match((await t.get(path.slice(0, -2) + 'xx')).data, /isn’t valid/, 'a changed link is refused');
  // Next offer: only the buyer is left.
  const again = (await t.post('/api/admin/announcements/preview', { ...NOTICE, kind: 'marketing' }, admin)).data.preview;
  assert.deepEqual(again.by_audience, { sellers: 0, buyers: 1 });
});

test('a test goes to the sender straight away', async () => {
  const { t, nora } = await world();
  const r = (await t.post('/api/admin/announcements/test', { ...NOTICE, channels: ['sms'] }, nora)).data.test;
  assert.equal(r.phone, '+2348051112222');
  const row = await t.one("SELECT to_phone, sms FROM outbox WHERE event = 'announcement_test'");
  assert.match(row.sms, /Fees change/);
});

test('promotional sender ID and route for offers on KudiSMS', async () => {
  const { sendSms } = await import('../src/providers/notify/kudisms.js');
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, body: init.body }); return new Response(JSON.stringify({ status: 'success', error_code: '000', data: '1|x' })); };
  try {
    await sendSms({ KUDISMS_API_KEY: 'k', KUDISMS_SENDER_ID: 'TrustGap', KUDISMS_PROMO_SENDER_ID: 'TGOffers' }, '+2348031234567', 'hi', { route: 'bulk' });
    await sendSms({ KUDISMS_API_KEY: 'k', KUDISMS_SENDER_ID: 'TrustGap' }, '+2348031234567', 'hi');
  } finally { globalThis.fetch = realFetch; }
  assert.equal(calls[0].url, 'https://my.kudisms.net/api/sms');
  assert.equal(calls[0].body.get('senderID'), 'TGOffers');
  assert.equal(calls[0].body.get('gateway'), '2');
  assert.equal(calls[1].url, 'https://my.kudisms.net/api/corporate');
});

test('the seller’s bell: a welcome on sign-up, announcements, unread count, banner, read on any phone', async () => {
  const t = boot();
  const admin = await adminToken(t);
  const s = await onboardSeller(t);
  let inbox = (await t.get('/api/seller/notifications', s)).data;
  assert.equal(inbox.items.length, 1);
  assert.equal(inbox.items[0].kind, 'welcome');
  assert.match(inbox.items[0].title, /Welcome to TrustGap, Bayo Kicks/);
  assert.equal(inbox.unread, 1);
  assert.equal(inbox.banner.key, inbox.items[0].key, 'the welcome shows as the banner on first login');
  // Closing the banner (or opening the bell) marks it read.
  await t.post('/api/seller/notifications/seen', { up_to: inbox.items[0].created_at }, s);
  inbox = (await t.get('/api/seller/notifications', s)).data;
  assert.equal(inbox.unread, 0);
  assert.equal(inbox.banner, null);
  // A new announcement: unread, and the banner.
  t.advanceHours(1);
  await t.post('/api/admin/announcements', { ...NOTICE, audiences: ['sellers'], channels: ['banner'], confirm: true }, admin);
  inbox = (await t.get('/api/seller/notifications', s)).data;
  assert.equal(inbox.unread, 1);
  assert.equal(inbox.items[0].title, NOTICE.title);
  assert.equal(inbox.banner.title, NOTICE.title);
  // SMS-only announcements are kept in the bell too, but never as a banner.
  t.advanceHours(1);
  await t.post('/api/admin/announcements', { ...NOTICE, title: 'Text only', audiences: ['sellers'], channels: ['sms'], confirm: true }, admin);
  inbox = (await t.get('/api/seller/notifications', s)).data;
  assert.equal(inbox.unread, 2);
  assert.equal(inbox.items[0].title, 'Text only');
  assert.equal(inbox.banner.title, NOTICE.title);
  // Logged in on another phone: same read state.
  await t.post('/api/seller/notifications/seen', { up_to: inbox.items[0].created_at }, s);
  const other = await login(t);
  assert.equal((await t.get('/api/seller/notifications', other)).data.unread, 0);
  // Never "read" into the future.
  await t.post('/api/seller/notifications/seen', { up_to: '2999-01-01T00:00:00Z' }, s);
  assert.ok((await t.one('SELECT notifications_seen_at x FROM sellers WHERE id = 1')).x < '2999');
});

test('personal: {first_name} and {business_name} are filled in for each person, everywhere', async () => {
  const { t, admin, s1, trackToken, nora } = await world();
  const hello = { ...NOTICE, title: 'Hi {first_name}', body: 'Good news for {business_name}.', sms: 'Hi {first_name}, news for {business_name}.' };
  const p = (await t.post('/api/admin/announcements/preview', hello, admin)).data.preview;
  assert.equal(p.sms_sample, 'TrustGap: Hi Adebayo, news for Bayo Kicks.');
  await t.post('/api/admin/announcements', { ...hello, confirm: true }, admin);
  const rows = await t.db("SELECT to_phone, sms, email_subject FROM outbox WHERE event = 'announcement_service' ORDER BY id");
  const by = Object.fromEntries(rows.map((r) => [r.to_phone, r]));
  assert.equal(by['+2348031234567'].sms, 'TrustGap: Hi Adebayo, news for Bayo Kicks.');
  assert.equal(by['+2348091234567'].sms, 'TrustGap: Hi Chioma, news for Chioma.', 'a buyer has no business: their first name');
  assert.equal(by['+2348051112222'].email_subject, 'Hi Nora');
  const bell = (await t.get('/api/seller/notifications', s1)).data;
  assert.equal(bell.items[0].title, 'Hi Adebayo');
  assert.equal(bell.items[0].body, 'Good news for Bayo Kicks.');
  assert.match(bell.items.find((x) => x.kind === 'welcome').body, /^Hi Adebayo, we’re glad you’re here\. Your buyers can now pay Bayo Kicks safely/);
  assert.equal((await t.get(`/api/track/${trackToken}`)).data.announcements[0].title, 'Hi Chioma');
  assert.equal((await t.get('/api/team/announcements', nora)).data.announcements[0].title, 'Hi Nora');
});
