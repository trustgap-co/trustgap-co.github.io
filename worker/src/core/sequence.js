// The early-access email sequence: emails the admin writes (Admin → CRM → Email sequence) that go out
// one by one to early-access members, until they start using TrustGap.
//
// - Steps go in order. Step 1 goes `wait_days` after the person joined; each later step `wait_days`
//   after the previous sequence email they got. (The founder's welcome email at joining is separate.)
// - A step goes only to members whose role matches its audience (sellers: seller or both; buyers:
//   buyer or both), and only while it is switched on. Turning a step off pauses it.
// - Someone leaves the sequence for good when they open a seller account (verified phone), pay for an
//   order (same phone or email), tap "Stop these emails", or the team stops it on their CRM page.
// - Emails go between 8am and 8pm Lagos time, at most EA_SEQUENCE_DAILY_LIMIT a day (default 80, to
//   stay inside Resend's free 100 a day with room for order emails), a few at a time by the 5-minute job.
// They're about early access and the launch, which members agreed to hear about, and every one has an
// opt-out link. Offers to people who didn't agree to news and offers don't belong here.
import { all, first, insert, insertStmt, run } from '../lib/db.js';
import { UserError, iso, str, requireLength } from './common.js';
import { firstName, optOutUrl, sendQueued } from './announcements.js';
import { eaLink } from './early-access.js';
import { writtenEmail } from './crm.js';

const DAY = 86_400_000;
export const AUDIENCES = { all: 'Everyone on the list', seller: 'Sellers (and “both”)', buyer: 'Buyers (and “both”)' };
const PER_RUN = 25;
const dailyLimit = (ctx) => Math.max(0, Number(ctx.env.EA_SEQUENCE_DAILY_LIMIT ?? 80) || 0);
const lagosHour = (d) => (d.getUTCHours() + 1) % 24;
export const sendingHours = (ctx) => { const h = lagosHour(ctx.now()); return h >= 8 && h < 20; };

const fits = (step, role) => step.audience === 'all' || !role || role === 'both' || role === step.audience;

// Fills in {first_name}, {invite_link} and {early_access_code}.
export function personalise(ctx, text, m) {
  return String(text)
    .replace(/\{invite_link\}/g, eaLink(ctx, m.code))
    .replace(/\{early_access_code\}/g, ctx.config.promo?.code || 'EARLYGAP');
}

// Everyone still on the list, with why they're out of the sequence (if they are).
async function members(ctx) {
  const rows = await all(ctx.env, `SELECT id, name, role, phone, email, code, created_at, unsubscribed_at, verified_at, sequence_stopped_at
    FROM early_access WHERE merged_into IS NULL`);
  const sellerPhones = new Set((await all(ctx.env, 'SELECT phone FROM sellers WHERE phone_verified_at IS NOT NULL')).map((r) => r.phone));
  const sellerEmails = new Set((await all(ctx.env, 'SELECT LOWER(email) e FROM sellers WHERE phone_verified_at IS NOT NULL AND email IS NOT NULL')).map((r) => r.e));
  const buyerPhones = new Set((await all(ctx.env, 'SELECT DISTINCT buyer_phone p FROM orders WHERE paid_at IS NOT NULL')).map((r) => r.p));
  const buyerEmails = new Set((await all(ctx.env, 'SELECT DISTINCT LOWER(buyer_email) e FROM orders WHERE paid_at IS NOT NULL AND buyer_email IS NOT NULL')).map((r) => r.e));
  return rows.map((m) => {
    const mail = m.email?.toLowerCase();
    const out = !m.email ? 'no_email'
      : m.unsubscribed_at ? 'opted_out'
      : m.sequence_stopped_at ? 'stopped_by_team'
      : m.verified_at || sellerPhones.has(m.phone) || sellerEmails.has(mail) || buyerPhones.has(m.phone) || buyerEmails.has(mail) ? 'using_trustgap'
      : null;
    return { ...m, out };
  });
}

// What each member gets next, and when. `steps` are the switched-on steps in order.
function nextFor(m, steps, sends) {
  const got = sends.filter((x) => x.member_id === m.id);
  const done = new Set(got.map((x) => x.step_id));
  const step = steps.find((s) => !done.has(s.id) && fits(s, m.role));
  if (!step) return null;
  const last = got.reduce((t, x) => (x.sent_at > t ? x.sent_at : t), '');
  const from = new Date(last || m.created_at);
  return { step, due_at: new Date(from.getTime() + step.wait_days * DAY) };
}

async function activeSteps(ctx) {
  return all(ctx.env, 'SELECT * FROM ea_sequence_steps WHERE active = 1 ORDER BY position, id');
}

// The 5-minute job: queue what's due (within the hours and the daily limit), then send.
export async function runSequence(ctx) {
  if (!sendingHours(ctx)) return 0;
  const steps = await activeSteps(ctx);
  if (!steps.length) return 0;
  const since = iso(new Date(ctx.now().getTime() - DAY));
  const sentToday = (await first(ctx.env, 'SELECT COUNT(*) n FROM ea_sequence_sends WHERE sent_at > ?', since)).n;
  let room = Math.min(PER_RUN, dailyLimit(ctx) - sentToday);
  if (room <= 0) return 0;
  const sends = await all(ctx.env, 'SELECT step_id, member_id, sent_at FROM ea_sequence_sends');
  const now = ctx.now();
  const due = (await members(ctx)).filter((m) => !m.out)
    .map((m) => ({ m, next: nextFor(m, steps, sends) }))
    .filter((x) => x.next && x.next.due_at <= now)
    .sort((a, b) => a.next.due_at - b.next.due_at);
  let queued = 0;
  for (const { m, next } of due) {
    if (room-- <= 0) break;
    if (await queueStep(ctx, next.step, m)) queued++;
  }
  if (queued) await sendQueued(ctx);
  return queued;
}

async function queueStep(ctx, step, m) {
  const now = iso(ctx.now());
  // Claim the step for this member first, so two runs at once can't both send it.
  const claim = await run(ctx.env, 'INSERT OR IGNORE INTO ea_sequence_sends (step_id, member_id, sent_at) VALUES (?, ?, ?)', step.id, m.id, now);
  if (!claim.meta.changes) return false;
  const fn = firstName(m.name);
  const optOut = await optOutUrl(ctx, `e${m.id}`);
  const subject = personalise(ctx, step.subject, m).replace(/\{first_name\}/g, fn || 'there');
  const mail = writtenEmail(ctx, { subject: personalise(ctx, step.subject, m), body: personalise(ctx, step.body, m), firstName: fn, optOut, earlyAccess: true });
  const outboxId = await insert(ctx.env, 'outbox', {
    event: 'ea_sequence', to_email: m.email, sms: mail.text, email_subject: subject, email_body: mail.text, email_html: mail.html, status: 'queued', created_at: now,
  });
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('UPDATE ea_sequence_sends SET outbox_id = ? WHERE step_id = ? AND member_id = ?').bind(outboxId, step.id, m.id),
    insertStmt(ctx.env, 'crm_activity', { contact_key: m.phone || `mail:${m.email.toLowerCase()}`, kind: 'campaign', body: `Sequence email ${step.position}: “${subject}”`, author: 'sequence', ref_id: outboxId, created_at: now }),
  ]);
  return true;
}

// ---------------------------------------------------------------- the admin page

const view = (s, stats = {}) => ({ id: s.id, position: s.position, subject: s.subject, body: s.body, wait_days: s.wait_days, audience: s.audience,
  active: Boolean(s.active), updated_at: s.updated_at, updated_by: s.updated_by, sent: stats.sent || 0, due_now: stats.due_now || 0, waiting: stats.waiting || 0 });

export async function sequenceOverview(ctx) {
  const steps = await all(ctx.env, 'SELECT * FROM ea_sequence_steps ORDER BY position, id');
  const active = steps.filter((s) => s.active);
  const sends = await all(ctx.env, 'SELECT step_id, member_id, sent_at FROM ea_sequence_sends');
  const list = await members(ctx);
  const now = ctx.now();
  const stats = Object.fromEntries(steps.map((s) => [s.id, { sent: sends.filter((x) => x.step_id === s.id).length, due_now: 0, waiting: 0 }]));
  let finished = 0;
  for (const m of list.filter((x) => !x.out)) {
    const next = nextFor(m, active, sends);
    if (!next) { if (active.length) finished++; continue; }
    stats[next.step.id][next.due_at <= now ? 'due_now' : 'waiting']++;
  }
  const count = (why) => list.filter((m) => m.out === why).length;
  const since = iso(new Date(now.getTime() - DAY));
  return {
    steps: steps.map((s) => view(s, stats[s.id])),
    audiences: AUDIENCES,
    people: { on_list: list.length, in_sequence: list.filter((m) => !m.out).length - finished, finished,
      using_trustgap: count('using_trustgap'), opted_out: count('opted_out'), stopped_by_team: count('stopped_by_team'), no_email: count('no_email') },
    daily_limit: dailyLimit(ctx),
    sent_last_24h: (await first(ctx.env, 'SELECT COUNT(*) n FROM ea_sequence_sends WHERE sent_at > ?', since)).n,
    sending_now: sendingHours(ctx),
    email_ready: Boolean(ctx.env.RESEND_API_KEY || ctx.env.MAKE_WEBHOOK_URL),
  };
}

function stepInput(input) {
  const subject = requireLength(input.subject, 'Subject', 3, 120);
  const body = requireLength(input.body, 'Message', 20, 5000);
  const wait = Number(input.wait_days);
  if (!Number.isInteger(wait) || wait < 0 || wait > 90) throw new UserError('Days to wait must be a whole number from 0 to 90.');
  const audience = str(input.audience) || 'all';
  if (!AUDIENCES[audience]) throw new UserError('Choose who gets this email.');
  if (/\{[a-z_]+\}/i.test(`${subject} ${body}`.replace(/\{(first_name|invite_link|early_access_code)\}/g, ''))) {
    throw new UserError('Only {first_name}, {invite_link} and {early_access_code} can be filled in. Check the curly brackets.');
  }
  return { subject, body, wait_days: wait, audience, active: input.active === true || input.active === 'true' || input.active === 'on' ? 1 : 0 };
}

export async function saveStep(ctx, id, input, who) {
  const v = stepInput(input);
  const now = iso(ctx.now());
  if (id) {
    const res = await run(ctx.env, 'UPDATE ea_sequence_steps SET subject = ?, body = ?, wait_days = ?, audience = ?, active = ?, updated_at = ?, updated_by = ? WHERE id = ?',
      v.subject, v.body, v.wait_days, v.audience, v.active, now, who.actor, Number(id));
    if (!res.meta.changes) throw new UserError('That email no longer exists.', 404);
  } else {
    const count = (await first(ctx.env, 'SELECT COUNT(*) n, COALESCE(MAX(position), 0) p FROM ea_sequence_steps'));
    if (count.n >= 12) throw new UserError('A sequence can have up to 12 emails.');
    await insert(ctx.env, 'ea_sequence_steps', { ...v, position: count.p + 1, created_at: now, updated_at: now, updated_by: who.actor });
  }
  return sequenceOverview(ctx);
}

export async function deleteStep(ctx, id) {
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM ea_sequence_steps WHERE id = ?').bind(Number(id)),
    ctx.env.DB.prepare('DELETE FROM ea_sequence_sends WHERE step_id = ?').bind(Number(id)),
  ]);
  await renumber(ctx);
  return sequenceOverview(ctx);
}

async function renumber(ctx, order) {
  const ids = order || (await all(ctx.env, 'SELECT id FROM ea_sequence_steps ORDER BY position, id')).map((r) => r.id);
  if (ids.length) await ctx.env.DB.batch(ids.map((id, i) => ctx.env.DB.prepare('UPDATE ea_sequence_steps SET position = ? WHERE id = ?').bind(i + 1, id)));
}

export async function moveStep(ctx, id, dir) {
  const ids = (await all(ctx.env, 'SELECT id FROM ea_sequence_steps ORDER BY position, id')).map((r) => r.id);
  const i = ids.indexOf(Number(id));
  const j = i + (dir === 'up' ? -1 : 1);
  if (i < 0 || j < 0 || j >= ids.length) return sequenceOverview(ctx);
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await renumber(ctx, ids);
  return sequenceOverview(ctx);
}

// A test of one email (saved or not) to an address the admin gives, filled in with sample details.
export async function testStep(ctx, input) {
  const v = stepInput({ ...input, wait_days: 0 });
  const to = str(input.to).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) throw new UserError('Enter the email address to send the test to.');
  const sample = { code: 'TEST123', name: 'Ada' };
  const mail = writtenEmail(ctx, { subject: `[Test] ${personalise(ctx, v.subject, sample)}`, body: personalise(ctx, v.body, sample), firstName: 'Ada', optOut: `${ctx.config.siteUrl}/`, earlyAccess: true });
  const id = await ctx.notify.send({ event: 'ea_sequence_test', email: to, sms: mail.text, emailSubject: `[Test] ${personalise(ctx, v.subject, sample).replace(/\{first_name\}/g, 'Ada')}`, emailHtml: mail.html });
  return { sent: await first(ctx.env, 'SELECT status, last_error FROM outbox WHERE id = ?', id) };
}

// The team stops (or restarts) the sequence for one member.
export async function setStopped(ctx, memberId, stop, who) {
  const res = stop
    ? await run(ctx.env, 'UPDATE early_access SET sequence_stopped_at = ?, sequence_stopped_by = ? WHERE id = ? AND merged_into IS NULL', iso(ctx.now()), who.actor, Number(memberId))
    : await run(ctx.env, 'UPDATE early_access SET sequence_stopped_at = NULL, sequence_stopped_by = NULL WHERE id = ? AND merged_into IS NULL', Number(memberId));
  if (!res.meta.changes) throw new UserError('Early-access member not found.', 404);
}

// One member's place in the sequence, for their CRM page.
export async function memberProgress(ctx, memberId) {
  const m = (await members(ctx)).find((x) => x.id === Number(memberId));
  if (!m) return null;
  const steps = await all(ctx.env, 'SELECT * FROM ea_sequence_steps ORDER BY position, id');
  const sends = await all(ctx.env, 'SELECT step_id, member_id, sent_at FROM ea_sequence_sends WHERE member_id = ?', m.id);
  const next = m.out ? null : nextFor(m, steps.filter((s) => s.active), sends);
  return {
    out: m.out,
    sent: sends.map((x) => ({ at: x.sent_at, subject: steps.find((s) => s.id === x.step_id)?.subject || '(an email since deleted)' })),
    next: next ? { position: next.step.position, subject: next.step.subject, due_at: iso(next.due_at) } : null,
  };
}
