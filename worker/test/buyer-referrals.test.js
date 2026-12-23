import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerCheckout, completePayment, SELLER, DEAL, BUYER } from './helpers.js';

const ON = { BUYER_REFERRALS_START: '2020-01-01' };
const AMY = { ...BUYER, buyer_phone: '08091110001' };
const BEN = { ...BUYER, buyer_phone: '08091110002' };
const CAL = { ...BUYER, buyer_phone: '08091110003' };

// Step 1 with a code, then step 2 as this buyer. Returns the response of /pay (or of /accept on error).
async function payWithCode(t, dealToken, buyer, code) {
  const accept = await t.post(`/api/deals/${dealToken}/accept`, { penalty_acknowledged: true, terms_accepted: true, promo_code: code });
  if (accept.status !== 200) return accept;
  return t.post(`/api/deals/${dealToken}/pay`, { ...buyer, checkout_id: accept.data.checkout_id, expected_total: accept.data.total });
}
async function finish(t, sellerToken, payRes) {
  const trackToken = await completePayment(t, payRes.data.payment_url);
  const track = (await t.get(`/api/track/${trackToken}`)).data;
  const order = await t.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
  await t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue box, receipt inside' }, sellerToken);
  const rt = new URL((await t.one('SELECT rider_url FROM orders WHERE id = ?', order.id)).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'picked_up' });
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  await t.post(`/api/rider/${rt}/pin`, { pin: track.order.pin });
  await t.post(`/api/track/${trackToken}/accept`, {});
  return { order, trackToken };
}
const plainOrder = async (t, seller, buyer) => finish(t, seller, await buyerCheckout(t, (await createDeal(t, seller)).token, buyer));

describe('buyer referrals', () => {
  test('off until the EARLYGAP offer ends: no invite card, codes refused', async () => {
    const t = boot();
    const seller = await onboardSeller(t);
    const { trackToken } = await plainOrder(t, seller, AMY);
    assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite, null);
    await t.db("INSERT INTO buyer_codes (phone, code, created_at) VALUES ('+2348091110001', 'TGB-ABCDEF', '2026-01-01')");
    const r = await t.post(`/api/deals/${(await createDeal(t, seller)).token}/accept`, { promo_code: 'TGB-ABCDEF' });
    assert.match(r.data.error, /aren’t open yet/);
  });

  test('a friend’s code on a first order; the inviter earns a reward and uses it with their own code', async () => {
    const t = boot(ON);
    const seller = await onboardSeller(t);
    const { trackToken } = await plainOrder(t, seller, AMY);
    const invite = (await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite;
    assert.match(invite.code, /^TGB-[A-Z0-9]{6}$/);
    assert.equal(invite.rewards, 0);
    assert.match(invite.seller_link, /signup\.html\?ref=TGB-/);

    // Amy's own code does nothing yet: no rewards.
    const early = await payWithCode(t, (await createDeal(t, seller)).token, AMY, invite.code);
    assert.equal(early.status, 409);
    assert.match(early.data.error, /no rewards/);

    // Ben pays his first order with Amy's code: 50% off his TrustGap fee.
    const deal = await createDeal(t, seller);
    const fee = (await t.one('SELECT platform_fee FROM deals WHERE token = ?', deal.token)).platform_fee;
    const benPay = await payWithCode(t, deal.token, BEN, invite.code.toLowerCase());
    assert.equal(benPay.status, 200, JSON.stringify(benPay.data));
    const benOrder = await t.one('SELECT promo_code, promo_discount FROM orders ORDER BY id DESC LIMIT 1');
    assert.deepEqual({ ...benOrder }, { promo_code: invite.code, promo_discount: Math.round(fee / 2) });
    await finish(t, seller, benPay);
    assert.match((await t.one("SELECT sms FROM outbox WHERE event = 'buyer_referral_rewarded'")).sms, new RegExp(`type your code ${invite.code}`));
    assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite.rewards, 1);

    // Ben's code works once: a second order with Amy's code is refused.
    const again = await payWithCode(t, (await createDeal(t, seller)).token, BEN, invite.code);
    assert.match(again.data.error, /first TrustGap order only/);

    // Amy uses her reward with her own code; then it's gone.
    const amyPay = await payWithCode(t, (await createDeal(t, seller)).token, AMY, invite.code);
    assert.equal(amyPay.status, 200, JSON.stringify(amyPay.data));
    await completePayment(t, amyPay.data.payment_url);
    assert.equal((await t.one('SELECT COUNT(*) n FROM buyer_credits WHERE used_order_id IS NOT NULL')).n, 1);
    const twice = await payWithCode(t, (await createDeal(t, seller)).token, AMY, invite.code);
    assert.match(twice.data.error, /no rewards/);
  });

  test('a seller who signs up with a buyer’s code gets the welcome deals; their first sale rewards the buyer', async () => {
    const t = boot(ON);
    const ada = await onboardSeller(t);
    const { trackToken } = await plainOrder(t, ada, AMY);
    const code = (await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite.code;
    assert.deepEqual((await t.get(`/api/referral/${code}`)).data, { valid: true, business_name: 'Chioma', by_buyer: true, welcome_deals: 2 });

    const BOB = { ...SELLER, business_name: 'Bola Phones', phone: '08070000001', email: 'bola@example.com' };
    const s = await t.post('/api/auth/signup', { ...BOB, ref: code });
    const bob = (await t.post('/api/auth/verify', { phone: BOB.phone, code: s.data.dev_code })).data.token;
    await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000001' }, bob);
    await t.post('/api/seller/identity', { id_type: 'nin', id_number: '11111111111', dob: '1990-01-15' }, bob);
    assert.equal((await t.get('/api/seller/me', bob)).data.seller.free_deals, 2);

    await plainOrder(t, bob, CAL);
    assert.equal((await t.one("SELECT status FROM buyer_referrals WHERE kind = 'seller'")).status, 'rewarded');
    assert.equal((await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite.rewards, 1);
  });

  test('no reward when the inviter is the buyer on the invited seller’s deal', async () => {
    const t = boot(ON);
    const ada = await onboardSeller(t);
    const { trackToken } = await plainOrder(t, ada, AMY);
    const code = (await t.get(`/api/track/${trackToken}`)).data.order.buyer_invite.code;
    const BOB = { ...SELLER, business_name: 'Bola Phones', phone: '08070000001', email: 'bola@example.com' };
    const s = await t.post('/api/auth/signup', { ...BOB, ref: code });
    const bob = (await t.post('/api/auth/verify', { phone: BOB.phone, code: s.data.dev_code })).data.token;
    await t.post('/api/seller/payout', { bank_code: '058', account_number: '0000000001' }, bob);
    await t.post('/api/seller/identity', { id_type: 'nin', id_number: '11111111111', dob: '1990-01-15' }, bob);
    await plainOrder(t, bob, AMY);
    assert.equal((await t.one("SELECT status FROM buyer_referrals WHERE kind = 'seller'")).status, 'blocked');
    assert.equal((await t.one('SELECT COUNT(*) n FROM buyer_credits')).n, 0);
  });
});
