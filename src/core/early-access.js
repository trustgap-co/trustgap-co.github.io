// Early-access invites. Everyone who joins the early-access list (early-access page or survey) gets an
// invite link. Friends who join with it are counted straight away; rewards come at launch, and only for
// friends who become real users (verify their phone on TrustGap: a seller account, or a paid order):
//  - as a seller: 1 half-fee deal per such friend (EA_INVITE_SELLER_CAP, default 5), added to their
//    seller account once they have one;
//  - as a buyer: 1 more use of the early-access code per such friend (EA_INVITE_BUYER_CAP, default 3).
// Nobody can invite themselves: each phone number and email joins once.
import { first, all, run, insert } from '../lib/db.js';
import { randomDigits } from '../lib/crypto.js';
import { iso } from './common.js';
import { grant } from './referrals.js';
import { UserError } from '../lib/http.js';
import { earlyAccessWelcomeEmail } from '../emails/founder.js';
import { optOutUrl } from './announcements.js';

const phoneOf = (v) => {
  const m = String(v || '').replace(/[^\d+]/g, '').match(/^(?:\+?234|0)([789][01]\d{8})$/);
  return m ? `+234${m[1]}` : null;
};
const emailOf = (v) => {
  const e = String(v || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200 ? e : null;
};
const firstName = (name) => String(name || '').trim().split(/\s+/)[0].slice(0, 30) || 'A friend';
export const eaLink = (ctx, code) => `${ctx.config.siteUrl}/early-access.html?ref=${encodeURIComponent(code)}`;

async function newCode(ctx, name) {
  const base = String(name || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'TG';
  for (let i = 0; i < 8; i++) {
    const code = `${base}${randomDigits(i < 4 ? 3 : 5)}`;
    if (!(await first(ctx.env, 'SELECT id FROM early_access WHERE code = ?', code))) return code;
  }
  throw new Error('Could not create an invite code.');
}

const findByContact = async (ctx, phone, email) =>
  (phone && (await first(ctx.env, 'SELECT * FROM early_access WHERE phone = ?', phone)))
  || (email && (await first(ctx.env, 'SELECT * FROM early_access WHERE email = ?', email))) || null;

// Called for every early-access sign-up. Returns the member's invite (the same one if they join again).
export async function joinEarlyAccess(ctx, fields) {
  const phone = phoneOf(fields.phone);
  const email = emailOf(fields.email);
  if (!phone && !email) return null;
  let row = await findByContact(ctx, phone, email);
  if (row && !row.email && email && !(await first(ctx.env, 'SELECT id FROM early_access WHERE email = ?', email))) {
    // Joined before with only a phone; now they give an email too: keep it and send the welcome.
    await run(ctx.env, 'UPDATE early_access SET email = ? WHERE id = ? AND email IS NULL', email, row.id);
    row = { ...row, email };
    await sendWelcome(ctx, row);
  }
  if (!row) {
    const inviter = fields.ref ? await first(ctx.env, 'SELECT * FROM early_access WHERE code = ?', String(fields.ref).trim().toUpperCase().slice(0, 20)) : null;
    const code = await newCode(ctx, fields.name);
    try {
      await insert(ctx.env, 'early_access', {
        code, name: String(fields.name || '').trim().slice(0, 60) || null, role: String(fields.role || '').slice(0, 20) || null,
        phone, email, referred_by: inviter?.id ?? null, created_at: iso(ctx.now()),
      });
    } catch (err) {
      if (!/UNIQUE/i.test(String(err.message))) throw err; // the same person in two tabs at once
    }
    row = await findByContact(ctx, phone, email);
    // The founder's welcome, once, to everyone who gives an email.
    if (row.email && row.code === code) await sendWelcome(ctx, row);
    // A seller who already has an account (or a buyer who already paid) counts as a real user now.
    if (phone && (await isRealUser(ctx, phone))) await verifyMember(ctx, phone);
  }
  return { code: row.code, link: eaLink(ctx, row.code) };
}

// Verified on TrustGap: a seller account with a confirmed phone, or a paid order as a buyer.
const isRealUser = async (ctx, phone) =>
  Boolean(await first(ctx.env, 'SELECT id FROM sellers WHERE phone = ? AND phone_verified_at IS NOT NULL', phone))
  || Boolean(await first(ctx.env, "SELECT id FROM orders WHERE buyer_phone = ? AND paid_at IS NOT NULL", phone));

const verifiedInvites = async (ctx, id) =>
  (await first(ctx.env, 'SELECT COUNT(*) n FROM early_access WHERE referred_by = ? AND verified_at IS NOT NULL', id)).n;

// The invite card's numbers. Public (anyone with the code sees the counts and the inviter's first name).
export async function inviteInfo(ctx, code) {
  const row = await first(ctx.env, 'SELECT * FROM early_access WHERE code = ?', String(code || '').trim().toUpperCase().slice(0, 20));
  if (!row) return { valid: false };
  const joined = (await first(ctx.env, 'SELECT COUNT(*) n FROM early_access WHERE referred_by = ?', row.id)).n;
  const verified = await verifiedInvites(ctx, row.id);
  const cfg = ctx.config.earlyAccess;
  return {
    valid: true, code: row.code, inviter: firstName(row.name), link: eaLink(ctx, row.code), joined, verified,
    seller_cap: cfg.sellerCap, buyer_cap: cfg.buyerCap,
    seller_reward: Math.min(cfg.sellerCap, verified), buyer_reward: Math.min(cfg.buyerCap, verified),
  };
}

// Gives a member the half-fee deals their verified invites have earned so far (once they have a seller account).
async function settleSeller(ctx, row) {
  const seller = row.phone && (await first(ctx.env, 'SELECT * FROM sellers WHERE phone = ? AND phone_verified_at IS NOT NULL AND suspended_at IS NULL', row.phone));
  if (!seller) return 0;
  const owed = Math.min(ctx.config.earlyAccess.sellerCap, await verifiedInvites(ctx, row.id)) - row.seller_rewards;
  if (owed <= 0) return 0;
  const claim = await run(ctx.env, 'UPDATE early_access SET seller_rewards = seller_rewards + ? WHERE id = ? AND seller_rewards = ?', owed, row.id, row.seller_rewards);
  if (claim.meta.changes !== 1) return 0;
  await grant(ctx, seller.id, owed, 'early_access');
  await ctx.notify.send({ event: 'early_access_reward', phone: seller.phone,
    sms: `TrustGap: friends you invited to early access have joined. You’ve earned ${owed === 1 ? 'a half-fee deal' : `${owed} half-fee deals`} (50% off the TrustGap fee), used on your next link.` });
  return owed;
}

// A phone number was verified on TrustGap (seller account or a paid order). Marks that early-access
// member as a real user and settles rewards for them and for whoever invited them.
export async function verifyMember(ctx, phone) {
  const row = phone && (await first(ctx.env, 'SELECT * FROM early_access WHERE phone = ?', phone));
  if (!row) return;
  if (!row.verified_at) await run(ctx.env, 'UPDATE early_access SET verified_at = ? WHERE id = ? AND verified_at IS NULL', iso(ctx.now()), row.id);
  await settleSeller(ctx, row);
  if (row.referred_by) {
    const inviter = await first(ctx.env, 'SELECT * FROM early_access WHERE id = ?', row.referred_by);
    if (inviter) await settleSeller(ctx, inviter);
  }
}

// How many times this buyer's phone may use the early-access code: once, plus their verified invites.
export async function buyerCodeUses(ctx, phone) {
  const row = phone && (await first(ctx.env, 'SELECT id FROM early_access WHERE phone = ?', phone));
  return 1 + (row ? Math.min(ctx.config.earlyAccess.buyerCap, await verifiedInvites(ctx, row.id)) : 0);
}

async function sendWelcome(ctx, row) {
  const mail = earlyAccessWelcomeEmail(ctx, {
    firstName: firstName(row.name) === 'A friend' ? '' : firstName(row.name), role: row.role || 'both', code: row.code,
    inviteLink: eaLink(ctx, row.code), sellerCap: ctx.config.earlyAccess.sellerCap, buyerCap: ctx.config.earlyAccess.buyerCap,
    optOutUrl: await optOutUrl(ctx, `e${row.id}`),
  });
  await ctx.notify.send({ event: 'early_access_welcome', email: row.email, sms: mail.text, emailSubject: mail.subject, emailHtml: mail.html });
}

// ---------------------------------------------------------------- invite-only soft launch
// With SOFT_LAUNCH = on, only early-access members the admin has let in can create a seller account
// (existing sellers are not affected). Buyers can always pay a seller's link.
export async function mayCreateSellerAccount(ctx, phone) {
  if (!ctx.config.softLaunch) return true;
  return Boolean(await first(ctx.env, 'SELECT id FROM early_access WHERE phone = ? AND access_granted_at IS NOT NULL', phone));
}

// The admin lets one early-access member in: SMS (and email) with the sign-up link.
export async function grantAccess(ctx, id, who) {
  const row = await first(ctx.env, 'SELECT * FROM early_access WHERE id = ?', Number(id));
  if (!row) throw new UserError('Early-access member not found.', 404);
  if (!row.phone) throw new UserError('This member gave only an email. TrustGap accounts need a phone number: ask them to join again with their WhatsApp number.');
  if (row.access_granted_at) throw new UserError('This member already has access.', 409);
  await run(ctx.env, 'UPDATE early_access SET access_granted_at = ?, access_granted_by = ? WHERE id = ?', iso(ctx.now()), who.actor, row.id);
  const site = ctx.config.siteUrl;
  const seller = row.role !== 'buyer';
  const sms = seller
    ? `TrustGap: you’re one of the first in! TrustGap is open for you before our public launch. Create your seller account with this phone number: ${site}/seller/signup.html?access=1 Your code EARLYGAP takes 50% off the fee on your first link.`
    : `TrustGap: you’re one of the first in! Sellers you buy from can now send you TrustGap payment links before our public launch. Your code EARLYGAP takes 50% off the fee on your first deal. ${site}`;
  await ctx.notify.send({ event: 'early_access_granted', phone: row.phone, email: row.email, sms, emailSubject: 'You’re in: TrustGap is open for you' });
  return { ok: true, granted_at: iso(ctx.now()) };
}

// For the admin: who brings in the most people.
export const topEarlyInviters = (ctx, limit = 10) => all(ctx.env,
  `SELECT a.name, a.role, a.code, a.phone, a.email, COUNT(b.id) joined, SUM(CASE WHEN b.verified_at IS NOT NULL THEN 1 ELSE 0 END) verified
   FROM early_access a JOIN early_access b ON b.referred_by = a.id GROUP BY a.id ORDER BY joined DESC, verified DESC LIMIT ?`, limit);
