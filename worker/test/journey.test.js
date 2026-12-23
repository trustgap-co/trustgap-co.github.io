// The whole journey in one run, in the order it happens for real: early access, a seller inviting a
// seller, a protected deal from link to payout, a dispute decided by the admin, a team member's task,
// and the CRM follow-up (note, follow-up, email, email sequence, SMS to the list).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, adminLogin, SELLER, DEAL, BUYER, PHOTO } from './helpers.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('Accepted'); });
afterEach(() => (globalThis.fetch = realFetch));

const BOB = { ...SELLER, business_name: 'Bola Phones', phone: '08070000001', email: 'bola@example.com' };
const step = (name, ok, detail = '') => assert.ok(ok, `${name}${detail ? `: ${detail}` : ''}`);

async function deliverAndAccept(t, sellerToken, order, track, trackToken) {
  const booked = await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Black box, receipt inside', photos: [PHOTO, PHOTO] }, sellerToken);
  step('seller books pickup with dispatch photos', booked.status === 200, JSON.stringify(booked.data));
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  step('rider confirms delivery with the buyer’s PIN', (await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin })).status === 200);
  step('buyer accepts the item', (await t.post(`/api/track/${trackToken}/accept`, {})).status === 200);
}

test('journey: early access → invite → deal → payout → dispute → team task → CRM follow-up', async () => {
  const t = boot({ DISPATCH_PHOTOS: '2', LEADS_WEBHOOK_URL: 'https://hook.make.test/leads', RESEND_API_KEY: '' });
  let admin = await adminLogin(t);

  // 1. Bob joins the early-access list from an ad landing page; Emeka joins with only an email.
  const ea = await t.post('/api/leads', { form: 'early_access', submission_id: 'j1', role: 'seller', consent: 'yes', name: 'Bola', phone: BOB.phone });
  step('early-access sign-up gives an invite code', Boolean(ea.data.invite?.code));
  await t.post('/api/leads', { form: 'early_access', submission_id: 'j2', role: 'buyer', consent: 'yes', name: 'Emeka', email: 'emeka@example.com' });

  // 2. Ada is a seller; Bob signs up with her invite link and gets 2 half-fee deals.
  const ada = await onboardSeller(t);
  const code = (await t.get('/api/seller/dashboard', ada)).data.referral.code;
  const s = await t.post('/api/auth/signup', { ...BOB, ref: code });
  const bob = (await t.post('/api/auth/verify', { phone: BOB.phone, code: s.data.dev_code })).data.token;
  await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000001' }, bob);
  await t.post('/api/seller/identity', { id_type: 'nin', id_number: '11111111111', dob: '1990-01-15' }, bob);
  await t.db("UPDATE sellers SET payout_account_number = '0123456789', id_last4 = '9999' WHERE phone = ?", '+2348070000001'); // a different person from Ada
  step('invited seller gets 2 half-fee deals', (await t.get('/api/seller/me', bob)).data.seller.free_deals === 2);
  step('early-access member is marked as using TrustGap', Boolean((await t.one("SELECT verified_at FROM early_access WHERE phone = '+2348070000001'")).verified_at));

  // 3. Bob's first protected deal: the half-fee deal is used, the buyer pays, it's delivered and paid out.
  const deal = await createDeal(t, bob, { ...DEAL, item_price: '45,000' });
  step('link uses the half-fee deal', (await t.one('SELECT fee_waived FROM deals WHERE token = ?', deal.token)).fee_waived > 0);
  const paid = await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  step('buyer pays: order is paid', order.status === 'paid');
  await deliverAndAccept(t, bob, order, paid.track, paid.trackToken);
  step('order completes', (await t.one('SELECT status FROM orders WHERE id = ?', order.id)).status === 'completed');
  const waiting = await t.one("SELECT status, not_before FROM ledger WHERE order_id = ? AND kind = 'seller_payout'", order.id);
  step('seller payout waits for the payment to settle', waiting.status === 'pending' && Boolean(waiting.not_before), JSON.stringify(waiting));
  t.advanceHours((new Date(waiting.not_before) - (Date.now() + t.clock.offsetMs)) / 3_600_000 + 0.1);
  await t.scheduled();
  const payout = await t.one("SELECT status FROM ledger WHERE order_id = ? AND kind = 'seller_payout'", order.id);
  step('seller payout is sent once settled', payout.status !== 'pending' && payout.status !== 'failed', JSON.stringify(payout));
  admin = await adminLogin(t); // the clock moved on: a fresh admin session
  step('inviter Ada earns a half-fee deal', (await t.get('/api/seller/dashboard', ada)).data.referral.free_deals === 1);
  const track = (await t.get(`/api/track/${paid.trackToken}`)).data.order;
  step('tracking page offers the seller invite with the right count', track.seller_invite && track.seller_invite_deals === 2, JSON.stringify([track.seller_invite, track.seller_invite_deals]));

  // 4. Ada's deal goes wrong: the buyer refuses at the door; the admin decides with the decision log.
  const deal2 = await createDeal(t, ada);
  const paid2 = await buyerPays(t, deal2.token, { ...BUYER, buyer_phone: '08031112222' });
  step('second buyer pays', !paid2.error, JSON.stringify(paid2.error?.data));
  const order2 = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  step('second order is paid', order2.status === 'paid', order2.status);
  const booked2 = await t.post(`/api/seller/orders/${order2.id}/book`, { packing_note: 'Sneakers, size 42', photos: [PHOTO, PHOTO] }, ada);
  step('second seller books pickup', booked2.status === 200, JSON.stringify(booked2.data));
  const rt2 = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order2.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt2}/status`, { status: 'out_for_delivery' });
  await t.post(`/api/rider/${rt2}/status`, { status: 'refused', note: 'Wrong size' });
  const dispute = await t.one('SELECT * FROM disputes WHERE order_id = ?', order2.id);
  step('refusal opens a dispute', dispute?.status === 'open');
  const view = (await t.get(`/api/admin/orders/${order2.id}`, admin)).data;
  step('admin sees the dispatch photos', JSON.stringify(view).includes('dispatch'), Object.keys(view).join(','));

  // 5. A team member is given a task about that order, logs in, works it.
  const member = await t.post('/api/admin/team', { name: 'Ada Customer', email: 'cr@trustgap.ng', phone: '08051112222', role: 'customer_relations', password: 'temporary-pass-1' }, admin);
  step('admin adds a team member', member.status === 200, JSON.stringify(member.data));
  const task = await t.post('/api/admin/tasks', { title: 'Call the buyer about the refusal', assigned_to: member.data.staff.id, order_ref: order2.ref, priority: 'high' }, admin);
  step('task assigned (member gets an SMS)', task.status === 200 && Boolean(await t.one("SELECT id FROM outbox WHERE event = 'task_assigned'")));
  const login = await t.post('/api/team/login', { email: 'cr@trustgap.ng', password: 'temporary-pass-1' });
  const crTok = login.data.token;
  await t.post('/api/team/password', { current_password: 'temporary-pass-1', new_password: 'my-own-password-22' }, crTok);
  const mine = (await t.get('/api/team/tasks', crTok)).data.tasks;
  step('member sees their task', mine.length === 1);
  step('member adds a note', (await t.post(`/api/team/tasks/${mine[0].id}/notes`, { body: 'Buyer says size 40 arrived, listing said 42.' }, crTok)).status === 200);
  step('member can read that order', (await t.get(`/api/team/orders/${order2.id}`, crTok)).status === 200);

  const decided = await t.post(`/api/admin/disputes/${dispute.id}/resolve`, {
    buyer_refund: String((await t.one('SELECT item_price FROM deals WHERE id = ?', order2.deal_id)).item_price / 100), seller_payout: '0', seller_charge: '0', fault: 'seller',
    note: 'Seller sent size 40; the listing says 42.', finding: 'differs_from_listing', automatable: 'yes',
  }, admin);
  step('admin resolves the dispute with a finding', decided.status === 200, JSON.stringify(decided.data));
  step('decision log exports', (await t.get('/api/admin/disputes/decisions.csv', admin)).status === 200);

  // 6. CRM: Bob is one contact (seller + early access); note, follow-up for the team member, email.
  const contacts = (await t.get('/api/admin/crm/contacts?q=Bola', admin)).data.contacts;
  const bobKey = contacts.find((c) => c.phone === '+2348070000001')?.key;
  step('Bob is one CRM contact, seller and early access', contacts.filter((c) => c.phone === '+2348070000001').length === 1
    && contacts.find((c) => c.key === bobKey).types.includes('seller') && contacts.find((c) => c.key === bobKey).types.includes('early_access'));
  step('CRM note', (await t.post('/api/admin/crm/contact/note', { key: bobKey, body: 'First sale done, very happy.' }, admin)).status === 200);
  step('CRM follow-up for the team member', (await t.post('/api/admin/crm/contact/follow-up', { key: bobKey, title: 'Ask Bola for a referral', due_date: '2027-01-05', assigned_to: member.data.staff.id }, admin)).status === 200);
  step('CRM email', (await t.post('/api/admin/crm/contact/email', { key: bobKey, subject: 'Thanks, {first_name}', body: 'Thanks for your first protected sale on TrustGap.' }, admin)).status === 200);
  step('follow-up shows on the dashboard', (await t.get('/api/admin/crm', admin)).data.follow_ups.open === 1);

  // 7. Email sequence: Emeka (email only, not using TrustGap) gets it; Bob already sells, so doesn't.
  const now = new Date(Date.now() + t.clock.offsetMs);
  t.clock.offsetMs += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 9, 30)) - now;
  const admin2 = await adminLogin(t);
  await t.post('/api/admin/crm/sequence/steps', { active: true, audience: 'all', wait_days: 0, subject: 'Welcome, {first_name}', body: 'Your code {early_access_code} and your invite link {invite_link}.' }, admin2);
  await t.scheduled();
  const seq = await t.db("SELECT to_email FROM outbox WHERE event = 'ea_sequence'");
  step('sequence email goes to Emeka only', seq.length === 1 && seq[0].to_email === 'emeka@example.com', JSON.stringify(seq));

  // 8. SMS to the early-access sellers: Bob is left out (already selling).
  const p = (await t.post('/api/admin/announcements/preview', { kind: 'marketing', audiences: ['ea_sellers'], channels: ['sms'], title: 'Early access', body: 'Invite friends.', sms: 'Hi {first_name}, trustgap.co/sell.html' }, admin2)).data.preview;
  step('SMS to early-access sellers skips people already selling', p.sms_to === 0, JSON.stringify(p.by_audience));
});
