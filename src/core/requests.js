// Buyer-started deals (BUYER_REQUESTS = on): a normal deal link in reverse.
//
// 1. The buyer starts a request: what they're buying, the agreed price, their delivery address and
//    refund account, and their identity check (EscrowPay, the same one-time check as checkout).
// 2. They send the request link to the seller. The seller logs in (or signs up), verifies like any
//    seller, and fills in the item: photos, description, condition, pickup. That makes a normal deal.
// 3. TrustGap texts the buyer their pay link. Only they can pay it: the link carries a private key,
//    and the order uses the details, refund account and identity they verified in step 1.
//
// A request started from a seller's trust profile ("Buy from …", request.html?to=<handle>) is addressed
// to that seller: TrustGap texts them the link and puts it under their bell, and no other seller can
// fill it in. The buyer can still send the link themselves.
import { first, run, insert } from '../lib/db.js';
import { randomToken, sha256Hex, encrypt, decrypt } from '../lib/crypto.js';
import { nairaToKobo, formatNaira } from '../lib/money.js';
import { normaliseState } from '../lib/states.js';
import { acceptedTerms } from '../lib/terms.js';
import { checkRefundAccount, verifiedBuyer } from './buyers.js';
import { UserError, iso, addHours, str, requireLength, normalisePhone, validEmail, getSeller, identityOk } from './common.js';
import { cleanHandle } from './profiles.js';
import { firstName } from './announcements.js';

export const REQUEST_HOURS = 72; // a request the seller hasn't filled in expires after 3 days
const OPEN_PER_PHONE = 5;

const off = () => new UserError('Buyer requests aren’t open yet. Ask the seller to send you a TrustGap payment link.', 404);
const siteLinks = (ctx, token, key) => ({
  seller_link: `${ctx.config.siteUrl}/seller/request.html?r=${token}`,
  status_link: `${ctx.config.siteUrl}/request.html?k=${key}`,
});
export const buyerPayLink = (ctx, deal, key) => `${ctx.config.siteUrl}/pay.html?d=${deal.token}&b=${encodeURIComponent(key)}`;

// open, filled, cancelled or expired (an open request past its time).
// The seller a request from a trust profile goes to: one with a live profile (verified, not paused).
async function addressedSeller(ctx, handle) {
  const h = cleanHandle(handle);
  const seller = h && ctx.config.trustProfiles ? await first(ctx.env, 'SELECT * FROM sellers WHERE profile_handle = ?', h) : null;
  if (!seller || !identityOk(ctx.config, seller) || seller.suspended_at) {
    throw new UserError('This seller can’t take requests through TrustGap right now. Ask them to send you a TrustGap payment link.', 404);
  }
  return seller;
}

const statusOf = (ctx, r) => (r.status === 'open' && new Date(r.expires_at) <= ctx.now() ? 'expired' : r.status);

export async function createRequest(ctx, input) {
  if (!ctx.config.buyerRequests) throw off();
  const itemTitle = requireLength(input.item_title, 'What you’re buying', 3, 120);
  const agreedPrice = nairaToKobo(input.agreed_price);
  if (agreedPrice == null || agreedPrice < 500 * 100) throw new UserError('The agreed price must be at least ₦500.');
  if (agreedPrice > ctx.config.maxDealKobo) {
    throw new UserError(`Deals above ${formatNaira(ctx.config.maxDealKobo)} are set up with TrustGap support. Contact support with the item and the price.`);
  }
  const note = str(input.note).slice(0, 500) || null;
  const forSeller = input.seller_handle ? await addressedSeller(ctx, input.seller_handle) : null;
  const sellerHint = forSeller ? forSeller.business_name : str(input.seller_hint).slice(0, 100) || null;
  const buyerName = requireLength(input.buyer_name, 'Full name', 3, 100);
  if (buyerName.split(/\s+/).length < 2) throw new UserError('Enter your full name (first and last name).');
  const buyerPhone = normalisePhone(input.buyer_phone);
  if (forSeller && forSeller.phone === buyerPhone) throw new UserError('This is your own profile. You can’t send a buyer request to yourself.');
  const buyerEmail = validEmail(input.buyer_email);
  const deliveryAddress = requireLength(input.delivery_address, 'Delivery address', 10, 300);
  const deliveryState = normaliseState(input.delivery_state);
  if (!deliveryState) throw new UserError('Enter your state (one of the 36 states or FCT).');
  const deliveryLandmark = str(input.delivery_landmark).slice(0, 200) || null;
  if (!acceptedTerms(input)) throw new UserError('Tick the box to accept the TrustGap Terms of Service.');
  const open = await first(ctx.env, "SELECT COUNT(*) n FROM deal_requests WHERE buyer_phone = ? AND status = 'open' AND expires_at > ?", buyerPhone, iso(ctx.now()));
  if (open.n >= OPEN_PER_PHONE) throw new UserError(`You already have ${OPEN_PER_PHONE} open requests. Wait for a seller to fill one in, or cancel one first.`, 429);

  const refund = await checkRefundAccount(ctx, { buyerName, bankCode: input.refund_bank_code, accountNumber: input.refund_account_number });
  // Last, as it costs a fee: the buyer's identity check, done now instead of at checkout.
  const partyId = await verifiedBuyer(ctx, { name: buyerName, phone: buyerPhone, email: buyerEmail, input });

  const token = randomToken(12);
  const key = randomToken(18);
  const now = ctx.now();
  await insert(ctx.env, 'deal_requests', {
    token,
    buyer_key_hash: await sha256Hex(key),
    buyer_key_enc: await encrypt(key, ctx.config.appSecret),
    item_title: itemTitle,
    agreed_price: agreedPrice,
    note,
    seller_hint: sellerHint,
    for_seller_id: forSeller?.id ?? null,
    buyer_name: buyerName,
    buyer_phone: buyerPhone,
    buyer_email: buyerEmail,
    buyer_party_id: partyId,
    delivery_address: deliveryAddress,
    delivery_landmark: deliveryLandmark,
    delivery_state: deliveryState,
    refund_bank_code: refund.bankCode,
    refund_bank_name: refund.bank.name,
    refund_account_enc: await encrypt(refund.accountNumber, ctx.config.appSecret),
    refund_account_last4: refund.accountNumber.slice(-4),
    refund_account_name: refund.accountName,
    terms_accepted_at: iso(now),
    marketing_opt_in_at: input.marketing_opt_in === true || input.marketing_opt_in === 'yes' ? iso(now) : null,
    status: 'open',
    expires_at: iso(addHours(now, REQUEST_HOURS)),
    created_at: iso(now),
  });
  const links = siteLinks(ctx, token, key);
  await ctx.notify.send({
    event: 'request_started', phone: buyerPhone, email: buyerEmail, emailSubject: 'Your TrustGap request',
    sms: forSeller
      ? `TrustGap: your request for ${itemTitle} has gone to ${forSeller.business_name}. We'll text you when they fill it in. Follow it here: ${links.status_link}`
      : `TrustGap: your request for ${itemTitle} is ready. Send this link to the seller: ${links.seller_link} . Follow it here: ${links.status_link}`,
  });
  if (forSeller) await tellSeller(ctx, forSeller, { itemTitle, agreedPrice, buyerName, link: links.seller_link });
  return { ...links, key, sent_to: forSeller ? forSeller.business_name : null };
}

// A request from the seller's trust profile: a text or email, and a note under their bell.
async function tellSeller(ctx, seller, { itemTitle, agreedPrice, buyerName, link }) {
  const text = `${firstName(buyerName) || 'A buyer'} wants to buy ${itemTitle} for ${formatNaira(agreedPrice)} and has verified their identity. Fill in the item's photos and details within 3 days`;
  await ctx.notify.send({
    event: 'request_for_seller', phone: seller.phone, email: seller.email, emailSubject: 'A buyer request from your trust profile',
    sms: `TrustGap: ${text}: ${link}`,
  });
  await insert(ctx.env, 'notifications', {
    seller_id: seller.id,
    kind: 'service',
    title: 'New buyer request from your trust profile',
    body: `${text}.`,
    link_url: link,
    created_at: iso(ctx.now()),
  });
}

const byKey = async (ctx, key) => {
  const r = key && (await first(ctx.env, 'SELECT * FROM deal_requests WHERE buyer_key_hash = ?', await sha256Hex(str(key))));
  if (!r) throw new UserError('Request not found. Open the link TrustGap sent you.', 404);
  return r;
};
const byToken = async (ctx, token) => {
  const r = await first(ctx.env, 'SELECT * FROM deal_requests WHERE token = ?', str(token));
  if (!r) throw new UserError('Request not found. Check the link with the buyer.', 404);
  return r;
};

// The buyer's page: where their request stands, and their pay link once the seller has filled it in.
export async function buyerRequestView(ctx, key) {
  if (!ctx.config.buyerRequests) throw off();
  const r = await byKey(ctx, key);
  const deal = r.deal_id ? await first(ctx.env, 'SELECT token, status FROM deals WHERE id = ?', r.deal_id) : null;
  const seller = r.seller_id ? await getSeller(ctx, r.seller_id) : null;
  return {
    status: statusOf(ctx, r),
    item_title: r.item_title,
    agreed_price: r.agreed_price,
    note: r.note,
    seller_hint: r.seller_hint,
    buyer_name: r.buyer_name,
    delivery: { address: r.delivery_address, landmark: r.delivery_landmark, state: r.delivery_state },
    refund: { bank: r.refund_bank_name, last4: r.refund_account_last4 },
    expires_at: r.expires_at,
    created_at: r.created_at,
    seller_link: siteLinks(ctx, r.token, key).seller_link,
    seller: seller ? { business_name: seller.business_name } : null,
    sent_to: r.for_seller_id ? r.seller_hint : null,
    pay_link: deal && deal.status === 'open' ? buyerPayLink(ctx, deal, key) : null,
    deal_status: deal?.status || null,
  };
}

export async function cancelRequest(ctx, key) {
  const r = await byKey(ctx, key);
  const res = await run(ctx.env, "UPDATE deal_requests SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'open'", iso(ctx.now()), r.id);
  if (res.meta.changes !== 1) throw new UserError('Only a request the seller hasn’t filled in yet can be cancelled.');
  return { ok: true };
}

// What a seller sees before logging in: enough to know what it is, never the buyer's address or contacts.
export async function publicRequestView(ctx, token) {
  if (!ctx.config.buyerRequests) throw off();
  const r = await byToken(ctx, token);
  return {
    status: statusOf(ctx, r),
    item_title: r.item_title,
    agreed_price: r.agreed_price,
    note: r.note,
    buyer_first_name: firstName(r.buyer_name),
    buyer_verified: Boolean(r.buyer_party_id),
    delivery_state: r.delivery_state,
    expires_at: r.expires_at,
    sent_to: r.for_seller_id ? r.seller_hint : null,
  };
}

// The request a seller is filling in: checked, with the buyer's delivery details for the deal.
export async function requestToFill(ctx, seller, token) {
  if (!ctx.config.buyerRequests) throw off();
  const r = await byToken(ctx, token);
  const status = statusOf(ctx, r);
  if (status === 'filled') throw new UserError(r.seller_id === seller.id ? 'You already filled in this request. Find the link on your dashboard.' : 'Another seller already filled in this request.', 409);
  if (status !== 'open') throw new UserError(status === 'expired' ? 'This request has expired. Ask the buyer to start a new one.' : 'The buyer cancelled this request.', 410);
  if (r.for_seller_id && r.for_seller_id !== seller.id) {
    throw new UserError(`This request was sent to ${r.seller_hint || 'another seller'} from their trust profile, so only they can fill it in.`, 403);
  }
  if (seller.phone === r.buyer_phone || (r.buyer_party_id && r.buyer_party_id === seller.escrow_party_id)) {
    throw new UserError('This is your own request. A seller can’t fill in their own buyer request.');
  }
  return r;
}

export const requestFormView = (r) => ({
  token: r.token,
  item_title: r.item_title,
  agreed_price: r.agreed_price,
  note: r.note,
  buyer_first_name: firstName(r.buyer_name),
  buyer_verified: Boolean(r.buyer_party_id),
  delivery_address: r.delivery_address,
  delivery_landmark: r.delivery_landmark,
  delivery_state: r.delivery_state,
  expires_at: r.expires_at,
});

// After the deal is made (or revised): tell the buyer it's ready, with their own pay link.
export async function notifyBuyerDealReady(ctx, requestId, deal, { revised = false } = {}) {
  const r = await first(ctx.env, 'SELECT * FROM deal_requests WHERE id = ?', requestId);
  if (!r) return;
  const seller = await getSeller(ctx, deal.seller_id);
  const link = buyerPayLink(ctx, deal, await decrypt(r.buyer_key_enc, ctx.config.appSecret));
  const priceNote = deal.item_price !== r.agreed_price ? ` Note: the item price is ${formatNaira(deal.item_price)}, not the ${formatNaira(r.agreed_price)} you entered.` : '';
  await ctx.notify.send({
    event: revised ? 'request_deal_revised' : 'request_deal_ready', phone: r.buyer_phone, email: r.buyer_email,
    emailSubject: revised ? 'Your TrustGap deal was updated' : 'Your TrustGap deal is ready to pay',
    sms: `TrustGap: ${seller.business_name} ${revised ? 'updated' : 'filled in'} your request for ${r.item_title}.${priceNote} Check everything, then pay here: ${link}`,
  });
}

// For the pay page: what the buyer asked for, to compare with what the seller filled in.
export async function requestSummary(ctx, requestId) {
  const r = await first(ctx.env, 'SELECT * FROM deal_requests WHERE id = ?', requestId);
  // Never the refund account: the seller can open this deal link too.
  return r ? { agreed_price: r.agreed_price, item_title: r.item_title, buyer_first_name: firstName(r.buyer_name) } : null;
}

// Checkout of a deal made from a request: only the buyer who started it, with their pay link's key.
export async function requestForPayment(ctx, deal, key) {
  const r = await first(ctx.env, 'SELECT * FROM deal_requests WHERE id = ?', deal.request_id);
  if (!r) throw new UserError('This link isn’t available right now. Contact TrustGap support.', 410);
  if (!key || (await sha256Hex(str(key))) !== r.buyer_key_hash) {
    throw new UserError('This deal was requested by a buyer, so only they can pay it, from the link TrustGap texted them.', 403);
  }
  return r;
}
