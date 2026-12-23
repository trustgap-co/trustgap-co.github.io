// Admin CRM: one view of everyone TrustGap knows. A contact is a person across the tables that already
// exist (sellers, buyers on orders, newsletter subscribers, the early-access list), joined by phone number, or by email when
// there's no phone. Staff add notes, tags and follow-ups, email one person, or email a filtered group
// (marketing rules: only people who agreed to news and offers, each with an opt-out link).
import { all, first, insert, insertStmt, run } from '../lib/db.js';
import { UserError, iso, str, requireLength, normalisePhone } from './common.js';
import { firstName, optOutUrl, sendQueued } from './announcements.js';
import { createTask } from './team.js';
import { grantAccess, mergeMembers } from './early-access.js';
import { memberProgress, setStopped } from './sequence.js';
import { emailLayout, esc, textToHtml } from '../emails/branded.js';
import { formatNaira } from '../lib/money.js';

const DAY = 86_400_000;
export const STAGES = {
  signed_up: 'Signed up',
  verified: 'Verified',
  first_link: 'First link',
  first_sale: 'First sale',
  active: 'Active',
  dormant: 'Dormant',
};
export const STAGE_HELP = {
  signed_up: 'Account made; payout account or identity not done yet',
  verified: 'Ready to sell; no payment link yet',
  first_link: 'Has made links; no paid order yet',
  first_sale: 'One paid order, in the last 30 days',
  active: 'Two or more paid orders, the latest in the last 30 days',
  dormant: 'Has sold before; no paid order in the last 30 days',
};
export const TYPES = { seller: 'Seller', buyer: 'Buyer', subscriber: 'Subscriber', early_access: 'Early access' };
const SOLD = "o.paid_at IS NOT NULL AND o.status NOT IN ('duplicate_refunded')";

// A seller's stage, worked out from what they've actually done.
export function sellerStage(s, now) {
  if (!s.payout_verified_at || !s.identity_verified_at) return 'signed_up';
  if (!s.deals) return 'verified';
  if (!s.sales) return 'first_link';
  const recent = s.last_sale_at && now - new Date(s.last_sale_at) <= 30 * DAY;
  if (!recent) return 'dormant';
  return s.sales >= 2 ? 'active' : 'first_sale';
}

export const contactKey = (phone, email) => (phone ? normalisePhoneSafe(phone) : email ? `mail:${String(email).trim().toLowerCase()}` : null);
function normalisePhoneSafe(p) {
  try { return normalisePhone(p); } catch { return String(p).trim(); }
}

// Everyone, merged. Fine for TrustGap's size (a few thousand people); paging happens after merging.
export async function allContacts(ctx) {
  const now = ctx.now();
  const sellers = await all(ctx.env, `SELECT s.id, s.full_name, s.business_name, s.phone, s.email, s.created_at, s.marketing_opt_in_at, s.suspended_at,
      s.payout_verified_at, s.identity_verified_at, s.seller_type, s.verified_business_name, s.amount_owed,
      (SELECT COUNT(*) FROM deals d WHERE d.seller_id = s.id) AS deals,
      (SELECT COUNT(*) FROM orders o WHERE o.seller_id = s.id AND ${SOLD}) AS sales,
      (SELECT MAX(o.paid_at) FROM orders o WHERE o.seller_id = s.id AND ${SOLD}) AS last_sale_at,
      (SELECT COALESCE(SUM(o.amount), 0) FROM orders o WHERE o.seller_id = s.id AND ${SOLD} AND o.status != 'refunded') AS sales_value,
      (SELECT MAX(d.created_at) FROM deals d WHERE d.seller_id = s.id) AS last_link_at
    FROM sellers s WHERE s.phone_verified_at IS NOT NULL`);
  const buyers = await all(ctx.env, `SELECT o.buyer_phone AS phone, MAX(o.id) AS last_id, MIN(o.created_at) AS first_at, MAX(o.created_at) AS last_at,
      SUM(CASE WHEN ${SOLD} THEN 1 ELSE 0 END) AS orders,
      SUM(CASE WHEN ${SOLD} AND o.status != 'refunded' THEN o.amount ELSE 0 END) AS spend,
      MAX(o.buyer_marketing_opt_in_at) AS opted_in_at
    FROM orders o GROUP BY o.buyer_phone`);
  const latest = buyers.length
    ? new Map((await all(ctx.env, `SELECT id, buyer_name, buyer_email FROM orders WHERE id IN (${buyers.map(() => '?').join(',')})`, ...buyers.map((b) => b.last_id))).map((o) => [o.id, o]))
    : new Map();
  const subs = await all(ctx.env, 'SELECT id, name, phone, email, role, source, created_at, unsubscribed_at FROM newsletter_subscribers');
  const early = await all(ctx.env, `SELECT a.id, a.name, a.role, a.phone, a.email, a.code, a.created_at, a.access_granted_at, a.unsubscribed_at, a.verified_at,
      a.sequence_stopped_at, a.sequence_stopped_by,
      (SELECT COUNT(*) FROM early_access b WHERE b.referred_by = a.id AND b.merged_into IS NULL) AS joined,
      (SELECT COUNT(*) FROM early_access b WHERE b.referred_by = a.id AND b.verified_at IS NOT NULL AND b.merged_into IS NULL) AS verified,
      (SELECT i.name FROM early_access i WHERE i.id = a.referred_by) AS invited_by,
      (SELECT GROUP_CONCAT(m.code, ', ') FROM early_access m WHERE m.merged_into = a.id) AS merged_codes
    FROM early_access a WHERE a.merged_into IS NULL`);
  const tags = await all(ctx.env, 'SELECT contact_key, tag FROM crm_tags ORDER BY tag');
  const activity = await all(ctx.env, 'SELECT contact_key, MAX(created_at) AS at FROM crm_activity GROUP BY contact_key');
  const openFollowUps = await all(ctx.env, "SELECT contact_key, COUNT(*) AS n, MIN(due_at) AS due FROM tasks WHERE contact_key IS NOT NULL AND status != 'done' GROUP BY contact_key");

  const byKey = new Map();
  const byEmail = new Map();
  const get = (key) => {
    if (!byKey.has(key)) byKey.set(key, { key, name: '', phone: null, email: null, types: [], created_at: null, last_activity_at: null, marketing_ok: false, tags: [] });
    return byKey.get(key);
  };
  const touch = (c, at) => { if (at && (!c.last_activity_at || at > c.last_activity_at)) c.last_activity_at = at; };
  const born = (c, at) => { if (at && (!c.created_at || at < c.created_at)) c.created_at = at; };
  const remember = (c) => { if (c.email) byEmail.set(c.email.toLowerCase(), c); };

  for (const s of sellers) {
    const c = get(contactKey(s.phone, s.email));
    Object.assign(c, { name: s.full_name, phone: s.phone, email: s.email || c.email });
    c.types.push('seller');
    const stage = sellerStage(s, now);
    c.seller = { id: s.id, business_name: s.business_name, stage, stage_label: STAGES[stage], deals: s.deals, sales: s.sales, sales_value: s.sales_value,
      last_sale_at: s.last_sale_at, last_link_at: s.last_link_at, suspended: Boolean(s.suspended_at), seller_type: s.seller_type || 'individual',
      verified_business_name: s.verified_business_name, amount_owed: s.amount_owed, marketing: Boolean(s.marketing_opt_in_at) };
    if (s.marketing_opt_in_at && !s.suspended_at) c.marketing_ok = true;
    c.opt_out_who ||= `s${s.id}`;
    born(c, s.created_at);
    touch(c, s.last_sale_at || s.last_link_at || s.created_at);
    remember(c);
  }
  for (const b of buyers) {
    const o = latest.get(b.last_id) || {};
    const c = get(contactKey(b.phone, o.buyer_email));
    if (!c.name) c.name = o.buyer_name || '';
    c.phone ||= b.phone;
    c.email ||= o.buyer_email || null;
    c.types.push('buyer');
    c.buyer = { orders: b.orders, spend: b.spend, last_order_at: b.last_at, marketing: Boolean(b.opted_in_at) };
    if (b.opted_in_at) c.marketing_ok = true;
    if (!c.opt_out_who) c.opt_out_who = `b${b.last_id}`;
    born(c, b.first_at);
    touch(c, b.last_at);
    remember(c);
  }
  for (const n of subs) {
    const c = (n.phone && byKey.get(contactKey(n.phone))) || (n.email && byEmail.get(n.email.toLowerCase())) || get(contactKey(n.phone, n.email));
    if (!c.name) c.name = n.name || '';
    c.phone ||= n.phone || null;
    c.email ||= n.email || null;
    c.types.push('subscriber');
    c.subscriber = { id: n.id, role: n.role, source: n.source, subscribed: !n.unsubscribed_at };
    if (!n.unsubscribed_at) c.marketing_ok = true;
    if (!c.opt_out_who || !n.unsubscribed_at) c.opt_out_who = c.opt_out_who || `l${n.id}`;
    born(c, n.created_at);
    touch(c, n.created_at);
    remember(c);
  }
  for (const m of early) {
    const c = (m.phone && byKey.get(contactKey(m.phone))) || (m.email && byEmail.get(m.email.toLowerCase())) || get(contactKey(m.phone, m.email));
    if (!c.name) c.name = m.name || '';
    c.phone ||= m.phone || null;
    c.email ||= m.email || null;
    c.types.push('early_access');
    c.early_access = { id: m.id, role: m.role, code: m.code, joined_at: m.created_at, friends_joined: m.joined, friends_using: m.verified,
      invited_by: m.invited_by || null, access_granted_at: m.access_granted_at, subscribed: !m.unsubscribed_at, merged_codes: m.merged_codes || null,
      sequence_stopped_at: m.sequence_stopped_at, sequence_stopped_by: m.sequence_stopped_by };
    if (!c.opt_out_who) c.opt_out_who = `e${m.id}`;
    born(c, m.created_at);
    touch(c, m.created_at);
    remember(c);
  }
  // A subscriber merged into a seller/buyer by email keeps the seller/buyer's key; staff notes may use either.
  const aliases = new Map();
  for (const c of byKey.values()) {
    if (c.email) aliases.set(`mail:${c.email.toLowerCase()}`, c.key);
  }
  for (const t of tags) {
    const c = byKey.get(t.contact_key) || byKey.get(aliases.get(t.contact_key));
    if (c && !c.tags.includes(t.tag)) c.tags.push(t.tag);
  }
  for (const a of activity) {
    const c = byKey.get(a.contact_key) || byKey.get(aliases.get(a.contact_key));
    if (c) touch(c, a.at);
  }
  for (const f of openFollowUps) {
    const c = byKey.get(f.contact_key) || byKey.get(aliases.get(f.contact_key));
    if (c) c.follow_ups = { open: f.n, next_due: f.due };
  }
  return [...byKey.values()].filter((c) => c.key);
}

// The list's filters (also used to pick a group for an email).
export function filterContacts(list, q = {}) {
  const text = str(q.q).toLowerCase();
  const digits = text.replace(/\D/g, '');
  return list.filter((c) => {
    if (q.type && !c.types.includes(q.type)) return false;
    if (q.stage && c.seller?.stage !== q.stage) return false;
    if (q.tag && !c.tags.includes(q.tag)) return false;
    if (q.marketing === 'yes' && !c.marketing_ok) return false;
    if (q.follow_up === 'open' && !c.follow_ups) return false;
    if (q.access === 'granted' && !c.early_access?.access_granted_at) return false;
    if (q.access === 'waiting' && (!c.early_access || c.early_access.access_granted_at || c.seller)) return false;
    if (q.joined_days && (!c.created_at || Date.now() - new Date(c.created_at) > Number(q.joined_days) * DAY)) return false;
    if (text) {
      const hay = `${c.name} ${c.email || ''} ${c.seller?.business_name || ''} ${c.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(text) && !(digits.length >= 4 && String(c.phone || '').replace(/\D/g, '').includes(digits.replace(/^0/, '')))) return false;
    }
    return true;
  });
}

const SORTS = {
  recent: (a, b) => String(b.last_activity_at || '').localeCompare(String(a.last_activity_at || '')),
  newest: (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')),
  value: (a, b) => ((b.seller?.sales_value || 0) + (b.buyer?.spend || 0)) - ((a.seller?.sales_value || 0) + (a.buyer?.spend || 0)),
  name: (a, b) => String(a.name).localeCompare(String(b.name)),
};

export async function listContacts(ctx, q = {}) {
  const everyone = await allContacts(ctx);
  const found = filterContacts(everyone, q).sort(SORTS[q.sort] || SORTS.recent);
  const page = Math.max(1, Number(q.page) || 1), size = 50;
  return {
    contacts: found.slice((page - 1) * size, page * size).map(({ opt_out_who, ...c }) => c),
    total: found.length,
    page,
    pages: Math.max(1, Math.ceil(found.length / size)),
    tags: [...new Set(everyone.flatMap((c) => c.tags))].sort(),
    stages: STAGES,
    types: TYPES,
  };
}

async function findContact(ctx, key) {
  const k = str(key);
  const c = (await allContacts(ctx)).find((x) => x.key === k || (x.email && `mail:${x.email.toLowerCase()}` === k));
  if (!c) throw new UserError('Contact not found.', 404);
  return c;
}
const keysOf = (c) => [c.key, ...(c.email ? [`mail:${c.email.toLowerCase()}`] : [])];

// One person: everything TrustGap has with them, newest first.
export async function contactDetail(ctx, key) {
  const c = await findContact(ctx, key);
  const keys = keysOf(c);
  const ph = keys.map(() => '?').join(',');
  const timeline = [];
  if (c.seller) {
    for (const d of await all(ctx.env, 'SELECT id, item_title, item_price, status, created_at FROM deals WHERE seller_id = ? ORDER BY id DESC LIMIT 30', c.seller.id)) {
      timeline.push({ at: d.created_at, kind: 'link', text: `Link: ${d.item_title} (${formatNaira(d.item_price)}), ${d.status}`, href: null });
    }
    for (const o of await all(ctx.env, 'SELECT id, ref, status, amount, created_at, paid_at FROM orders WHERE seller_id = ? AND paid_at IS NOT NULL ORDER BY id DESC LIMIT 30', c.seller.id)) {
      timeline.push({ at: o.paid_at, kind: 'sale', text: `Sold: order ${o.ref}, ${formatNaira(o.amount)}, ${o.status}`, order_id: o.id });
    }
  }
  if (c.phone) {
    for (const o of await all(ctx.env, "SELECT id, ref, status, amount, created_at FROM orders WHERE buyer_phone = ? AND status != 'cancelled' ORDER BY id DESC LIMIT 30", c.phone)) {
      timeline.push({ at: o.created_at, kind: 'purchase', text: `Bought: order ${o.ref}, ${formatNaira(o.amount)}, ${o.status}`, order_id: o.id });
    }
    for (const d of await all(ctx.env, `SELECT d.id, d.category, d.status, d.created_at, o.ref, o.id AS order_id FROM disputes d JOIN orders o ON o.id = d.order_id
        WHERE o.buyer_phone = ? ${c.seller ? 'OR o.seller_id = ?' : ''} ORDER BY d.id DESC LIMIT 20`, c.phone, ...(c.seller ? [c.seller.id] : []))) {
      timeline.push({ at: d.created_at, kind: 'dispute', text: `Dispute on ${d.ref}: ${d.category}, ${d.status}`, order_id: d.order_id });
    }
  }
  const msgWhere = [c.phone ? 'to_phone = ?' : null, c.email ? 'LOWER(to_email) = ?' : null].filter(Boolean).join(' OR ');
  if (msgWhere) {
    for (const m of await all(ctx.env, `SELECT id, event, sms, email_subject, to_phone, to_email, status, created_at FROM outbox WHERE ${msgWhere} ORDER BY id DESC LIMIT 40`,
      ...(c.phone ? [c.phone] : []), ...(c.email ? [c.email.toLowerCase()] : []))) {
      timeline.push({ at: m.created_at, kind: 'message', text: `${m.to_email && !m.to_phone ? 'Email' : m.to_email ? 'SMS + email' : 'SMS'} (${m.event}, ${m.status}): ${m.email_subject || String(m.sms || '').slice(0, 140)}` });
    }
  }
  for (const a of await all(ctx.env, `SELECT * FROM crm_activity WHERE contact_key IN (${ph}) ORDER BY id DESC LIMIT 100`, ...keys)) {
    timeline.push({ at: a.created_at, kind: a.kind, text: a.body, author: a.author, id: a.id });
  }
  timeline.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const followUps = await all(ctx.env, `SELECT t.id, t.title, t.status, t.due_at, t.priority, s.name AS assignee_name FROM tasks t LEFT JOIN staff s ON s.id = t.assigned_to
    WHERE t.contact_key IN (${ph}) ORDER BY t.status = 'done', COALESCE(t.due_at, '9999')`, ...keys);
  const { opt_out_who, ...contact } = c;
  const duplicates = c.early_access ? (await possibleDuplicates(ctx)).filter((d) => d.a.key === c.key || d.b.key === c.key) : [];
  const sequence = c.early_access ? await memberProgress(ctx, c.early_access.id) : null;
  return { contact, possible_duplicates: duplicates, sequence, timeline: timeline.slice(0, 150), follow_ups: followUps.map((f) => ({ ...f, overdue: Boolean(f.due_at && f.status !== 'done' && new Date(f.due_at) < ctx.now()) })) };
}

const log = (ctx, key, kind, body, author, refId = null) =>
  insert(ctx.env, 'crm_activity', { contact_key: key, kind, body, author, ref_id: refId, created_at: iso(ctx.now()) });

export async function addNote(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  await log(ctx, c.key, 'note', requireLength(input.body, 'Note', 2, 2000), who.actor);
  return contactDetail(ctx, c.key);
}

// Tags: short labels staff choose ("VIP", "Lagos", "needs help with photos").
export async function setTags(ctx, key, input) {
  const c = await findContact(ctx, key);
  const list = (Array.isArray(input.tags) ? input.tags : String(input.tags || '').split(','))
    .map((t) => str(t).replace(/\s+/g, ' ').slice(0, 30)).filter((t) => t.length >= 2);
  const tags = [...new Set(list)].slice(0, 12);
  const keys = keysOf(c);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`DELETE FROM crm_tags WHERE contact_key IN (${keys.map(() => '?').join(',')})`).bind(...keys),
    ...tags.map((tag) => insertStmt(ctx.env, 'crm_tags', { contact_key: c.key, tag, created_at: iso(ctx.now()) })),
  ]);
  return contactDetail(ctx, c.key);
}

// A follow-up is a team task linked to the contact: for a team member (they get an SMS, as with any
// task), or for the admin (no one assigned).
export async function addFollowUp(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  const title = requireLength(input.title, 'Follow-up', 3, 160);
  const details = `Contact: ${c.name || c.phone || c.email}${c.seller ? ` (${c.seller.business_name})` : ''}${c.phone ? ` · ${c.phone}` : ''}${c.email ? ` · ${c.email}` : ''}${input.details ? `\n${str(input.details).slice(0, 2000)}` : ''}`;
  let id;
  if (input.assigned_to) {
    id = (await createTask(ctx, { ...input, title, details })).id;
  } else {
    const due = str(input.due_date) ? new Date(`${str(input.due_date)}T18:00:00+01:00`) : null;
    if (due && Number.isNaN(due.getTime())) throw new UserError('Choose a valid due date.');
    const now = iso(ctx.now());
    id = await insert(ctx.env, 'tasks', { title, details, kind: 'general', assigned_to: null, priority: input.priority === 'high' ? 'high' : 'normal', status: 'todo',
      due_at: due ? iso(due) : null, created_at: now, updated_at: now });
  }
  await run(ctx.env, 'UPDATE tasks SET contact_key = ? WHERE id = ?', c.key, id);
  await log(ctx, c.key, 'follow_up', `Follow-up: ${title}${input.due_date ? ` (due ${str(input.due_date)})` : ''}`, who.actor, id);
  return contactDetail(ctx, c.key);
}

export async function completeFollowUp(ctx, key, taskId, who) {
  const c = await findContact(ctx, key);
  const res = await run(ctx.env, "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ? AND contact_key IN (" + keysOf(c).map(() => '?').join(',') + ") AND status != 'done'",
    iso(ctx.now()), iso(ctx.now()), Number(taskId), ...keysOf(c));
  if (res.meta.changes !== 1) throw new UserError('That follow-up is already done.', 409);
  await log(ctx, c.key, 'follow_up', 'Follow-up done', who.actor, Number(taskId));
  return contactDetail(ctx, c.key);
}

// The email staff write, in TrustGap's colours. {first_name} is replaced with the person's first name.
export function writtenEmail(ctx, { subject, body, firstName: fn, optOut, earlyAccess = false }) {
  const text = String(body).replace(/\{first_name\}/g, fn || 'there');
  const html = emailLayout(ctx, {
    preheader: text.slice(0, 110),
    heading: String(subject).replace(/\{first_name\}/g, fn || 'there'),
    body: textToHtml(text, { note: !optOut }),
    footer: optOut ? `You’re getting this because ${earlyAccess ? 'you joined the TrustGap early-access list' : 'you agreed to TrustGap news and offers'}. <a href="${esc(optOut)}" style="color:#4A5878">Stop these emails</a>.` : 'A message from the TrustGap team.',
  });
  return { text: optOut ? `${text}\n\nDon’t want these? Stop them here: ${optOut}` : text, html };
}

// One email to one person (a reply, a nudge, help with setting up): a direct message, so it doesn't
// need their marketing consent, but it shouldn't be an offer to someone who said no to offers.
export async function emailContact(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  if (!c.email) throw new UserError('This contact has no email address.');
  const subject = requireLength(input.subject, 'Subject', 3, 120);
  const body = requireLength(input.body, 'Message', 5, 5000);
  const mail = writtenEmail(ctx, { subject, body, firstName: firstName(c.name) });
  const id = await ctx.notify.send({ event: 'crm_email', email: c.email, sms: mail.text, emailSubject: subject, emailHtml: mail.html });
  await log(ctx, c.key, 'email', `Email sent: “${subject}”`, who.actor, id);
  const row = await first(ctx.env, 'SELECT status, last_error FROM outbox WHERE id = ?', id);
  return { ...(await contactDetail(ctx, c.key)), sent: row };
}

// A group email (news, offers, a nudge to dormant sellers): only people who agreed to news and offers
// and have an email, each with their own opt-out link. Sent in batches by the timer, like announcements.
// Early-access members agreed to hear about early access and the launch: an email to the early-access
// group may go to them (with an opt-out link) even without consent to general news and offers.
const mayEmail = (c, filter = {}) => c.marketing_ok || (filter.type === 'early_access' && c.early_access?.subscribed);
async function groupFor(ctx, input) {
  const list = filterContacts(await allContacts(ctx), input.filter || {});
  return list.filter((c) => mayEmail(c, input.filter) && c.email);
}
export async function previewGroupEmail(ctx, input) {
  const all_ = filterContacts(await allContacts(ctx), input.filter || {});
  const to = all_.filter((c) => mayEmail(c, input.filter) && c.email);
  return {
    matching: all_.length,
    will_receive: to.length,
    skipped_no_consent: all_.filter((c) => !mayEmail(c, input.filter)).length,
    skipped_no_email: all_.filter((c) => mayEmail(c, input.filter) && !c.email).length,
    sample: to.slice(0, 5).map((c) => ({ name: c.name, email: c.email })),
    email_ready: Boolean(ctx.env.RESEND_API_KEY || ctx.env.MAKE_WEBHOOK_URL),
  };
}

export async function sendGroupEmail(ctx, input, who) {
  if (input.confirm !== true) throw new UserError('Confirm the send first.');
  const subject = requireLength(input.subject, 'Subject', 3, 120);
  const body = requireLength(input.body, 'Message', 5, 5000);
  const to = await groupFor(ctx, input);
  if (!to.length) throw new UserError('No one in this group has an email address and agreed to these emails.');
  const now = iso(ctx.now());
  const id = await insert(ctx.env, 'announcements', {
    kind: 'marketing', audiences: JSON.stringify(['crm']), channels: JSON.stringify(['email']), title: subject, body,
    created_by: who.actor, created_at: now, ends_at: now, recipients: to.length, segment: JSON.stringify(input.filter || {}),
  });
  const rows = [];
  for (const c of to) {
    const optOut = c.opt_out_who ? await optOutUrl(ctx, c.opt_out_who) : null;
    const mail = writtenEmail(ctx, { subject, body, firstName: firstName(c.name), optOut, earlyAccess: !c.marketing_ok });
    rows.push(insertStmt(ctx.env, 'outbox', {
      event: 'crm_group_email', announcement_id: id, to_email: c.email, sms: mail.text, email_subject: subject.replace(/\{first_name\}/g, firstName(c.name) || 'there'),
      email_body: mail.text, email_html: mail.html, status: 'queued', created_at: now,
    }));
    rows.push(insertStmt(ctx.env, 'crm_activity', { contact_key: c.key, kind: 'campaign', body: `Group email: “${subject}”`, author: who.actor, ref_id: id, created_at: now }));
  }
  for (let i = 0; i < rows.length; i += 50) await ctx.env.DB.batch(rows.slice(i, i + 50));
  ctx.waitUntil(sendQueued(ctx));
  return { id, queued: to.length };
}

// Soft launch: let an early-access member in before the public launch (SMS and email with the link).
export async function grantEarlyAccess(ctx, key, who) {
  const c = await findContact(ctx, key);
  if (!c.early_access) throw new UserError('This contact isn’t on the early-access list.');
  await grantAccess(ctx, c.early_access.id, who);
  await log(ctx, c.key, 'note', `Let in before launch (soft launch)${ctx.config.softLaunch ? '' : '. Note: SOFT_LAUNCH is off, so sign-up is open to everyone anyway'}`, who.actor);
  return contactDetail(ctx, c.key);
}

// The CRM's front page.
export async function crmDashboard(ctx) {
  const list = await allContacts(ctx);
  const now = ctx.now();
  const week = new Date(now.getTime() - 7 * DAY).toISOString();
  const month = new Date(now.getTime() - 30 * DAY).toISOString();
  const stages = Object.fromEntries(Object.keys(STAGES).map((s) => [s, 0]));
  for (const c of list) if (c.seller) stages[c.seller.stage]++;
  const sales = await first(ctx.env, `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS value FROM orders o WHERE ${SOLD} AND o.status != 'refunded' AND o.paid_at >= ?`, month);
  const due = await first(ctx.env, `SELECT SUM(CASE WHEN due_at < ? THEN 1 ELSE 0 END) AS overdue, SUM(CASE WHEN due_at >= ? AND due_at < ? THEN 1 ELSE 0 END) AS today, COUNT(*) AS open
    FROM tasks WHERE contact_key IS NOT NULL AND status != 'done'`, iso(now), iso(now), new Date(now.getTime() + DAY).toISOString());
  const recent = await all(ctx.env, 'SELECT contact_key, kind, body, author, created_at FROM crm_activity ORDER BY id DESC LIMIT 12');
  const duplicates = await possibleDuplicates(ctx);
  const names = new Map(list.map((c) => [c.key, c.name || c.phone || c.email]));
  return {
    contacts: list.length,
    by_type: Object.fromEntries(Object.keys(TYPES).map((t) => [t, list.filter((c) => c.types.includes(t)).length])),
    new_this_week: list.filter((c) => c.created_at && c.created_at >= week).length,
    marketing_ok: list.filter((c) => c.marketing_ok).length,
    stages,
    stage_labels: STAGES,
    stage_help: STAGE_HELP,
    sales_30d: { orders: sales.n, value: sales.value },
    follow_ups: { open: due.open || 0, overdue: due.overdue || 0, today: due.today || 0 },
    recent: recent.map((a) => ({ ...a, name: names.get(a.contact_key) || a.contact_key })),
    possible_duplicates: duplicates,
  };
}

// The pipeline board: sellers grouped by stage.
export async function sellerPipeline(ctx) {
  const sellers = (await allContacts(ctx)).filter((c) => c.seller);
  const columns = Object.entries(STAGES).map(([stage, label]) => ({
    stage, label, help: STAGE_HELP[stage],
    sellers: sellers.filter((c) => c.seller.stage === stage)
      .sort(SORTS.recent)
      .map((c) => ({ key: c.key, name: c.name, business_name: c.seller.business_name, phone: c.phone, sales: c.seller.sales, sales_value: c.seller.sales_value,
        last_sale_at: c.seller.last_sale_at, last_activity_at: c.last_activity_at, tags: c.tags, suspended: c.seller.suspended, follow_ups: c.follow_ups || null })),
  }));
  return { columns };
}

export { normalisePhone };

// ---------------------------------------------------------------- duplicates on the early-access list
// The same person can join twice: a WhatsApp number in one form, only an email in another (the ad
// pages have one box for either). Two early-access entries with the same name, where neither has a
// phone or email that contradicts the other, are shown as possible duplicates for the team to merge.
const sameName = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
export async function possibleDuplicates(ctx) {
  const list = (await allContacts(ctx)).filter((c) => c.early_access && c.name);
  const byName = new Map();
  for (const c of list) {
    const k = sameName(c.name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(c);
  }
  const pairs = [];
  const brief = (c) => ({ key: c.key, id: c.early_access.id, name: c.name, phone: c.phone, email: c.email, code: c.early_access.code,
    joined_at: c.early_access.joined_at, role: c.early_access.role, types: c.types });
  for (const group of byName.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const [x, y] = [group[i], group[j]];
        if ((x.phone && y.phone) || (x.email && y.email && x.email.toLowerCase() !== y.email.toLowerCase())) continue;
        // The older entry is kept by default.
        const [a, b] = x.early_access.joined_at <= y.early_access.joined_at ? [x, y] : [y, x];
        pairs.push({ a: brief(a), b: brief(b) });
      }
    }
  }
  return pairs.slice(0, 50);
}

// Merges two early-access entries (by their CRM keys): the first is kept. Notes, tags and follow-ups on
// the second move to the kept one; the second entry's invite code keeps working.
export async function mergeContacts(ctx, keepKey, dropKey, who) {
  const keep = await findContact(ctx, keepKey);
  const drop = await findContact(ctx, dropKey);
  if (!keep.early_access || !drop.early_access) throw new UserError('Only two early-access entries can be merged here.');
  if (drop.types.some((t) => t !== 'early_access')) throw new UserError('The second entry is also a seller, buyer or subscriber. Keep that one and merge the other into it.');
  const { keep: kept } = await mergeMembers(ctx, keep.early_access.id, drop.early_access.id);
  const newKey = (await allContacts(ctx)).find((c) => c.early_access?.id === kept.id)?.key || keepKey;
  const oldKeys = [...new Set([...keysOf(drop), ...keysOf(keep)])].filter((k) => k !== newKey);
  if (oldKeys.length) {
    const ph = oldKeys.map(() => '?').join(',');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare(`UPDATE crm_activity SET contact_key = ? WHERE contact_key IN (${ph})`).bind(newKey, ...oldKeys),
      ctx.env.DB.prepare(`UPDATE OR IGNORE crm_tags SET contact_key = ? WHERE contact_key IN (${ph})`).bind(newKey, ...oldKeys),
      ctx.env.DB.prepare(`DELETE FROM crm_tags WHERE contact_key IN (${ph})`).bind(...oldKeys),
      ctx.env.DB.prepare(`UPDATE tasks SET contact_key = ? WHERE contact_key IN (${ph})`).bind(newKey, ...oldKeys),
    ]);
  }
  await log(ctx, newKey, 'note', `Merged with a second early-access entry (${[drop.phone, drop.email].filter(Boolean).join(', ')}, code ${drop.early_access.code}). That code still works and counts for this person.`, who.actor);
  return contactDetail(ctx, newKey);
}

// The team stops (or restarts) the early-access email sequence for one person.
export async function stopSequence(ctx, key, stop, who) {
  const c = await findContact(ctx, key);
  if (!c.early_access) throw new UserError('This contact isn’t on the early-access list.');
  await setStopped(ctx, c.early_access.id, stop, who);
  await log(ctx, c.key, 'note', stop ? 'Early-access email sequence stopped for this person' : 'Early-access email sequence restarted for this person', who.actor);
  return contactDetail(ctx, c.key);
}
