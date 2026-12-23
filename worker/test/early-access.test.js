import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, SELLER, BUYER } from './helpers.js';

let realFetch;
let sheet;
beforeEach(() => {
  realFetch = globalThis.fetch;
  sheet = [];
  globalThis.fetch = async (url, init = {}) => {
    sheet.push(Object.fromEntries(new URLSearchParams(String(init.body))));
    return new Response('Accepted');
  };
});
afterEach(() => (globalThis.fetch = realFetch));

const HOOK = { LEADS_WEBHOOK_URL: 'https://hook.make.test/leads' };
let n = 0;
const join = (t, person, ref) => t.post('/api/leads', { form: 'early_access', submission_id: `s-${++n}`, role: 'seller', consent: 'yes', ...person, ...(ref ? { ref } : {}) });
const ADA = { name: 'Adebayo', phone: SELLER.phone, email: 'bayo@example.com' };
const friend = (i, extra = {}) => ({ name: `Friend${i}`, phone: `0802000000${i}`, ...extra });

test('joining gives an invite link; joining again gives the same one; the sheet gets the code and the inviter', async () => {
  const t = boot(HOOK);
  const a = (await join(t, ADA)).data.invite;
  assert.match(a.code, /^ADEBA\d{3}$/);
  assert.equal(a.link, `https://site.test/early-access.html?ref=${a.code}`);
  assert.equal((await join(t, { ...ADA, name: 'Bayo again' })).data.invite.code, a.code, 'one invite per phone');
  assert.equal((await join(t, { name: 'X', email: 'BAYO@example.com' })).data.invite.code, a.code, 'or per email');

  const f = (await join(t, friend(1), a.code.toLowerCase())).data.invite;
  assert.notEqual(f.code, a.code);
  assert.equal(sheet.at(-1).invited_by, a.code);
  assert.equal(sheet.at(-1).invite_code, f.code);
  assert.equal(sheet.at(-1).ref, undefined);

  const info = (await t.get(`/api/early-access/${a.code}`)).data;
  assert.deepEqual({ ...info, link: undefined }, { valid: true, code: a.code, inviter: 'Adebayo', link: undefined, joined: 1, verified: 0, seller_cap: 5, buyer_cap: 3, seller_reward: 0, buyer_reward: 0 });
  assert.equal((await t.get('/api/early-access/NOPE')).data.valid, false);
  // The survey's last step joins too.
  const s = await t.post('/api/leads', { form: 'survey', submission_id: 'sv-1', early_access: 'yes', name: 'Ngozi', phone: '08020000099', ref: a.code });
  assert.ok(s.data.invite.code);
  assert.equal((await t.get(`/api/early-access/${a.code}`)).data.joined, 2);
  // No contact, no invite.
  assert.equal((await t.post('/api/leads', { form: 'survey', submission_id: 'sv-2', early_access: 'no' })).data.invite, undefined);
});

test('seller rewards: one half-fee deal per friend who becomes a real user, up to 5, given at launch', async () => {
  const t = boot(HOOK);
  const code = (await join(t, ADA)).data.invite.code;
  for (let i = 1; i <= 7; i++) await join(t, friend(i), code);
  assert.equal((await t.get(`/api/early-access/${code}`)).data.joined, 7);

  // Two friends become sellers before Ada has an account: counted, given once Ada signs up.
  for (const i of [1, 2]) await onboardSeller(t, { ...SELLER, phone: `0802000000${i}`, email: `f${i}@x.ng`, business_name: `Shop ${i}` });
  assert.equal((await t.get(`/api/early-access/${code}`)).data.verified, 2);
  const ada = await onboardSeller(t);
  assert.equal((await t.get('/api/seller/me', ada)).data.seller.free_deals, 2);
  assert.match((await t.db("SELECT sms FROM outbox WHERE event = 'early_access_reward'"))[0].sms, /2 half-fee deals/);

  // Five more: capped at 5 in total.
  for (const i of [3, 4, 5, 6, 7]) await onboardSeller(t, { ...SELLER, phone: `0802000000${i}`, email: `f${i}@x.ng`, business_name: `Shop ${i}` });
  assert.equal((await t.get('/api/seller/me', ada)).data.seller.free_deals, 5);
  const info = (await t.get(`/api/early-access/${code}`)).data;
  assert.equal(info.verified, 7);
  assert.equal(info.seller_reward, 5);
  // A half-fee deal: 50% off.
  assert.equal((await t.post('/api/seller/quote', (await import('./helpers.js')).DEAL, ada)).data.price.platformFee, 90_000);
});

test('buyer rewards: one more use of the early-access code per friend who becomes a real user, up to 3', async () => {
  const t = boot(HOOK);
  const code = (await join(t, { name: 'Chioma', phone: BUYER.buyer_phone, role: 'buyer' })).data.invite.code;
  await join(t, friend(1), code);
  const seller = await onboardSeller(t);
  const pay = async () => {
    const deal = await createDeal(t, seller);
    const accept = await t.post(`/api/deals/${deal.token}/accept`, { penalty_acknowledged: true, terms_accepted: true, promo_code: 'EARLYGAP' });
    return t.post(`/api/deals/${deal.token}/pay`, { ...BUYER, checkout_id: accept.data.checkout_id, expected_total: accept.data.total });
  };
  const first = await pay();
  assert.equal(first.status, 200);
  await (await import('./helpers.js')).completePayment(t, first.data.payment_url);
  assert.match((await pay()).data.error, /already used the early-access code/);
  // The friend becomes a real user (here, a seller): Chioma gets a second use.
  await onboardSeller(t, { ...SELLER, phone: '08020000001', email: 'f1@x.ng', business_name: 'Shop 1' });
  assert.equal((await t.get(`/api/early-access/${code}`)).data.buyer_reward, 1);
  assert.equal((await pay()).status, 200);
});

test('a paying buyer counts as a real user for whoever invited them', async () => {
  const t = boot(HOOK);
  const code = (await join(t, ADA)).data.invite.code;
  await join(t, { name: 'Chioma', phone: BUYER.buyer_phone, role: 'buyer' }, code);
  const ada = await onboardSeller(t);
  assert.equal((await t.get('/api/seller/me', ada)).data.seller.free_deals, 0);
  const other = await onboardSeller(t, { ...SELLER, phone: '08030000077', email: 'o@x.ng', business_name: 'Other' });
  await buyerPays(t, (await createDeal(t, other)).token);
  assert.equal((await t.get('/api/seller/me', ada)).data.seller.free_deals, 1);
});

test('the founder’s welcome email, with the story, the code and their invite link; opting out stops early-access emails', async () => {
  const t = boot(HOOK);
  const inv = (await join(t, ADA)).data.invite;
  const mails = await t.db("SELECT * FROM outbox WHERE event = 'early_access_welcome'");
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to_email, 'bayo@example.com');
  assert.match(mails[0].email_subject, /early-access list, Adebayo/);
  assert.match(mails[0].email_html, /Tubalcain M\./);
  assert.match(mails[0].email_html, /Facebook Marketplace/, 'the founder story');
  assert.match(mails[0].email_html, new RegExp(inv.code));
  assert.match(mails[0].sms, /EARLYGAP/);
  await join(t, ADA);
  assert.equal((await t.db("SELECT id FROM outbox WHERE event = 'early_access_welcome'")).length, 1, 'once');
  // Phone only first, email later: the welcome goes then.
  await join(t, friend(1));
  assert.equal((await t.db("SELECT id FROM outbox WHERE event = 'early_access_welcome'")).length, 1);
  await join(t, friend(1, { email: 'f1@x.ng' }));
  assert.equal((await t.db("SELECT id FROM outbox WHERE event = 'early_access_welcome'")).length, 2);
  // The opt-out link at the bottom works.
  const link = mails[0].sms.match(/Stop these emails: (\S+)/)[1];
  assert.equal((await t.post(new URL(link).pathname, {})).status, 200);
  assert.ok((await t.one('SELECT unsubscribed_at FROM early_access WHERE email = ?', 'bayo@example.com')).unsubscribed_at);
});

test('soft launch: only members the admin lets in can create a seller account; buyers and existing sellers are unaffected', async () => {
  const t = boot({ ...HOOK, SOFT_LAUNCH: 'on' });
  const existing = await t.post('/api/auth/signup', { ...SELLER, phone: '08030000077', email: 'o@x.ng' });
  assert.equal(existing.status, 403);
  assert.equal(existing.data.code, 'invite_only');
  await join(t, ADA);
  assert.equal((await t.post('/api/auth/signup', SELLER)).status, 403, 'on the list is not enough');

  const admin = await (await import('./helpers.js')).adminLogin(t);
  const key = '+2348031234567';
  const c = (await t.get(`/api/admin/crm/contact?key=${encodeURIComponent(key)}`, admin)).data.contact;
  assert.ok(c.types.includes('early_access'));
  assert.equal(c.early_access.access_granted_at, null);
  const granted = await t.post('/api/admin/crm/contact/early-access-grant', { key }, admin);
  assert.equal(granted.status, 200, JSON.stringify(granted.data));
  assert.ok(granted.data.contact.early_access.access_granted_at);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'early_access_granted'")).sms, /seller\/signup\.html\?access=1/);
  assert.equal((await t.post('/api/admin/crm/contact/early-access-grant', { key }, admin)).status, 409);

  const ada = await onboardSeller(t);
  assert.ok(ada);
  // Buyers can still pay Ada's links.
  const { trackToken } = await buyerPays(t, (await createDeal(t, ada)).token);
  assert.ok(trackToken);
});

test('CRM: early-access members are contacts, can be filtered and emailed as a group (only those who haven’t opted out)', async () => {
  const t = boot(HOOK);
  await join(t, ADA);
  await join(t, friend(1, { email: 'f1@x.ng' }));
  await join(t, friend(2, { email: 'f2@x.ng' }));
  const unsub = await t.one('SELECT id FROM early_access WHERE email = ?', 'f2@x.ng');
  await t.db('UPDATE early_access SET unsubscribed_at = ? WHERE id = ?', '2026-01-01', unsub.id);
  const admin = await (await import('./helpers.js')).adminLogin(t);
  const list = (await t.get('/api/admin/crm/contacts?type=early_access', admin)).data;
  assert.equal(list.total, 3);
  assert.equal(list.types.early_access, 'Early access');
  assert.equal((await t.get('/api/admin/crm/contacts?type=early_access&access=waiting', admin)).data.total, 3);
  const filter = { type: 'early_access' };
  const preview = (await t.post('/api/admin/crm/group-email/preview', { filter }, admin)).data;
  assert.equal(preview.will_receive, 2);
  const sent = await t.post('/api/admin/crm/group-email', { filter, subject: 'We open soon, {first_name}', body: 'Hi {first_name}, we open on 1 February.', confirm: true }, admin);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(sent.data.queued, 2);
  const out = await t.db("SELECT to_email, email_html FROM outbox WHERE event = 'crm_group_email' ORDER BY to_email");
  assert.deepEqual(out.map((o) => o.to_email), ['bayo@example.com', 'f1@x.ng']);
  assert.match(out[0].email_html, /you joined the TrustGap early-access list/);
  // One email to one member works as for anyone.
  const one = await t.post('/api/admin/crm/contact/email', { key: '+2348020000001', subject: 'Quick question', body: 'Hi {first_name}, what do you sell?' }, admin);
  assert.equal(one.status, 200, JSON.stringify(one.data));
});

test('one person, one early-access row: the survey then the early-access form, or a form sent twice', async () => {
  const t = boot(HOOK);
  // From an ad: the survey's first screen joins (Early access tab), then the finished survey (Survey tab).
  await join(t, { name: 'Bola', phone: '+234 803 999 8888' });
  await t.post('/api/leads', { form: 'survey', submission_id: 'sv-b', early_access: 'yes', name: 'Bola', phone: '08039998888' });
  assert.deepEqual(sheet.map((r) => [r.form, r.phone, r.repeat]), [['early_access', '+2348039998888', 'no'], ['survey', '+2348039998888', 'yes']]);
  // The early-access form again (another page, another day): nothing new, so no second row.
  const again = await join(t, { name: 'Bola', phone: '0803 999 8888' });
  assert.equal(again.data.duplicate, true);
  assert.equal(again.data.invite.code, sheet[0].invite_code);
  assert.equal(sheet.length, 2);
  // Organic survey first (Survey tab only), then the early-access form: that one is their first Early access row.
  sheet.length = 0;
  await t.post('/api/leads', { form: 'survey', submission_id: 'sv-a', early_access: 'yes', name: 'Ada', phone: '08031112222', email: 'ada@example.com' });
  await join(t, { name: 'Ada', phone: '08031112222' });
  await join(t, { name: 'Ada', email: 'ada@example.com' });
  assert.deepEqual(sheet.map((r) => [r.form, r.repeat, r.invite_code === sheet[0].invite_code]), [['survey', 'no', true], ['early_access', 'yes', true]]);
  assert.equal((await t.one('SELECT COUNT(*) n FROM early_access')).n, 2);
});

test('a WhatsApp number once and only an email next time, on the same phone: one member, one CRM contact', async () => {
  const t = boot(HOOK);
  await join(t, { name: 'Chidi', phone: '08035556666' });
  // The website sends what this phone gave before as known_phone; it never reaches the sheet.
  const r = await join(t, { name: 'Chidi', email: 'chidi@example.com', known_phone: '+2348035556666' });
  assert.equal(r.data.duplicate, undefined, 'a new email is news: the row goes, marked as a repeat');
  assert.equal(sheet.at(-1).repeat, 'yes');
  assert.ok(sheet.every((row) => !('known_phone' in row) && !('known_email' in row)));
  assert.deepEqual(await t.db('SELECT phone, email FROM early_access'), [{ phone: '+2348035556666', email: 'chidi@example.com' }]);
  // Without the hint (another phone), an email alone is a new member as before.
  await join(t, { name: 'Chidi', email: 'other@example.com' });
  assert.equal((await t.one('SELECT COUNT(*) n FROM early_access')).n, 2);
  // An email another member already has is never moved onto this one.
  await join(t, { name: 'Chidi', phone: '08035556666', email: 'other@example.com' });
  assert.equal((await t.one("SELECT email FROM early_access WHERE phone = '+2348035556666'")).email, 'chidi@example.com');
});
