// Announcements: one message to sellers, buyers and/or team members, as a banner on their pages,
// an SMS and/or an email. Written and sent by the admin or the Customer Relations Admin.
//
// Two kinds, because the law and the SMS rules treat them differently:
//   service   – terms or fee changes, downtime, security warnings: everyone with an account or order.
//   marketing – offers and news: only people who opted in, with a way to stop in every message.
//               Marketing texts go on KudiSMS's promotional route (gateway 2), never the corporate
//               route used for login codes, so the sender ID stays safe.
//
// Texts and emails are queued and go out a few at a time on the 5-minute timer (Cloudflare's free
// plan allows about 50 outside calls per run), so a big send never fails halfway.
import { first, all, run, insert, insertStmt } from '../lib/db.js';
import { hmac } from '../lib/crypto.js';
import { UserError, iso, str, requireLength } from './common.js';
import { deliver } from '../providers/notify/make.js';

export const AUDIENCES = { sellers: 'Sellers', buyers: 'Buyers', subscribers: 'Newsletter subscribers', team: 'Team members',
  ea_sellers: 'Early-access list: sellers (and “both”)', ea_buyers: 'Early-access list: buyers (and everyone else)' };
// Early-access members by what they told us: sellers and "both" get the seller message; buyers, the
// curious and anyone who didn't say get the buyer one. So nobody on the list gets both.
const EA_SELLER_ROLES = ['seller', 'both'];
export const CHANNELS = { banner: 'Banner on their page', sms: 'SMS', email: 'Email' };
const PAID = "('awaiting_payment', 'cancelled')";
const SMS_PAGE = 160;

// Personal touches: {first_name} and {business_name} in a title, message or SMS are filled in for each
// person (a buyer or team member has no business name: their first name is used; no name: "there").
export const firstName = (full) => String(full || '').trim().split(/\s+/)[0] || '';
export function personalise(text, person = {}) {
  if (!text) return text;
  const first = person.first_name || 'there';
  return String(text)
    .replace(/\{\s*first_?name\s*\}/gi, first)
    .replace(/\{\s*business_?name\s*\}/gi, person.business_name || first)
    .replace(/\{\s*name\s*\}/gi, first);
}

const parseList = (v, allowed) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter((x) => allowed[x]))];
const smsPages = (text) => Math.max(1, Math.ceil(text.length / (text.length > SMS_PAGE ? 153 : SMS_PAGE)));

// ---------------------------------------------------------------- opt-out links

const OPT_OUT_PREFIX = 'unsub:';
async function optOutToken(ctx, who) {
  return `${who}.${(await hmac(ctx.config.appSecret, OPT_OUT_PREFIX + who)).slice(0, 10)}`;
}
export const optOutUrl = async (ctx, who) => `${ctx.config.apiUrl}/u/${await optOutToken(ctx, who)}`;
export async function readOptOut(ctx, token) {
  const [who, sig] = String(token || '').split('.');
  if (!/^[sble]\d+$/.test(who || '') || !sig) return null;
  return (await optOutToken(ctx, who)) === `${who}.${sig}` ? who : null;
}
// s<seller id>, b<order id> (a buyer: every order with that phone number), l<newsletter subscriber id>
// or e<early-access member id>.
// Stopping news and offers stops them for the person, wherever TrustGap knows them from: the same phone
// number or email as a seller, a buyer or a newsletter subscriber (the CRM sees them as one contact).
export async function optOut(ctx, who) {
  let id = Number(who.slice(1));
  // An early-access entry merged into another: the opt-out is for the entry that was kept.
  if (who[0] === 'e') id = (await first(ctx.env, 'SELECT merged_into FROM early_access WHERE id = ?', id))?.merged_into || id;
  let phone = null, email = null, kind = 'buyer';
  if (who[0] === 'l') {
    const n = await first(ctx.env, 'SELECT phone, email FROM newsletter_subscribers WHERE id = ?', id);
    ({ phone = null, email = null } = n || {});
    kind = 'subscriber';
  } else if (who[0] === 'e') {
    const m = await first(ctx.env, 'SELECT phone, email FROM early_access WHERE id = ?', id);
    ({ phone = null, email = null } = m || {});
    kind = 'subscriber';
  } else if (who[0] === 's') {
    const s = await first(ctx.env, 'SELECT phone, email FROM sellers WHERE id = ?', id);
    ({ phone = null, email = null } = s || {});
    kind = 'seller';
  } else {
    const o = await first(ctx.env, 'SELECT buyer_phone, buyer_email FROM orders WHERE id = ?', id);
    phone = o?.buyer_phone || null;
    email = o?.buyer_email || null;
  }
  const now = iso(ctx.now());
  const mail = email ? String(email).toLowerCase() : '';
  if (who[0] === 'l') await run(ctx.env, 'UPDATE newsletter_subscribers SET unsubscribed_at = ? WHERE id = ? AND unsubscribed_at IS NULL', now, id);
  if (who[0] === 's') await run(ctx.env, 'UPDATE sellers SET marketing_opt_in_at = NULL WHERE id = ?', id);
  if (who[0] === 'e') await run(ctx.env, 'UPDATE early_access SET unsubscribed_at = ? WHERE id = ? AND unsubscribed_at IS NULL', now, id);
  if (phone || mail) {
    await run(ctx.env, 'UPDATE early_access SET unsubscribed_at = ? WHERE unsubscribed_at IS NULL AND (phone = ? OR LOWER(email) = ?)', now, phone || '', mail);
    await run(ctx.env, 'UPDATE newsletter_subscribers SET unsubscribed_at = ? WHERE unsubscribed_at IS NULL AND (phone = ? OR LOWER(email) = ?)', now, phone || '', mail);
    await run(ctx.env, 'UPDATE sellers SET marketing_opt_in_at = NULL WHERE phone = ? OR LOWER(email) = ?', phone || '', mail);
    await run(ctx.env, 'UPDATE orders SET buyer_marketing_opt_in_at = NULL WHERE buyer_phone = ? OR LOWER(buyer_email) = ?', phone || '', mail);
  }
  return kind;
}

// ---------------------------------------------------------------- who gets it

async function people(ctx, { kind, audiences }) {
  const marketing = kind === 'marketing';
  const out = [];
  if (audiences.includes('sellers')) {
    for (const s of await all(ctx.env, `SELECT id, phone, email, full_name, business_name FROM sellers WHERE phone_verified_at IS NOT NULL
        ${marketing ? 'AND marketing_opt_in_at IS NOT NULL AND suspended_at IS NULL' : ''}`)) {
      out.push({ who: `s${s.id}`, audience: 'sellers', phone: s.phone, email: s.email, first_name: firstName(s.full_name), business_name: s.business_name });
    }
  }
  if (audiences.includes('buyers')) {
    // Everyone who has paid for an order, once per phone number (their latest order).
    for (const o of await all(ctx.env, `SELECT id, buyer_phone, buyer_email, buyer_name, buyer_marketing_opt_in_at FROM orders
        WHERE id IN (SELECT MAX(id) FROM orders WHERE status NOT IN ${PAID} GROUP BY buyer_phone)`)) {
      if (marketing && !o.buyer_marketing_opt_in_at) continue;
      out.push({ who: `b${o.id}`, audience: 'buyers', phone: o.buyer_phone, email: o.buyer_email, first_name: firstName(o.buyer_name) });
    }
  }
  if (audiences.includes('subscribers')) {
    // They asked for news and tips: both kinds of announcement, until they stop.
    for (const n of await all(ctx.env, 'SELECT id, phone, email, name FROM newsletter_subscribers WHERE unsubscribed_at IS NULL')) {
      out.push({ who: `l${n.id}`, audience: 'subscribers', phone: n.phone, email: n.email, first_name: firstName(n.name) });
    }
  }
  if (audiences.includes('ea_sellers') || audiences.includes('ea_buyers')) {
    // Still on the list (not opted out, not merged away) and not using TrustGap yet: the message is
    // there to bring them in. Anyone already a seller or a paying buyer is left out.
    const rows = await all(ctx.env, `SELECT a.id, a.phone, a.email, a.name, a.role FROM early_access a
        WHERE a.merged_into IS NULL AND a.unsubscribed_at IS NULL AND a.verified_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM sellers s WHERE s.phone_verified_at IS NOT NULL AND (s.phone = a.phone OR (a.email IS NOT NULL AND LOWER(s.email) = LOWER(a.email))))
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.paid_at IS NOT NULL AND (o.buyer_phone = a.phone OR (a.email IS NOT NULL AND LOWER(o.buyer_email) = LOWER(a.email))))
        ORDER BY a.id`);
    for (const m of rows) {
      const audience = EA_SELLER_ROLES.includes(m.role) ? 'ea_sellers' : 'ea_buyers';
      if (!audiences.includes(audience)) continue;
      out.push({ who: `e${m.id}`, audience, phone: m.phone, email: m.email, first_name: firstName(m.name) });
    }
  }
  if (audiences.includes('team') && !marketing) {
    for (const t of await all(ctx.env, 'SELECT id, phone, email, name FROM staff WHERE disabled_at IS NULL')) {
      out.push({ who: `t${t.id}`, audience: 'team', phone: t.phone, email: t.email, first_name: firstName(t.name) });
    }
  }
  // Someone who is both a seller and a buyer gets one message.
  const seen = new Set();
  return out.filter((p) => {
    const key = p.phone || p.email;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function readInput(input) {
  const kind = input.kind === 'marketing' ? 'marketing' : 'service';
  const audiences = parseList(input.audiences, AUDIENCES).filter((a) => !(kind === 'marketing' && a === 'team'));
  if (!audiences.length) throw new UserError(kind === 'marketing' ? 'Choose sellers and/or buyers (offers are never sent to the team).' : 'Choose who it’s for.');
  const channels = parseList(input.channels, CHANNELS);
  if (!channels.length) throw new UserError('Choose at least one way to send it.');
  if (audiences.every((x) => x.startsWith('ea_')) && !channels.some((c) => c !== 'banner')) {
    throw new UserError('People on the early-access list have no TrustGap page to show a banner on yet. Choose SMS and/or email.');
  }
  const title = requireLength(input.title, 'Title', 3, 80);
  const body = requireLength(input.body, 'Message', 5, 1000);
  const sms = channels.includes('sms') ? requireLength(input.sms || `${title}. ${body}`, 'SMS text', 5, 450) : null;
  const link = str(input.link_url);
  if (link && !/^https:\/\/\S+$/.test(link)) throw new UserError('The link must start with https://');
  const days = Math.min(Math.max(Number(input.banner_days) || 14, 1), 90);
  return { kind, audiences, channels, title, body, sms, link: link || null, days };
}

// The SMS as it will go out (opt-out link added to offers). `who` is a sample for the length.
async function smsText(ctx, a, who, person = {}) {
  const text = `TrustGap: ${personalise(a.sms, person).replace(/^TrustGap:\s*/i, '')}`;
  return (a.kind === 'marketing' && /^[sb]/.test(who)) || /^[le]/.test(who) ? `${text} Stop: ${await optOutUrl(ctx, who)}` : text;
}
async function emailText(ctx, a, who, person = {}) {
  const lines = [personalise(a.body, person)];
  if (a.link) lines.push('', a.link);
  if ((a.kind === 'marketing' && /^[sb]/.test(who)) || /^[le]/.test(who)) lines.push('', `Don’t want these? Stop them here: ${await optOutUrl(ctx, who)}`);
  return lines.join('\n');
}

// What a send would do: how many people on each channel, SMS pages and the rough cost.
export async function previewAnnouncement(ctx, input) {
  const a = readInput(input);
  const list = await people(ctx, a);
  const byAudience = Object.fromEntries(a.audiences.map((x) => [x, list.filter((p) => p.audience === x).length]));
  const smsTo = a.channels.includes('sms') ? list.filter((p) => p.phone).length : 0;
  const emailTo = a.channels.includes('email') ? list.filter((p) => p.email).length : 0;
  const sampleTo = list.find((p) => p.phone) || {};
  const sample = a.sms ? await smsText(ctx, a, sampleTo.who || (a.kind === 'marketing' ? 's1' : 't1'), sampleTo) : null;
  const pages = sample ? smsPages(sample) : 0;
  const balance = JSON.parse((await first(ctx.env, "SELECT value FROM meta WHERE key = 'kudisms_balance'"))?.value || 'null');
  const cost = Math.round(smsTo * pages * ctx.config.smsPriceNaira);
  const perRun = ctx.config.announcePerRun;
  return {
    ...a,
    people: list.length,
    by_audience: byAudience,
    sms_to: smsTo,
    email_to: emailTo,
    sms_sample: sample,
    sample_name: sampleTo.first_name || null,
    sms_pages: pages,
    sms_cost_naira: cost,
    sms_balance: balance?.balance || null,
    low_credit: balance ? Number(String(balance.balance).replace(/[^\d.]/g, '')) < cost : false,
    email_ready: Boolean(ctx.env.MAKE_WEBHOOK_URL || String(ctx.env.RESEND_API_KEY || '').trim()),
    minutes: smsTo || emailTo ? Math.ceil(Math.max(smsTo, emailTo) / perRun) * 5 : 0,
  };
}

// Sends it: the banner is live at once; texts and emails are queued for the timer.
export async function sendAnnouncement(ctx, input, by) {
  const a = readInput(input);
  if (input.confirm !== true) throw new UserError('Confirm the send first.');
  const now = ctx.now();
  const list = await people(ctx, a);
  const id = await insert(ctx.env, 'announcements', {
    kind: a.kind,
    audiences: JSON.stringify(a.audiences),
    channels: JSON.stringify(a.channels),
    title: a.title,
    body: a.body,
    sms: a.sms,
    link_url: a.link,
    created_by: by,
    created_at: iso(now),
    ends_at: a.channels.includes('banner') ? iso(new Date(now.getTime() + a.days * 86_400_000)) : iso(now),
    recipients: list.length,
  });
  const wantSms = a.channels.includes('sms'), wantEmail = a.channels.includes('email');
  const rows = [];
  for (const p of list) {
    const phone = wantSms ? p.phone : null, email = wantEmail ? p.email : null;
    if (!phone && !email) continue;
    rows.push(insertStmt(ctx.env, 'outbox', {
      event: `announcement_${a.kind}`,
      announcement_id: id,
      to_phone: phone,
      to_email: email,
      sms: phone ? await smsText(ctx, a, p.who, p) : await emailText(ctx, a, p.who, p),
      // The email body (Make uses `sms` as the email body when there's no phone); see providers/notify/make.js.
      email_subject: email ? personalise(a.title, p) : null,
      email_body: email ? await emailText(ctx, a, p.who, p) : null,
      sms_route: a.kind === 'marketing' ? 'bulk' : null,
      status: 'queued',
      created_at: iso(now),
    }));
  }
  for (let i = 0; i < rows.length; i += 50) await ctx.env.DB.batch(rows.slice(i, i + 50));
  ctx.waitUntil(sendQueued(ctx));
  return { id, queued: rows.length, people: list.length };
}

// A test to the person sending (or a number/email they type), exactly as it would go out.
export async function testAnnouncement(ctx, input, who) {
  const a = readInput(input);
  const phone = a.channels.includes('sms') ? str(input.test_phone) || who.staff?.phone || ctx.config.adminAlertPhone || null : null;
  const email = a.channels.includes('email') ? str(input.test_email) || who.staff?.email || null : null;
  if (!phone && !email) throw new UserError('Type a phone number or email for the test.');
  const { normalisePhone } = await import('./common.js');
  const me = { first_name: firstName(who.staff?.name || ''), business_name: who.staff ? null : 'Your business' };
  // The test looks like what the first group gets (early-access members always get a stop link).
  const sampleWho = a.audiences.some((x) => x.startsWith('ea_')) ? 'e0' : a.kind === 'marketing' ? 's0' : 't0';
  const id = await insert(ctx.env, 'outbox', {
    event: 'announcement_test',
    to_phone: phone ? normalisePhone(phone) : null,
    to_email: email,
    sms: phone ? await smsText(ctx, a, sampleWho, me) : await emailText(ctx, a, sampleWho, me),
    email_subject: email ? `[Test] ${personalise(a.title, me)}` : null,
    email_body: email ? await emailText(ctx, a, sampleWho, me) : null,
    sms_route: a.kind === 'marketing' ? 'bulk' : null,
    status: 'pending',
    created_at: iso(ctx.now()),
  });
  await deliver(ctx, id);
  const row = await first(ctx.env, 'SELECT status, last_error FROM outbox WHERE id = ?', id);
  return { status: row.status, error: row.last_error, phone, email };
}

// The timer (and right after a send): the next few queued messages.
export async function sendQueued(ctx, limit = ctx.config.announcePerRun) {
  // Picked up by an earlier run that was cut off before sending them: back in the queue. (Only rows
  // still 'pending' never reached the SMS or email provider, so nothing is sent twice.)
  const stale = iso(new Date(ctx.now().getTime() - 15 * 60_000));
  await run(ctx.env, "UPDATE outbox SET status = 'queued', claimed_at = NULL WHERE status = 'pending' AND claimed_at IS NOT NULL AND claimed_at < ?", stale);
  const ids = (await all(ctx.env, "SELECT id FROM outbox WHERE status = 'queued' ORDER BY id LIMIT ?", limit)).map((r) => r.id);
  if (!ids.length) return 0;
  await run(ctx.env, `UPDATE outbox SET status = 'pending', claimed_at = ? WHERE status = 'queued' AND id IN (${ids.map(() => '?').join(',')})`, iso(ctx.now()), ...ids);
  for (const id of ids) {
    try {
      await deliver(ctx, id);
    } catch (err) {
      console.error('announcement send failed', id, err.message);
    }
  }
  return ids.length;
}

// Stops the banner and anything not sent yet.
export async function stopAnnouncement(ctx, id) {
  const a = await first(ctx.env, 'SELECT * FROM announcements WHERE id = ?', Number(id));
  if (!a) throw new UserError('Announcement not found.', 404);
  const now = iso(ctx.now());
  await run(ctx.env, 'UPDATE announcements SET stopped_at = COALESCE(stopped_at, ?), ends_at = ? WHERE id = ?', now, now, a.id);
  const left = await run(ctx.env, "UPDATE outbox SET status = 'stopped' WHERE announcement_id = ? AND status = 'queued'", a.id);
  return { stopped: true, not_sent: left.meta.changes };
}

const view = (a, counts = {}) => ({
  id: a.id, kind: a.kind, audiences: JSON.parse(a.audiences), channels: JSON.parse(a.channels), title: a.title, body: a.body, sms: a.sms,
  link_url: a.link_url, created_by: a.created_by, created_at: a.created_at, ends_at: a.ends_at, stopped_at: a.stopped_at,
  recipients: a.recipients, counts,
});

export async function listAnnouncements(ctx) {
  const rows = await all(ctx.env, 'SELECT * FROM announcements ORDER BY id DESC LIMIT 100');
  const counts = await all(ctx.env, 'SELECT announcement_id id, status, COUNT(*) n FROM outbox WHERE announcement_id IS NOT NULL GROUP BY announcement_id, status');
  return rows.map((a) => view(a, Object.fromEntries(counts.filter((c) => c.id === a.id).map((c) => [c.status, c.n]))));
}

// Banners for one person: live, with the banner channel, for their audience. Offers only if opted in.
export async function bannersFor(ctx, audience, { optedIn = false, person = {} } = {}) {
  const rows = await all(ctx.env, `SELECT * FROM announcements WHERE ends_at > ? AND stopped_at IS NULL AND channels LIKE '%"banner"%'
      AND audiences LIKE ? ORDER BY id DESC LIMIT 3`, iso(ctx.now()), `%"${audience}"%`);
  return rows.filter((a) => a.kind === 'service' || optedIn)
    .map((a) => ({ id: a.id, kind: a.kind, title: personalise(a.title, person), body: personalise(a.body, person), link_url: a.link_url, created_at: a.created_at }));
}
