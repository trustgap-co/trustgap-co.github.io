// Buyer referrals: buyers invite buyers and sellers, like sellers invite sellers (core/referrals.js).
//  - Every buyer phone gets a personal code (TGB-XXXXXX), made the first time it's needed (after a
//    completed order). It goes in the "Have a code?" box on the pay page, and in seller sign-up links.
//  - A buyer who pays with a friend's code on their very first order gets 50% off their share of the
//    TrustGap fee on it. A seller who signs up with a buyer's code gets the usual welcome half-fee deals.
//  - The inviter earns BUYER_REFERRAL_REWARDS reward(s) when that friend's first order completes with no
//    dispute (item price at least REFERRAL_MIN_ORDER_NAIRA). Each reward is 50% off their own share of
//    the TrustGap fee on one later order, used by typing their own code when they pay; it expires after
//    REFERRAL_CREDIT_DAYS. Never for inviting yourself or deals between the people involved. No limit.
//  - Starts when the EARLYGAP offer ends (or BUYER_REFERRALS_START); BUYER_REFERRALS = "off" stops it.
import { first, all, run, insert } from '../lib/db.js';
import { humanRef } from '../lib/crypto.js';
import { iso, addHours, getSeller, logEvent, UserError } from './common.js';

export const isBuyerCode = (code) => /^TGB-[A-Z0-9]{6}$/.test(String(code || '').trim().toUpperCase());
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'A friend';

export function buyerProgramOn(ctx) {
  const cfg = ctx.config.buyerReferrals;
  return Boolean(cfg?.on) && (!cfg.startsAt || ctx.now() >= cfg.startsAt);
}

// The buyer's code, created the first time it's needed.
export async function buyerCode(ctx, phone, name = null) {
  const have = await first(ctx.env, 'SELECT code FROM buyer_codes WHERE phone = ?', phone);
  if (have) return have.code;
  for (let i = 0; i < 5; i++) {
    const code = humanRef('TGB');
    const res = await run(ctx.env, 'INSERT OR IGNORE INTO buyer_codes (phone, code, name, created_at) VALUES (?, ?, ?, ?)', phone, code, name ? firstName(name) : null, iso(ctx.now()));
    if (res.meta.changes === 1) return code;
    const now = await first(ctx.env, 'SELECT code FROM buyer_codes WHERE phone = ?', phone);
    if (now) return now.code;
  }
  throw new Error('Could not create an invite code.');
}

export const findBuyerCode = (ctx, code) =>
  isBuyerCode(code) ? first(ctx.env, 'SELECT * FROM buyer_codes WHERE code = ?', String(code).trim().toUpperCase()) : null;

const AVAILABLE = `FROM buyer_credits c LEFT JOIN orders o ON o.id = c.used_order_id
  WHERE c.phone = ? AND c.expires_at > ? AND (c.used_order_id IS NULL OR o.status IN ('awaiting_payment', 'cancelled'))`;
export const rewardsLeft = async (ctx, phone) => (await first(ctx.env, `SELECT COUNT(*) n ${AVAILABLE}`, phone, iso(ctx.now()))).n;

async function hasPaidOrder(ctx, phone) {
  return Boolean(await first(ctx.env, "SELECT id FROM orders WHERE buyer_phone = ? AND status NOT IN ('awaiting_payment', 'cancelled') LIMIT 1", phone));
}

// Step 1 of the pay page: the code is real and the programme is running (the phone comes in step 2).
export async function checkBuyerCode(ctx, input) {
  if (!buyerProgramOn(ctx)) throw new UserError('Invite codes aren’t open yet. Check back soon.');
  const row = await findBuyerCode(ctx, input);
  if (!row) throw new UserError('That code isn’t valid. Check it and try again.');
  return row.code;
}

// Step 2, before the order is saved: is this phone allowed the discount with this code?
// Their own code: uses one of their rewards. A friend's code: only on their very first order.
export async function buyerCodeFor(ctx, code, phone) {
  await checkBuyerCode(ctx, code);
  const row = await findBuyerCode(ctx, code);
  if (row.phone === phone) {
    const credit = await first(ctx.env, `SELECT c.id ${AVAILABLE} ORDER BY c.expires_at LIMIT 1`, phone, iso(ctx.now()));
    if (!credit) throw new UserError('That’s your own code, and you have no rewards on it right now. You earn one when someone you invite completes their first deal. Go back to step 1 and remove it to continue.', 409);
    return { mode: 'own', creditId: credit.id, code: row.code };
  }
  if (await hasPaidOrder(ctx, phone)) {
    throw new UserError('A friend’s invite code is for your first TrustGap order only. Go back to step 1 and remove it to continue.', 409);
  }
  return { mode: 'welcome', referrer: row.phone, code: row.code };
}

// After the order is saved (still unpaid): hold the reward, or remember who invited this buyer.
// An unpaid order that's cancelled gives the reward back.
export async function holdBuyerCode(ctx, use, phone, orderId) {
  if (use.mode === 'own') {
    await run(ctx.env, 'UPDATE buyer_credits SET used_order_id = ? WHERE id = ?', orderId, use.creditId);
    return;
  }
  await run(ctx.env, "DELETE FROM buyer_referrals WHERE referred_phone = ? AND status = 'pending'", phone);
  await run(ctx.env, "INSERT OR IGNORE INTO buyer_referrals (referrer_phone, kind, referred_phone, status, created_at) VALUES (?, 'buyer', ?, 'pending', ?)",
    use.referrer, phone, iso(ctx.now()));
}

// Seller sign-up with a buyer's code: the new seller gets the welcome half-fee deals.
export async function recordSellerFromBuyer(ctx, sellerId, code, grant) {
  if (!buyerProgramOn(ctx)) return null;
  const row = await findBuyerCode(ctx, code);
  const seller = row && (await getSeller(ctx, sellerId));
  if (!seller || row.phone === seller.phone) return null;
  const res = await run(ctx.env, "INSERT OR IGNORE INTO buyer_referrals (referrer_phone, kind, referred_seller_id, status, created_at) VALUES (?, 'seller', ?, 'pending', ?)",
    row.phone, sellerId, iso(ctx.now()));
  if (res.meta.changes !== 1) return null;
  await grant(ctx, sellerId, ctx.config.referrals.welcomeDeals, 'welcome');
  return row;
}

// For the seller sign-up page: whose invite it is.
export async function buyerInviter(ctx, code) {
  if (!buyerProgramOn(ctx)) return null;
  const row = await findBuyerCode(ctx, code);
  return row ? { name: row.name || 'A TrustGap buyer' } : null;
}

// When an order completes: reward the buyer who invited this buyer, or this seller, once.
export async function rewardBuyerReferral(ctx, order) {
  if (!buyerProgramOn(ctx)) return [];
  const refs = await all(ctx.env, `SELECT * FROM buyer_referrals WHERE status = 'pending'
    AND ((kind = 'buyer' AND referred_phone = ?) OR (kind = 'seller' AND referred_seller_id = ?))`, order.buyer_phone, order.seller_id);
  if (!refs.length) return [];
  const deal = await first(ctx.env, 'SELECT item_price FROM deals WHERE id = ?', order.deal_id);
  if (deal.item_price < ctx.config.referrals.minOrderKobo) return []; // wait for a bigger order
  if (await first(ctx.env, 'SELECT id FROM disputes WHERE order_id = ?', order.id)) return [];
  const seller = await getSeller(ctx, order.seller_id);
  const done = [];
  for (const ref of refs) {
    const block = (note) => run(ctx.env, "UPDATE buyer_referrals SET status = 'blocked', note = ?, order_id = ? WHERE id = ? AND status = 'pending'", note, order.id, ref.id);
    // The inviter on either side of the deal, or inviting themselves.
    if ([order.buyer_phone, seller.phone].includes(ref.referrer_phone)) { await block('The inviter was the buyer or the seller on this order.'); continue; }
    const won = await run(ctx.env, "UPDATE buyer_referrals SET status = 'rewarded', rewarded_at = ?, order_id = ? WHERE id = ? AND status = 'pending'", iso(ctx.now()), order.id, ref.id);
    if (won.meta.changes !== 1) continue;
    const count = Math.max(1, ctx.config.buyerReferrals.rewardDeals);
    const expires = iso(addHours(ctx.now(), ctx.config.referrals.creditDays * 24));
    for (let i = 0; i < count; i++) {
      await insert(ctx.env, 'buyer_credits', { phone: ref.referrer_phone, referral_id: ref.id, expires_at: expires, created_at: iso(ctx.now()) });
    }
    await logEvent(ctx, order.id, 'system', 'buyer_referral_rewarded', { kind: ref.kind });
    const code = await buyerCode(ctx, ref.referrer_phone);
    const who = ref.kind === 'seller' ? seller.business_name : firstName(order.buyer_name);
    await ctx.notify.send({ event: 'buyer_referral_rewarded', phone: ref.referrer_phone,
      sms: `TrustGap: ${who}, who joined with your invite, just completed their first protected deal. You've earned ${count === 1 ? '50% off the TrustGap fee on your next order' : `50% off the TrustGap fee on ${count} orders`}. When you pay a TrustGap link, type your code ${code} in "Have a code?". Use it within ${ctx.config.referrals.creditDays} days.` });
    done.push(ref.id);
  }
  return done;
}

// The buyer's invite card on the tracking page.
export async function buyerInviteView(ctx, phone, name) {
  const code = await buyerCode(ctx, phone, name);
  const counts = await first(ctx.env, "SELECT COUNT(*) invited, SUM(status = 'rewarded') rewarded FROM buyer_referrals WHERE referrer_phone = ?", phone);
  const soon = await first(ctx.env, `SELECT MIN(c.expires_at) at ${AVAILABLE}`, phone, iso(ctx.now()));
  return {
    code,
    buyer_link: `${ctx.config.siteUrl}/?invite=${encodeURIComponent(code)}`,
    seller_link: `${ctx.config.siteUrl}/seller/signup.html?ref=${encodeURIComponent(code)}`,
    invited: counts.invited || 0,
    rewarded: counts.rewarded || 0,
    rewards: await rewardsLeft(ctx, phone),
    next_expiry: soon?.at || null,
    welcome_deals: ctx.config.referrals.welcomeDeals,
    credit_days: ctx.config.referrals.creditDays,
  };
}

// For the admin: buyers who brought in the most people.
export const topBuyerInviters = (ctx, limit = 10) => all(ctx.env, `SELECT r.referrer_phone phone, MAX(b.name) name, b.code,
    COUNT(r.id) invited, SUM(r.status = 'rewarded') active, SUM(r.status = 'blocked') blocked
  FROM buyer_referrals r LEFT JOIN buyer_codes b ON b.phone = r.referrer_phone
  GROUP BY r.referrer_phone ORDER BY active DESC, invited DESC LIMIT ?`, limit);
