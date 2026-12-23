import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerCheckout, buyerPays, BUYER, SELLER } from './helpers.js';

// Cases a scenario review found the rules silent on.

test('a seller can’t pay for their own link', async () => {
  const t = boot();
  const deal = await createDeal(t, await onboardSeller(t));
  const r = await buyerCheckout(t, deal.token, { ...BUYER, buyer_phone: SELLER.phone });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /your own payment link/);
});

test('a delivery never confirmed goes to the team as "not received" after 7 days; the money stays held', async () => {
  const t = boot();
  const sellerToken = await onboardSeller(t);
  const deal = await createDeal(t, sellerToken);
  const { track } = await buyerPays(t, deal.token);
  const order = await t.one('SELECT * FROM orders');
  assert.equal((await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box' }, sellerToken)).status, 200);
  assert.equal((await t.one('SELECT status FROM orders')).status, 'shipping');
  t.advanceHours(24 * 6);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'shipping', 'not yet');
  t.advanceHours(24 * 2);
  await t.scheduled();
  assert.equal((await t.one('SELECT status FROM orders')).status, 'disputed');
  const d = await t.one('SELECT * FROM disputes');
  assert.deepEqual([d.category, d.opened_by], ['not_delivered', 'system']);
  assert.equal((await t.one("SELECT COUNT(*) n FROM ledger WHERE kind IN ('seller_payout', 'buyer_refund')")).n, 0, 'nothing released or refunded');
  assert.ok(track);
});

test('test data can be cleared in test mode only, by the admin, with the confirmation text', async () => {
  const { adminLogin } = await import('./helpers.js');
  const t = boot();
  const sellerToken = await onboardSeller(t);
  await buyerPays(t, (await createDeal(t, sellerToken)).token);
  await t.env.DB.prepare('PRAGMA foreign_keys = ON').run();
  const admin = await adminLogin(t);
  const info = (await t.get('/api/admin/test-data', admin)).data;
  assert.deepEqual([info.can_clear, info.orders, info.deals, info.sellers], [true, 1, 1, 1]);
  assert.match((await t.post('/api/admin/test-data/clear', { confirm: 'yes' }, admin)).data.error, /Type CLEAR TEST DATA/);
  const r = await t.post('/api/admin/test-data/clear', { confirm: 'CLEAR TEST DATA' }, admin);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const table of ['orders', 'deals', 'ledger', 'order_events', 'transfer_accounts', 'mock_transactions']) {
    assert.equal((await t.one(`SELECT COUNT(*) n FROM ${table}`)).n, 0, table);
  }
  assert.equal((await t.one('SELECT COUNT(*) n FROM sellers')).n, 1, 'seller accounts kept');
  await t.post('/api/admin/test-data/clear', { confirm: 'CLEAR TEST DATA', sellers: true }, admin);
  assert.equal((await t.one('SELECT COUNT(*) n FROM sellers')).n, 0);

  const live = boot({ TEST_MODE: 'false' });
  const liveAdmin = await adminLogin(live);
  assert.equal((await live.post('/api/admin/test-data/clear', { confirm: 'CLEAR TEST DATA' }, liveAdmin)).status, 403);
});

test('clearing test data keeps subscribers and the early-access list, and clears buyer requests', async () => {
  const { adminLogin } = await import('./helpers.js');
  const t = boot();
  const sellerToken = await onboardSeller(t);
  await buyerPays(t, (await createDeal(t, sellerToken)).token);
  const now = new Date().toISOString();
  await t.db("INSERT INTO newsletter_subscribers (name, phone, email, role, consent_at, created_at) VALUES ('Ada Obi', '+2348011111111', 'ada@example.com', 'buyer', ?, ?)", now, now);
  await t.db("INSERT INTO early_access (code, name, phone, seller_rewards, created_at) VALUES ('EA1', 'Bayo', '+2348031234567', 2, ?)", now);
  await t.db("INSERT INTO deal_requests (token, buyer_key_hash, buyer_key_enc, item_title, agreed_price, buyer_name, buyer_phone, buyer_email, delivery_address, delivery_state, refund_bank_code, refund_bank_name, refund_account_enc, refund_account_last4, refund_account_name, terms_accepted_at, expires_at, created_at) VALUES ('r1', 'h', 'e', 'Bag', 500000, 'Chioma Okafor', '+2348091234567', 'c@example.com', '5 Admiralty Way', 'Lagos', '058', 'GTBank', 'x', '0002', 'Chioma Okafor', ?, ?, ?)", now, now, now);
  const admin = await adminLogin(t);

  assert.equal((await t.post('/api/admin/test-data/clear', { confirm: 'CLEAR TEST DATA' }, admin)).status, 200);
  assert.equal((await t.one('SELECT COUNT(*) n FROM deal_requests')).n, 0, 'test buyer requests cleared');
  assert.equal((await t.one('SELECT COUNT(*) n FROM newsletter_subscribers')).n, 1, 'subscribers kept');
  assert.equal((await t.one('SELECT seller_rewards FROM early_access')).seller_rewards, 2, 'early access untouched while sellers are kept');

  assert.equal((await t.post('/api/admin/test-data/clear', { confirm: 'CLEAR TEST DATA', sellers: true }, admin)).status, 200);
  assert.equal((await t.one('SELECT COUNT(*) n FROM newsletter_subscribers')).n, 1);
  const ea = await t.one('SELECT COUNT(*) n, MAX(seller_rewards) r FROM early_access');
  assert.equal(ea.n, 1, 'early-access members kept');
  assert.equal(ea.r, 0, 'their half-fee rewards will be given again when they sign up');
});
