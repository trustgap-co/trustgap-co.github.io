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

export const phoneOf = (v) => {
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

// An invite code, following a merge to the entry that was kept (an old invite link keeps working).
export async function memberByCode(ctx, code) {
  let row = await first(ctx.env, 'SELECT * FROM early_access WHERE code = ?', String(code || '').trim().toUpperCase().slice(0, 20));
  for (let i = 0; row?.merged_into && i < 5; i++) row = await first(ctx.env, 'SELECT * FROM early_access WHERE id = ?', row.merged_into);
  return row || null;
}

const findByContact = async (ctx, phone, email) =>
  (phone && (await first(ctx.env, 'SELECT * FROM early_access WHERE phone = ?', phone)))
  || (email && (await first(ctx.env, 'SELECT * FROM early_access WHERE email = ?', email))) || null;

// Called for every early-access sign-up. Returns the member's invite (the same one if they join again),
// with `isNew` (first time on the list) and `added` (a phone or email they hadn't given before).
// `known_phone` / `known_email` are what this same phone or computer sent in an earlier form, so
// someone who gave a WhatsApp number once and only an email the next time stays one person.
export async function joinEarlyAccess(ctx, fields) {
  const phone = phoneOf(fields.phone);
  const email = emailOf(fields.email);
  if (!phone && !email) return null;
  const knownPhone = phoneOf(fields.known_phone);
  const knownEmail = emailOf(fields.known_email);
  let row = (await findByContact(ctx, phone, email)) || (await findByContact(ctx, knownPhone, knownEmail));
  let added = false;
  if (row) {
    // Fill in what this member hadn't given before, unless another member already has it.
    if (!row.email && email && !(await first(ctx.env, 'SELECT id FROM early_access WHERE email = ?', email))) {
      await run(ctx.env, 'UPDATE early_access SET email = ? WHERE id = ? AND email IS NULL', email, row.id);
      row = { ...row, email };
      added = true;
      await sendWelcome(ctx, row); // joined before with only a phone: the welcome goes now
    }
    if (!row.phone && phone && !(await first(ctx.env, 'SELECT id FROM early_access WHERE phone = ?', phone))) {
      await run(ctx.env, 'UPDATE early_access SET phone = ? WHERE id = ? AND phone IS NULL', phone, row.id);
      row = { ...row, phone };
      added = true;
      if (await isRealUser(ctx, phone)) await verifyMember(ctx, phone);
    }
    return { id: row.id, code: row.code, link: eaLink(ctx, row.code), isNew: false, added, sheetSent: Boolean(row.sheet_sent_at) };
  }
  const inviter = fields.ref ? await memberByCode(ctx, fields.ref) : null;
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
  const isNew = row.code === code;
  // The founder's welcome, once, to everyone who gives an email.
  if (row.email && isNew) await sendWelcome(ctx, row);
  // A seller who already has an account (or a buyer who already paid) counts as a real user now.
  if (phone && isNew && (await isRealUser(ctx, phone))) await verifyMember(ctx, phone);
  return { id: row.id, code: row.code, link: eaLink(ctx, row.code), isNew, added: false, sheetSent: Boolean(row.sheet_sent_at) };
}

// Verified on TrustGap: a seller account with a confirmed phone, or a paid order as a buyer.
const isRealUser = async (ctx, phone) =>
  Boolean(await first(ctx.env, 'SELECT id FROM sellers WHERE phone = ? AND phone_verified_at IS NOT NULL', phone))
  || Boolean(await first(ctx.env, "SELECT id FROM orders WHERE buyer_phone = ? AND paid_at IS NOT NULL", phone));

const verifiedInvites = async (ctx, id) =>
  (await first(ctx.env, 'SELECT COUNT(*) n FROM early_access WHERE referred_by = ? AND verified_at IS NOT NULL AND merged_into IS NULL', id)).n;

// The invite card's numbers. Public (anyone with the code sees the counts and the inviter's first name).
export async function inviteInfo(ctx, code) {
  const row = await memberByCode(ctx, code);
  if (!row) return { valid: false };
  const joined = (await first(ctx.env, 'SELECT COUNT(*) n FROM early_access WHERE referred_by = ? AND merged_into IS NULL', row.id)).n;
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
   FROM early_access a JOIN early_access b ON b.referred_by = a.id AND b.merged_into IS NULL WHERE a.merged_into IS NULL GROUP BY a.id ORDER BY joined DESC, verified DESC LIMIT ?`, limit);

// ---------------------------------------------------------------- merging two entries for one person
// `keep` takes the phone, email and history of `drop`; `drop` stays, emptied, pointing at `keep`, so
// its invite code still works. Refused when they have two different phone numbers or emails (then
// they may really be two people).
export async function mergeMembers(ctx, keepId, dropId) {
  const keep = await first(ctx.env, 'SELECT * FROM early_access WHERE id = ?', Number(keepId));
  const drop = await first(ctx.env, 'SELECT * FROM early_access WHERE id = ?', Number(dropId));
  if (!keep || !drop || keep.merged_into || drop.merged_into) throw new UserError('One of these entries no longer exists. Refresh the page.', 404);
  if (keep.id === drop.id) throw new UserError('Choose two different entries.');
  if (keep.phone && drop.phone && keep.phone !== drop.phone) throw new UserError('These two have different phone numbers, so they may be two people. Not merged.');
  if (keep.email && drop.email && keep.email !== drop.email) throw new UserError('These two have different email addresses, so they may be two people. Not merged.');
  const earliest = (a, b) => (a && b ? (a < b ? a : b) : a || b || null);
  const role = keep.role && drop.role && keep.role !== drop.role ? 'both' : keep.role || drop.role;
  const merged = {
    name: keep.name || drop.name, role, phone: keep.phone || drop.phone, email: keep.email || drop.email,
    referred_by: keep.referred_by ?? (drop.referred_by !== keep.id ? drop.referred_by : null),
    verified_at: earliest(keep.verified_at, drop.verified_at),
    access_granted_at: keep.access_granted_at || drop.access_granted_at, access_granted_by: keep.access_granted_by || drop.access_granted_by,
    unsubscribed_at: earliest(keep.unsubscribed_at, drop.unsubscribed_at), // an opt-out on either one stands
    sequence_stopped_at: keep.sequence_stopped_at || drop.sequence_stopped_at, sequence_stopped_by: keep.sequence_stopped_by || drop.sequence_stopped_by,
    sheet_sent_at: earliest(keep.sheet_sent_at, drop.sheet_sent_at),
    seller_rewards: Math.max(keep.seller_rewards || 0, drop.seller_rewards || 0),
    created_at: earliest(keep.created_at, drop.created_at),
  };
  const now = iso(ctx.now());
  const db = ctx.env.DB;
  const res = await db.batch([
    // Empty the second entry first: phone numbers are unique.
    db.prepare('UPDATE early_access SET phone = NULL, email = NULL, merged_into = ?, merged_at = ? WHERE id = ? AND merged_into IS NULL').bind(keep.id, now, drop.id),
    db.prepare(`UPDATE early_access SET ${Object.keys(merged).map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND merged_into IS NULL`).bind(...Object.values(merged), keep.id),
    db.prepare('UPDATE early_access SET referred_by = ? WHERE referred_by = ? AND id != ?').bind(keep.id, drop.id, keep.id),
    db.prepare('UPDATE OR IGNORE ea_sequence_sends SET member_id = ? WHERE member_id = ?').bind(keep.id, drop.id),
  ]);
  if (!res[0].meta.changes) throw new UserError('These entries were just changed. Refresh the page.', 409);
  // A member who is already a real user (seller account or paid order) counts as one now.
  if (merged.phone && !merged.verified_at && (await isRealUser(ctx, merged.phone))) await verifyMember(ctx, merged.phone);
  return { keep: { ...keep, ...merged }, drop, before: keep };
}

// ---------------------------------------------------------------- import from the Google Sheet
// The admin uploads the Survey or Early access tab (as CSV; the page reads it and sends the rows).
// Only rows where the person asked to be contacted are added: early_access = yes (Survey tab) or
// consent = yes (Early access tab). Nobody gets a welcome email or a Sheet row from an import: they
// came from the Sheet. Someone already on the list is left as is (a missing phone or email is filled in).
// Their invite code from the Sheet is kept when it's free, so codes already sent out keep working.
const ROLES = ['seller', 'buyer', 'both', 'curious'];
const yes = (v) => /^\s*(yes|y|true|1)\b/i.test(String(v ?? ''));
function lagosDate(v, now) {
  const m = String(v || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/) || String(v || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso(now);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], (+m[4] || 0) - 1, +m[5] || 0)); // Lagos is UTC+1
  return Number.isNaN(d.getTime()) || d > now ? iso(now) : iso(d);
}

export const IMPORT_CHUNK = 25; // rows per request: a few database calls each, inside Cloudflare's free-plan limit
export async function importMembers(ctx, rows, { dryRun = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) throw new UserError('No rows to import.');
  if (rows.length > IMPORT_CHUNK) throw new UserError(`Send up to ${IMPORT_CHUNK} rows at a time.`);
  const now = ctx.now();
  const out = { rows: rows.length, added: 0, updated: 0, already: 0, no_permission: 0, no_contact: 0, added_with_phone: 0 };
  // The whole list in one read; everything below works on it in memory.
  const list = await all(ctx.env, 'SELECT id, code, role, phone, email, merged_into FROM early_access');
  const byPhone = new Map(list.filter((m) => m.phone).map((m) => [m.phone, m]));
  const byEmail = new Map(list.filter((m) => m.email).map((m) => [m.email, m]));
  const byId = new Map(list.map((m) => [m.id, m]));
  const codes = new Set(list.map((m) => m.code));
  const stmts = [];
  const pick = (code, name) => {
    if (/^[A-Z]{1,5}\d{3,5}$/.test(code) && !codes.has(code)) return code;
    const base = String(name || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'TG';
    for (let i = 0; i < 20; i++) {
      const c = `${base}${randomDigits(i < 10 ? 3 : 5)}`;
      if (!codes.has(c)) return c;
    }
    throw new Error('Could not create an invite code.');
  };
  for (const r of rows) {
    if (!r || typeof r !== 'object') { out.no_contact++; continue; }
    if (!yes(r.early_access) && !yes(r.consent)) { out.no_permission++; continue; }
    const phone = phoneOf(r.phone);
    const email = emailOf(r.email);
    if (!phone && !email) { out.no_contact++; continue; }
    const role = String(r.role || '').trim().toLowerCase();
    let m = (phone && byPhone.get(phone)) || (email && byEmail.get(email)) || null;
    for (let i = 0; m?.merged_into && i < 5; i++) m = byId.get(m.merged_into) || null;
    if (m) {
      let changed = false;
      if (!m.email && email && !byEmail.has(email)) {
        stmts.push(ctx.env.DB.prepare('UPDATE early_access SET email = ? WHERE id = ? AND email IS NULL').bind(email, m.id));
        m.email = email; byEmail.set(email, m); changed = true;
      }
      if (!m.phone && phone && !byPhone.has(phone)) {
        stmts.push(ctx.env.DB.prepare('UPDATE early_access SET phone = ? WHERE id = ? AND phone IS NULL').bind(phone, m.id));
        m.phone = phone; byPhone.set(phone, m); changed = true;
      }
      if (!m.role && ROLES.includes(role)) {
        stmts.push(ctx.env.DB.prepare('UPDATE early_access SET role = ? WHERE id = ? AND role IS NULL').bind(role, m.id));
        m.role = role;
      }
      out[changed ? 'updated' : 'already']++;
      continue;
    }
    const code = pick(String(r.invite_code || '').trim().toUpperCase(), r.name);
    const row = { code, name: String(r.name || '').trim().slice(0, 60) || null, role: ROLES.includes(role) ? role : null, phone,
      email: email && !byEmail.has(email) ? email : null, created_at: lagosDate(r.submitted_at_lagos, now), sheet_sent_at: iso(now) };
    stmts.push(ctx.env.DB.prepare(`INSERT OR IGNORE INTO early_access (code, name, role, phone, email, created_at, sheet_sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.code, row.name, row.role, row.phone, row.email, row.created_at, row.sheet_sent_at));
    const added = { ...row, id: -stmts.length, merged_into: null };
    codes.add(code);
    if (phone) byPhone.set(phone, added);
    if (row.email) byEmail.set(row.email, added);
    out.added++;
    if (phone) out.added_with_phone++;
  }
  if (!dryRun && stmts.length) await ctx.env.DB.batch(stmts);
  return out;
}
