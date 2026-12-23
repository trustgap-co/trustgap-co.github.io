import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, adminLogin, SELLER } from './helpers.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('Accepted'); });
afterEach(() => (globalThis.fetch = realFetch));
const HOOK = { LEADS_WEBHOOK_URL: 'https://hook.make.test/leads' };

test('import: only people who asked to be contacted, nobody twice, codes from the sheet kept, nobody messaged', async () => {
  const t = boot(HOOK);
  const admin = await adminLogin(t);
  await t.post('/api/leads', { form: 'early_access', submission_id: 'x1', role: 'buyer', consent: 'yes', name: 'Already', phone: '08030000001' });
  const before = (await t.one('SELECT COUNT(*) n FROM outbox')).n;
  const rows = [
    { name: 'Ada Eze', phone: '0803 000 0002', email: '', role: 'seller', early_access: 'yes', invite_code: 'ADAEZ123', submitted_at_lagos: '2026-11-02 14:30' },
    { name: 'Bola', phone: '', email: 'bola@example.com', role: 'buyer', early_access: 'yes' },
    { name: 'Anon', phone: '08030000003', role: 'buyer', early_access: 'no' },
    { name: 'Nothing', phone: 'abc', email: 'nope', early_access: 'yes' },
    { name: 'Already', phone: '+2348030000001', email: 'already@example.com', early_access: 'yes', role: 'buyer' },
    { name: 'Chi', phone: '08030000004', role: 'both', consent: 'yes' },
  ];
  const dry = (await t.post('/api/admin/crm/import', { rows, dry_run: true }, admin)).data;
  assert.deepEqual(dry, { rows: 6, added: 3, updated: 1, already: 0, no_permission: 1, no_contact: 1, added_with_phone: 2 });
  assert.equal((await t.one('SELECT COUNT(*) n FROM early_access')).n, 1, 'a check changes nothing');
  const done = (await t.post('/api/admin/crm/import', { rows, dry_run: false }, admin)).data;
  assert.deepEqual(done, dry);
  const ada = await t.one("SELECT * FROM early_access WHERE phone = '+2348030000002'");
  assert.equal(ada.code, 'ADAEZ123');
  assert.equal(ada.role, 'seller');
  assert.equal(ada.created_at, '2026-11-02T13:30:00.000Z');
  assert.equal((await t.one("SELECT email FROM early_access WHERE phone = '+2348030000001'")).email, 'already@example.com');
  assert.equal((await t.one('SELECT COUNT(*) n FROM outbox')).n, before, 'nobody is messaged by an import');
  // Again: nothing new.
  const again = (await t.post('/api/admin/crm/import', { rows }, admin)).data;
  assert.equal(again.added + again.updated, 0);
  assert.equal(again.already, 4);
  // The old code from the sheet works as an invite link.
  assert.equal((await t.get('/api/early-access/ADAEZ123')).status, 200);
  // Chunks of 25 at most, admin only.
  assert.equal((await t.post('/api/admin/crm/import', { rows: Array(26).fill(rows[0]) }, admin)).status, 400);
});

test('SMS to the early-access list: sellers and buyers groups, stop link, people already using TrustGap left out', async () => {
  const t = boot(HOOK);
  const admin = await adminLogin(t);
  const rows = [
    { name: 'Sade Seller', phone: '08030000011', role: 'seller', early_access: 'yes' },
    { name: 'Bimpe Both', phone: '08030000012', role: 'both', early_access: 'yes' },
    { name: 'Bayo Buyer', phone: '08030000013', role: 'buyer', early_access: 'yes' },
    { name: 'Kemi Curious', phone: '08030000014', role: 'curious', early_access: 'yes' },
    { name: 'Emeka Email', email: 'emeka@example.com', role: 'buyer', early_access: 'yes' },
    { name: 'Olu Opted', phone: '08030000015', role: 'seller', early_access: 'yes' },
  ];
  await t.post('/api/admin/crm/import', { rows }, admin);
  // Olu opts out; Sade already has a seller account with that number.
  const olu = await t.one("SELECT id FROM early_access WHERE phone = '+2348030000015'");
  await t.db('UPDATE early_access SET unsubscribed_at = ? WHERE id = ?', new Date().toISOString(), olu.id);
  await onboardSeller(t, { ...SELLER, phone: '08030000011' });
  const base = { kind: 'marketing', channels: ['sms'], title: 'Early access', body: 'Your early access is ready.' };
  const sellers = { ...base, audiences: ['ea_sellers'], sms: 'Hi {first_name}, sell safely with TrustGap: trustgap.co/sell.html' };
  const p = (await t.post('/api/admin/announcements/preview', sellers, admin)).data.preview;
  assert.equal(p.sms_to, 1, 'only Bimpe: Sade already sells, Olu opted out');
  assert.match(p.sms_sample, /^TrustGap: Hi Bimpe, sell safely.*Stop: http/);
  const buyers = { ...base, audiences: ['ea_buyers'], sms: 'Hi {first_name}, buy safely: trustgap.co/buy.html' };
  const pb = (await t.post('/api/admin/announcements/preview', buyers, admin)).data.preview;
  assert.equal(pb.people, 3, 'Bayo, Kemi and Emeka');
  assert.equal(pb.sms_to, 2, 'Emeka has no phone');
  const sent = (await t.post('/api/admin/announcements', { ...buyers, confirm: true }, admin)).data;
  const out = await t.db('SELECT to_phone, sms, sms_route FROM outbox WHERE announcement_id = ? ORDER BY id', sent.id);
  assert.deepEqual(out.map((o) => o.to_phone), ['+2348030000013', '+2348030000014']);
  assert.ok(out.every((o) => o.sms_route === 'bulk' && /Stop: http\S+\/u\/e\d+\./.test(o.sms)));
  // A service notice to the list still carries the stop link; a banner alone is refused.
  const svc = (await t.post('/api/admin/announcements/preview', { ...buyers, kind: 'service' }, admin)).data.preview;
  assert.match(svc.sms_sample, /Stop: http/);
  assert.equal((await t.post('/api/admin/announcements/preview', { ...buyers, channels: ['banner'] }, admin)).status, 400);
  // The stop link works.
  const token = out[0].sms.match(/\/u\/(\S+)$/)[1];
  assert.equal((await t.get(`/u/${token}`)).status, 200);
  await t.post(`/u/${token}`, {});
  assert.ok((await t.one("SELECT unsubscribed_at FROM early_access WHERE phone = '+2348030000013'")).unsubscribed_at);
});

test('a big send keeps moving: one failing timer step doesn’t stop texts; stuck texts go back in the queue; send now', async () => {
  const t = boot({ ...HOOK, ANNOUNCE_PER_RUN: '2', KUDISMS_API_KEY: 'k', KUDISMS_SENDER_ID: 'TrustGap' });
  globalThis.fetch = async () => new Response(JSON.stringify({ status: 'success', message_id: 'm1', balance: '1000' }), { headers: { 'content-type': 'application/json' } });
  const admin = await adminLogin(t);
  const rows = Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, phone: `0803000010${i}`, role: 'buyer', early_access: 'yes' }));
  await t.post('/api/admin/crm/import', { rows }, admin);
  const msg = { kind: 'marketing', channels: ['sms'], audiences: ['ea_buyers'], title: 'Early access', body: 'Your early access is ready.', sms: 'Hi {first_name}, trustgap.co/buy.html' };
  const sent = (await t.post('/api/admin/announcements', { ...msg, confirm: true }, admin)).data;
  assert.equal(sent.queued, 7);
  const count = async (status) => (await t.one('SELECT COUNT(*) n FROM outbox WHERE announcement_id = ? AND status = ?', sent.id, status)).n;
  await new Promise((r) => setTimeout(r, 20));
  const afterSend = await count('sent');
  // A later timer step breaks (here: a missing table); the texts still go out.
  await t.db('DROP TABLE returns');
  await t.scheduled();
  assert.equal(await count('sent'), afterSend + 2);
  const r = (await t.post('/api/admin/jobs', {}, admin)).data.result;
  assert.ok(r.errors.some((e) => e.startsWith('courier status')), 'the failure is reported');
  assert.ok('released' in r && r.announcementsSent === 2, 'steps before and after it still ran');
  // A batch picked up by a run that was cut off (still 'pending' 20 minutes later) goes back in the queue.
  const stuck = await t.one("SELECT id FROM outbox WHERE announcement_id = ? AND status = 'queued' ORDER BY id LIMIT 1", sent.id);
  await t.db("UPDATE outbox SET status = 'pending', claimed_at = ? WHERE id = ?", new Date(Date.now() + t.clock.offsetMs - 20 * 60_000).toISOString(), stuck.id);
  const now = (await t.post('/api/admin/announcements/send-now', {}, admin)).data;
  assert.equal(now.sent, 1, 'only the stuck one was left');
  assert.equal(now.waiting, 0);
  assert.equal(await count('sent'), 7);
  assert.equal((await t.one('SELECT COUNT(DISTINCT to_phone) n FROM outbox WHERE announcement_id = ?', sent.id)).n, 7, 'nobody twice');
});
