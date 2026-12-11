import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, completePayment, SELLER, DEAL, BUYER } from './helpers.js';

// Buyer-started deals: a normal deal link in reverse (core/requests.js).
const ON = { BUYER_REQUESTS: 'on', BUYER_VERIFICATION: 'true' };
const REQUEST = {
  item_title: 'Blue running sneakers, size 42',
  agreed_price: '45,000',
  note: 'Original, with the box',
  seller_hint: 'Bayo Kicks on Instagram',
  delivery_address: '5 Admiralty Way, Lekki Phase 1, Lagos',
  delivery_landmark: 'Opposite the filling station',
  delivery_state: 'Lagos',
  buyer_name: 'Chioma Okafor',
  buyer_phone: '08091234567',
  buyer_email: 'chioma@example.com',
  refund_bank_code: '058',
  refund_account_number: '0000000002',
  buyer_id_type: 'nin',
  buyer_id_number: '22222222222',
  buyer_dob: '1994-06-02',
  buyer_id_consent: true,
  terms_accepted: true,
};
const tokenOf = (link) => new URL(link).searchParams.get('r');
const keyOf = (link) => new URL(link).searchParams.get('k');

async function started(t, input = REQUEST) {
  const r = await t.post('/api/requests', input);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { token: tokenOf(r.data.seller_link), key: keyOf(r.data.status_link), ...r.data };
}

test('buyer requests are off unless BUYER_REQUESTS is on', async () => {
  const t = boot({ BUYER_VERIFICATION: 'true' });
  assert.equal((await t.post('/api/requests', REQUEST)).status, 404);
  assert.equal((await t.get('/api/config')).data.buyer_requests, false);
});

test('the buyer is verified when they start the request, and nothing is kept if the check fails', async () => {
  const t = boot(ON);
  const bad = await t.post('/api/requests', { ...REQUEST, buyer_dob: '1990-01-01' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /date of birth/);
  assert.equal((await t.db('SELECT * FROM deal_requests')).length, 0);
  const wrongAccount = await t.post('/api/requests', { ...REQUEST, refund_account_number: '0000000001' });
  assert.match(wrongAccount.data.error, /refund account belongs to/);

  const r = await started(t);
  const row = await t.one('SELECT * FROM deal_requests');
  assert.ok(row.buyer_party_id, 'verified with the payment partner');
  assert.equal(row.agreed_price, 4_500_000);
  assert.notEqual(row.buyer_key_hash, r.key, 'only a hash of the key is used to look it up');
  assert.equal((await t.one('SELECT COUNT(*) n FROM escrow_buyers')).n, 1);
  const sms = await t.one("SELECT sms FROM outbox WHERE event = 'request_started'");
  assert.ok(sms.sms.includes(r.seller_link) && sms.sms.includes(r.status_link));
});

test('the whole flow: the seller fills it in and only the buyer pays it, as they verified', async () => {
  const t = boot(ON);
  const r = await started(t);

  // What anyone with the seller link sees: no address, phone, email or refund account.
  const pub = (await t.get(`/api/requests/${r.token}`)).data;
  assert.equal(pub.buyer_first_name, 'Chioma');
  assert.equal(pub.buyer_verified, true);
  const text = JSON.stringify(pub);
  for (const secret of ['Admiralty', '0809', 'chioma@', '0000000002']) assert.ok(!text.includes(secret), secret);

  const seller = await onboardSeller(t);
  const form = (await t.get(`/api/seller/requests/${r.token}`, seller)).data.request;
  assert.equal(form.delivery_address, REQUEST.delivery_address);

  // The seller's form can't change the buyer's address.
  const deal = await createDeal(t, seller, { ...DEAL, request: r.token, delivery_address: '1 Somewhere Else Street, Abuja', delivery_state: 'FCT' });
  assert.equal(deal.from_request, true);
  const row = await t.one('SELECT * FROM deals');
  assert.equal(row.delivery_address, REQUEST.delivery_address);
  assert.equal(row.delivery_state, 'Lagos');
  assert.equal((await t.one('SELECT status, deal_id FROM deal_requests')).status, 'filled');

  const ready = await t.one("SELECT sms FROM outbox WHERE event = 'request_deal_ready'");
  assert.match(ready.sms, /Bayo Kicks filled in your request/);
  const payLink = (await t.get(`/api/requests/mine/${r.key}`)).data.pay_link;
  assert.ok(ready.sms.includes(payLink));
  assert.equal(new URL(payLink).searchParams.get('b'), r.key);

  const pubDeal = (await t.get(`/api/deals/${deal.token}`)).data.deal;
  assert.equal(pubDeal.request.agreed_price, 4_500_000);

  const accept = await t.post(`/api/deals/${deal.token}/accept`, { penalty_acknowledged: true, terms_accepted: true });
  const total = (await t.get(`/api/deals/${deal.token}`)).data.deal.price.total;
  // Someone with the plain deal link (the seller, say) can't pay it.
  const noKey = await t.post(`/api/deals/${deal.token}/pay`, { ...BUYER, buyer_phone: '08097777777', checkout_id: accept.data.checkout_id, expected_total: total });
  assert.equal(noKey.status, 403);
  // The buyer pays with nothing to fill in again: no details, no refund account, no second ID check.
  const pay = await t.post(`/api/deals/${deal.token}/pay`, { buyer_key: r.key, checkout_id: accept.data.checkout_id, expected_total: total });
  assert.equal(pay.status, 200, JSON.stringify(pay.data));
  const order = await t.one('SELECT * FROM orders');
  assert.equal(order.buyer_name, 'Chioma Okafor');
  assert.equal(order.buyer_phone, '+2348091234567');
  assert.equal(order.refund_account_last4, '0002');
  assert.equal(order.buyer_party_id, (await t.one('SELECT buyer_party_id FROM deal_requests')).buyer_party_id);
  assert.equal((await t.db("SELECT * FROM rate_limits WHERE key LIKE 'buyer-id:%'"))[0].count, 1, 'one identity check in all');

  const track = await completePayment(t, pay.data.payment_url);
  assert.equal((await t.get(`/api/track/${track}`)).data.order.status, 'paid');
});

test('the buyer is told if the seller changed the price, and again if the seller revises the link', async () => {
  const t = boot(ON);
  const r = await started(t);
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller, { ...DEAL, request: r.token, item_price: '48,000' });
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'request_deal_ready'")).sms, /item price is ₦48,000, not the ₦45,000 you entered/);
  const revised = await createDeal(t, seller, { ...DEAL, replaces: deal.id, item_price: '45,000' });
  assert.equal(revised.from_request, true);
  assert.equal((await t.one('SELECT deal_id FROM deal_requests')).deal_id, revised.id);
  assert.ok(await t.one("SELECT sms FROM outbox WHERE event = 'request_deal_revised'"));
});

test('a request is filled once, never by the buyer themselves, and expires or can be cancelled', async () => {
  const t = boot(ON);
  const own = await started(t, { ...REQUEST, buyer_phone: SELLER.phone, buyer_id_number: '11111111111', buyer_name: 'Adebayo Oluwaseun John', buyer_dob: '1990-01-15', refund_account_number: '0000000001' });
  const seller = await onboardSeller(t);
  assert.match((await t.get(`/api/seller/requests/${own.token}`, seller)).data.error, /your own request/);

  const r = await started(t);
  await createDeal(t, seller, { ...DEAL, request: r.token });
  const other = await onboardSeller(t, { ...SELLER, phone: '0803 222 3333', business_name: 'Other Shop' });
  const again = await t.post('/api/seller/deals', { ...DEAL, request: r.token }, other);
  assert.equal(again.status, 409);
  assert.equal((await t.one('SELECT COUNT(*) n FROM deals')).n, 1);

  const c = await started(t, { ...REQUEST, item_title: 'A blue bag' });
  assert.equal((await t.post(`/api/requests/mine/${c.key}/cancel`)).status, 200);
  assert.equal((await t.get(`/api/requests/${c.token}`)).data.status, 'cancelled');
  assert.equal((await t.post('/api/seller/deals', { ...DEAL, request: c.token }, seller)).status, 410);

  const e = await started(t, { ...REQUEST, item_title: 'A red bag' });
  t.advanceHours(73);
  assert.equal((await t.get(`/api/requests/mine/${e.key}`)).data.status, 'expired');
  assert.match((await t.get(`/api/seller/requests/${e.token}`, seller)).data.error, /expired/);
});

test('during the invite-only soft launch, a seller with an open request may sign up', async () => {
  const t = boot({ ...ON, SOFT_LAUNCH: 'on' });
  assert.equal((await t.post('/api/auth/signup', SELLER)).status, 403);
  const r = await started(t);
  const s = await t.post('/api/auth/signup', { ...SELLER, request: r.token });
  assert.equal(s.status, 200, JSON.stringify(s.data));
});

test('“Buy from …” on a trust profile sends the request to that seller only', async () => {
  const t = boot({ ...ON, TRUST_PROFILES: 'on' });
  const seller = await onboardSeller(t);
  assert.equal((await t.post('/api/seller/profile', { handle: 'bayokicks' }, seller)).status, 200);
  assert.equal((await t.get('/api/profiles/bayokicks')).data.request_url, 'https://site.test/request.html?to=bayokicks');

  // An unknown handle, and the seller's own profile, are refused before any identity check.
  assert.equal((await t.post('/api/requests', { ...REQUEST, seller_handle: 'nobody_here' })).status, 404);
  assert.match((await t.post('/api/requests', { ...REQUEST, seller_handle: 'bayokicks', buyer_phone: SELLER.phone })).data.error, /your own profile/);

  const r = await started(t, { ...REQUEST, seller_hint: 'ignored', seller_handle: '@BayoKicks' });
  assert.equal(r.sent_to, 'Bayo Kicks');
  const told = await t.one("SELECT sms FROM outbox WHERE event = 'request_for_seller'");
  assert.ok(told.sms.includes(r.seller_link) && told.sms.includes('Chioma'));
  const bell = (await t.get('/api/seller/notifications', seller)).data;
  assert.match(JSON.stringify(bell), /New buyer request from your trust profile/);
  assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'request_started'")).sms, /has gone to Bayo Kicks/);
  assert.equal((await t.get(`/api/requests/mine/${r.key}`)).data.sent_to, 'Bayo Kicks');
  assert.equal((await t.get(`/api/requests/${r.token}`)).data.sent_to, 'Bayo Kicks');

  // Another seller can't fill it in; the seller it was sent to can.
  const other = await onboardSeller(t, { ...SELLER, phone: '0803 222 3333', business_name: 'Other Shop' });
  const no = await t.post('/api/seller/deals', { ...DEAL, request: r.token }, other);
  assert.equal(no.status, 403);
  assert.match(no.data.error, /sent to Bayo Kicks/);
  await createDeal(t, seller, { ...DEAL, request: r.token });
  assert.equal((await t.get(`/api/requests/mine/${r.key}`)).data.status, 'filled');
});

test('without trust profiles, a request can’t be addressed to a handle', async () => {
  const t = boot(ON);
  assert.equal((await t.get('/api/profiles/bayokicks')).data.found, false);
  assert.equal((await t.post('/api/requests', { ...REQUEST, seller_handle: 'bayokicks' })).status, 404);
});
