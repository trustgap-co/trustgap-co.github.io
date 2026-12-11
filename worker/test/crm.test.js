import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, adminLogin, SELLER, BUYER, DEAL } from './helpers.js';

// Admin CRM: one contact per person across sellers, buyers and subscribers; stages from real data;
// notes, tags, follow-ups; one-to-one and group emails (group: only people who agreed to offers).

const q = (o) => new URLSearchParams(o).toString();

async function world() {
  const t = boot();
  const sellerToken = await onboardSeller(t, { ...SELLER, marketing_opt_in: true });
  const deal = await createDeal(t, sellerToken);
  await buyerPays(t, deal.token, { ...BUYER, marketing_opt_in: false });
  // A newsletter subscriber who is also the buyer (same email), and one who is new.
  // (Chioma gives another phone number, so she's matched by email.)
  const n1 = await t.post('/api/newsletter', { name: 'Chioma Okafor', phone: '0706 000 1234', email: BUYER.buyer_email, role: 'buyer', consent: true });
  const n2 = await t.post('/api/newsletter', { name: 'Musa Bello', phone: '0807 000 1111', email: 'musa@example.com', role: 'seller', consent: true });
  assert.equal(n1.status + n2.status, 400, JSON.stringify([n1.data, n2.data]));
  // A signed-up seller who hasn't verified.
  const s2 = await t.post('/api/auth/signup', { ...SELLER, full_name: 'Funmi Adeyemi', business_name: 'Funmi Bags', phone: '0805 111 2222', email: 'funmi@example.com' });
  await t.post('/api/auth/verify', { phone: '0805 111 2222', code: s2.data.dev_code });
  return { t, admin: await adminLogin(t), sellerToken };
}

test('one contact per person, merged across seller, buyer and subscriber; types and stages from real data', async () => {
  const { t, admin } = await world();
  const { contacts, total, stages } = (await t.get(`/api/admin/crm/contacts?${q({ sort: 'name' })}`, admin)).data;
  assert.equal(total, 4, JSON.stringify(contacts.map((c) => [c.name, c.types])));
  const chioma = contacts.find((c) => c.name.startsWith('Chioma'));
  assert.deepEqual(chioma.types.sort(), ['buyer', 'subscriber'], 'the buyer and the subscriber with the same email are one contact');
  assert.equal(chioma.buyer.orders, 1);
  assert.equal(chioma.marketing_ok, true, 'subscribed to the newsletter');
  const bayo = contacts.find((c) => c.seller?.business_name === 'Bayo Kicks');
  assert.equal(bayo.seller.stage, 'first_sale');
  assert.equal(bayo.seller.sales, 1);
  assert.equal(contacts.find((c) => c.seller?.business_name === 'Funmi Bags').seller.stage, 'signed_up');
  assert.equal(stages.dormant, 'Dormant');
  // Filters.
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ type: 'seller' })}`, admin)).data.total, 2);
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ stage: 'signed_up' })}`, admin)).data.total, 1);
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ q: 'musa' })}`, admin)).data.total, 1);
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ q: '0805 111' })}`, admin)).data.total, 1, 'search by phone');
});

test('a seller with no sale for 30 days becomes dormant; the dashboard and pipeline count them', async () => {
  const { t } = await world();
  t.advanceHours(31 * 24);
  const admin = await adminLogin(t); // a fresh login a month later
  const board = (await t.get('/api/admin/crm/pipeline', admin)).data.columns;
  assert.equal(board.find((c) => c.stage === 'dormant').sellers.length, 1);
  assert.equal(board.find((c) => c.stage === 'signed_up').sellers.length, 1);
  const dash = (await t.get('/api/admin/crm', admin)).data;
  assert.equal(dash.contacts, 4);
  assert.deepEqual(dash.by_type, { seller: 2, buyer: 1, subscriber: 2, early_access: 0 });
  assert.equal(dash.stages.dormant, 1);
});

test('notes, tags and follow-ups appear on the contact’s timeline; follow-ups show as team tasks', async () => {
  const { t, admin } = await world();
  const { contacts } = (await t.get(`/api/admin/crm/contacts?${q({ stage: 'signed_up' })}`, admin)).data;
  const key = contacts[0].key;
  assert.equal((await t.post('/api/admin/crm/contact/note', { key, body: 'Called her: she needs help taking photos.' }, admin)).status, 200);
  const tagged = (await t.post('/api/admin/crm/contact/tags', { key, tags: 'Needs help, Lagos, Lagos' }, admin)).data;
  assert.deepEqual(tagged.contact.tags, ['Lagos', 'Needs help'], 'trimmed, no repeats, listed A to Z');
  const fu = (await t.post('/api/admin/crm/contact/follow-up', { key, title: 'Check she verified her NIN', due_date: '2026-12-02' }, admin)).data;
  assert.equal(fu.follow_ups.length, 1);
  assert.equal(fu.follow_ups[0].status, 'todo');
  const detail = (await t.get(`/api/admin/crm/contact?${q({ key })}`, admin)).data;
  const kinds = detail.timeline.map((x) => x.kind);
  assert.ok(kinds.includes('note') && kinds.includes('follow_up') && kinds.includes('message'), kinds.join(','));
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ tag: 'Needs help' })}`, admin)).data.total, 1);
  assert.equal((await t.get(`/api/admin/crm/contacts?${q({ follow_up: 'open' })}`, admin)).data.total, 1);
  const done = (await t.post('/api/admin/crm/contact/follow-up/done', { key, task_id: fu.follow_ups[0].id }, admin)).data;
  assert.equal(done.follow_ups[0].status, 'done');
  assert.equal((await t.post('/api/admin/crm/contact/follow-up/done', { key, task_id: fu.follow_ups[0].id }, admin)).status, 409);
});

test('email one contact: branded HTML, logged on the timeline', async () => {
  const { t, admin } = await world();
  const { contacts } = (await t.get(`/api/admin/crm/contacts?${q({ stage: 'signed_up' })}`, admin)).data;
  const r = await t.post('/api/admin/crm/contact/email', { key: contacts[0].key, subject: 'Need a hand, {first_name}?', body: 'Hi {first_name},\n\nFinish setting up here: https://site.test/seller/settings.html' }, admin);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const row = await t.one("SELECT * FROM outbox WHERE event = 'crm_email'");
  assert.equal(row.to_email, 'funmi@example.com');
  assert.match(row.email_html, /Hi Funmi,/);
  assert.match(row.email_html, />Go to my dashboard</);
  assert.match(row.email_html, /#0B1B3D/);
  assert.ok(r.data.timeline.some((x) => x.kind === 'email' && /Need a hand/.test(x.text)));
});

test('group email: only people who agreed to offers, each with their own opt-out; opting out stops every role', async () => {
  const { t, admin } = await world();
  const prev = (await t.post('/api/admin/crm/group-email/preview', { filter: {} }, admin)).data;
  // Bayo (seller, opted in), Chioma (subscriber), Musa (subscriber); Funmi didn't opt in.
  assert.equal(prev.matching, 4);
  assert.equal(prev.will_receive, 3);
  assert.equal(prev.skipped_no_consent, 1);
  assert.equal((await t.post('/api/admin/crm/group-email', { filter: {}, subject: 'News', body: 'Hello {first_name}' }, admin)).status, 400, 'must confirm');
  const sent = (await t.post('/api/admin/crm/group-email', { filter: {}, subject: 'December tips', body: 'Hello {first_name}, here are three tips.', confirm: true }, admin)).data;
  assert.equal(sent.queued, 3);
  const rows = await t.db("SELECT * FROM outbox WHERE event = 'crm_group_email' ORDER BY id");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((m) => /\/u\//.test(m.email_html) && /Stop these emails/.test(m.email_html)), 'each has an opt-out link');
  assert.ok(!rows.some((m) => m.to_email === 'funmi@example.com'));
  // Chioma opts out from her link: she's out as a subscriber and as a buyer.
  const chioma = rows.find((m) => m.to_email === BUYER.buyer_email);
  const token = chioma.email_html.match(/\/u\/([^"<\s]+)/)[1];
  assert.equal((await t.post(`/u/${token}`, {})).status, 200);
  const after = (await t.post('/api/admin/crm/group-email/preview', { filter: {} }, admin)).data;
  assert.equal(after.will_receive, 2);
});

test('the CRM needs an admin login', async () => {
  const { t } = await world();
  const anon = await t.get('/api/admin/crm');
  assert.equal(anon.status, 401);
});
