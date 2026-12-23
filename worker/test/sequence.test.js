import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, adminLogin, SELLER } from './helpers.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('Accepted'); });
afterEach(() => (globalThis.fetch = realFetch));

const HOOK = { LEADS_WEBHOOK_URL: 'https://hook.make.test/leads' };
let n = 0;
const join = (t, person) => t.post('/api/leads', { form: 'early_access', submission_id: `q-${++n}`, role: 'seller', consent: 'yes', ...person });
// Moves the test clock to 10am Lagos time on a later day (emails only go 8am to 8pm Lagos).
let jumps = 0;
const tenAmLagos = (t, days = 0) => {
  const now = new Date(Date.now() + t.clock.offsetMs);
  // 10am Lagos (9am UTC), a little later each time so "a day later" is always more than 24 hours.
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, 9, 0, 0) + (++jumps) * 300_000);
  t.clock.offsetMs += target - now;
};
const sequenceEmails = (t) => t.db("SELECT to_email, email_subject, email_body FROM outbox WHERE event = 'ea_sequence' ORDER BY id");

test('merge: a WhatsApp entry and an email entry for one person become one contact; the old code still works', async () => {
  const t = boot(HOOK);
  const admin = await adminLogin(t);
  const first = (await join(t, { name: 'Silentdove', phone: '07068053948' })).data.invite.code;
  const friendOfFirst = await join(t, { name: 'Ngozi', phone: '08020000001', ref: first });
  const second = (await join(t, { name: 'Silentdove', email: 'dove@example.com', role: 'seller' })).data.invite.code;
  await join(t, { name: 'Tunde', phone: '08020000002', ref: second });
  assert.ok(friendOfFirst.data.invite);
  const dash = (await t.get('/api/admin/crm', admin)).data;
  assert.equal(dash.possible_duplicates.length, 1);
  const pair = dash.possible_duplicates[0];
  assert.deepEqual([pair.a.phone, pair.b.email], ['+2347068053948', 'dove@example.com']);
  await t.post('/api/admin/crm/contact/note', { key: pair.b.key, body: 'Asked about fees on email' }, admin);
  await t.post('/api/admin/crm/contact/tags', { key: pair.b.key, tags: 'Lagos' }, admin);
  const merged = await t.post('/api/admin/crm/merge', { keep: pair.a.key, drop: pair.b.key }, admin);
  assert.equal(merged.status, 200, JSON.stringify(merged.data));
  const c = merged.data.contact;
  assert.deepEqual([c.phone, c.email, c.early_access.code, c.early_access.friends_joined], ['+2347068053948', 'dove@example.com', first, 2]);
  assert.equal(c.early_access.merged_codes, second);
  assert.deepEqual(c.tags, ['Lagos']);
  assert.ok(merged.data.timeline.some((x) => x.text === 'Asked about fees on email'));
  const list = (await t.get('/api/admin/crm/contacts?type=early_access', admin)).data.contacts;
  assert.equal(list.filter((x) => x.name === 'Silentdove').length, 1);
  assert.equal((await t.get('/api/admin/crm', admin)).data.possible_duplicates.length, 0);
  // The second code still works, for the kept person.
  const info = (await t.get(`/api/early-access/${second}`)).data;
  assert.deepEqual([info.valid, info.code, info.joined], [true, first, 2]);
  // Joining again by either contact finds the one entry.
  assert.equal((await join(t, { name: 'Silentdove', email: 'dove@example.com' })).data.invite.code, first);
  // Two different phone numbers are never merged.
  await join(t, { name: 'Same Name', phone: '08020000003' });
  await join(t, { name: 'Same Name', phone: '08020000004' });
  assert.equal((await t.get('/api/admin/crm', admin)).data.possible_duplicates.length, 0);
});

test('sequence: steps in order, by role, during the day, until they use TrustGap or opt out', async () => {
  const t = boot(HOOK);
  let admin = await adminLogin(t);
  const relogin = async () => { admin = await adminLogin(t); };
  tenAmLagos(t, 1);
  await join(t, { name: 'Ada Seller', email: 'ada@example.com', phone: SELLER.phone, role: 'seller' });
  await join(t, { name: 'Bola Buyer', email: 'bola@example.com', role: 'buyer' });
  await join(t, { name: 'No Email', phone: '08020000009', role: 'buyer' });
  const step = async (b) => { await relogin(); return t.post('/api/admin/crm/sequence/steps', { active: true, audience: 'all', wait_days: 0, ...b }, admin); };
  assert.equal((await step({ subject: 'Hi {first_name}', body: 'Your invite link is {invite_link} and your code {early_access_code}.', wait_days: 1 })).status, 200);
  assert.equal((await step({ subject: 'For sellers', body: 'How to create your first TrustGap link after launch.', audience: 'seller', wait_days: 2 })).status, 200);
  assert.equal((await step({ subject: 'Bad {name}', body: 'This placeholder does not exist at all.' })).status, 400);
  // Not yet due (1 day after joining).
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 0);
  await relogin();
  let o = (await t.get('/api/admin/crm/sequence', admin)).data;
  assert.equal(o.steps[0].waiting, 2);
  assert.equal(o.people.no_email, 1);
  tenAmLagos(t, 1);
  await t.scheduled();
  let mails = await sequenceEmails(t);
  assert.deepEqual(mails.map((m) => [m.to_email, m.email_subject]).sort(), [['ada@example.com', 'Hi Ada'], ['bola@example.com', 'Hi Bola']]);
  assert.match(mails[0].email_body, /early-access\.html\?ref=[A-Z]+\d+/);
  assert.match(mails[0].email_body, /EARLYGAP/);
  assert.match(mails[0].email_body, /Stop them here/);
  // Run again the same day: nothing twice.
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 2);
  // At night nothing goes, even when due.
  tenAmLagos(t, 2);
  t.advanceHours(12); // 10pm Lagos
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 2);
  // Next morning: step 2 goes to the seller only.
  tenAmLagos(t, 1);
  await t.scheduled();
  mails = await sequenceEmails(t);
  assert.deepEqual(mails.slice(2).map((m) => [m.to_email, m.email_subject]), [['ada@example.com', 'For sellers']]);
  // A new step: Ada opens a seller account first, so only Bola gets it; then Bola opts out.
  await step({ subject: 'Launch is close', body: 'TrustGap opens soon. Here is what to expect on launch day.', wait_days: 0 });
  await onboardSeller(t);
  const bola = (await t.db("SELECT id FROM early_access WHERE email = 'bola@example.com'"))[0];
  await t.scheduled();
  mails = await sequenceEmails(t);
  assert.deepEqual(mails.slice(3).map((m) => m.to_email), ['bola@example.com']);
  await relogin();
  o = (await t.get('/api/admin/crm/sequence', admin)).data;
  assert.equal(o.people.using_trustgap, 1);
  await t.post('/api/admin/crm/sequence/steps', { active: true, audience: 'all', wait_days: 0, subject: 'One more', body: 'Another early-access update for you here.' }, admin);
  const key = 'mail:bola@example.com';
  const stopped = await t.post('/api/admin/crm/contact/sequence', { key, stop: true }, admin);
  assert.equal(stopped.data.sequence.out, 'stopped_by_team');
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 4);
  await t.post('/api/admin/crm/contact/sequence', { key, stop: false }, admin);
  await t.db('UPDATE early_access SET unsubscribed_at = ? WHERE id = ?', new Date().toISOString(), bola.id);
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 4, 'opted out');
});

test('sequence: daily limit, switched-off steps, order, test email, admin only for editing', async () => {
  const t = boot({ ...HOOK, EA_SEQUENCE_DAILY_LIMIT: '3' });
  let admin = await adminLogin(t);
  const relogin = async () => { admin = await adminLogin(t); };
  tenAmLagos(t, 1);
  await relogin();
  for (let i = 0; i < 5; i++) await join(t, { name: `P${i}`, email: `p${i}@example.com` });
  const a = (await t.post('/api/admin/crm/sequence/steps', { active: false, audience: 'all', wait_days: 0, subject: 'Draft', body: 'A draft that is switched off for now.' }, admin)).data;
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 0, 'a switched-off step sends nothing');
  const id = a.steps[0].id;
  await relogin();
  await t.post(`/api/admin/crm/sequence/steps/${id}`, { ...a.steps[0], active: true }, admin);
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 3, 'at most 3 a day');
  tenAmLagos(t, 1);
  await t.scheduled();
  assert.equal((await sequenceEmails(t)).length, 5);
  // Order: a second step moved up.
  await relogin();
  const b = (await t.post('/api/admin/crm/sequence/steps', { active: true, audience: 'all', wait_days: 0, subject: 'Second', body: 'Second email in the sequence here.' }, admin)).data;
  const moved = (await t.post(`/api/admin/crm/sequence/steps/${b.steps[1].id}/move`, { dir: 'up' }, admin)).data;
  assert.deepEqual(moved.steps.map((s) => s.subject), ['Second', 'Draft']);
  const test_ = await t.post('/api/admin/crm/sequence/test', { subject: 'Hello {first_name}', body: 'Your link: {invite_link} and code {early_access_code}.', to: 'me@example.com' }, admin);
  assert.equal(test_.status, 200);
  const sent = await t.one("SELECT email_subject FROM outbox WHERE event = 'ea_sequence_test'");
  assert.equal(sent.email_subject, '[Test] Hello Ada');
  assert.equal((await t.post(`/api/admin/crm/sequence/steps/${id}/delete`, {}, admin)).data.steps.length, 1);
  // Without an admin login: refused.
  assert.equal((await t.get('/api/admin/crm/sequence')).status, 401);
});
