import { first, insert, run, update } from '../../lib/db.js';
import { hmac } from '../../lib/crypto.js';
import { kudiConfigured, sendSms } from './kudisms.js';
import { resendConfigured, sendEmail } from './resend.js';
import { brandedEmail } from '../../emails/branded.js';

// Every SMS/email is stored in the outbox, then sent:
//   SMS    → KudiSMS (KUDISMS_API_KEY), else Make.com
//   email  → Resend (RESEND_API_KEY), else Make.com
// Every email is HTML in TrustGap's colours: its own (the founder's welcome emails), or one built from
// the message's text (emails/branded.js).
export function createNotifier(ctx) {
  return {
    async send({ orderId = null, event, phone = null, email = null, sms, emailSubject = null, emailHtml = null }) {
      if (email && !emailHtml) emailHtml = brandedEmail(ctx, { subject: emailSubject, text: sms }).html;
      const id = await insert(ctx.env, 'outbox', {
        order_id: orderId,
        event,
        to_phone: phone,
        to_email: email,
        sms,
        email_subject: emailSubject,
        email_html: emailHtml,
        status: 'pending',
        created_at: ctx.now().toISOString(),
      });
      ctx.waitUntil(deliver(ctx, id));
      return id;
    },
  };
}

export const saveBalance = (env, balance, at) => run(env, "INSERT INTO meta (key, value) VALUES ('kudisms_balance', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  JSON.stringify({ balance, at: at.toISOString() }));

export async function deliver(ctx, id) {
  const { env } = ctx;
  const kudi = kudiConfigured(env);
  const resend = resendConfigured(env);
  if (!kudi && !resend && !env.MAKE_WEBHOOK_URL) {
    await update(env, 'outbox', id, { status: 'logged' });
    return;
  }
  // Claim the row so two workers never send the same message.
  const claim = await run(env, "UPDATE outbox SET status = 'sending' WHERE id = ? AND status IN ('pending', 'failed')", id);
  if (claim.meta.changes !== 1) return;
  const row = await first(env, 'SELECT * FROM outbox WHERE id = ?', id);
  const done = {};
  const errors = [];
  let permanent = false;
  // SMS straight to KudiSMS (once: a retry skips a channel that already went out).
  if (kudi && row.to_phone && row.sms && !row.sms_sent_at) {
    try {
      const sent = await sendSms(env, row.to_phone, row.sms, { route: row.sms_route });
      Object.assign(done, { sms_sent_at: ctx.now().toISOString(), provider_ref: sent.providerRef, cost: sent.cost });
      // Every KudiSMS reply includes the balance: keep the latest for Admin → Messages.
      // (Never lets a problem here mark a text that went out as failed.)
      if (sent.balance) await saveBalance(env, sent.balance, ctx.now()).catch(() => {});
    } catch (err) {
      errors.push(err.message);
      permanent ||= Boolean(err.permanent);
    }
  }
  // Email straight to Resend, as HTML (once).
  if (resend && row.to_email && !row.email_sent_at) {
    try {
      const sent = await sendEmail(env, {
        id: row.id, to: row.to_email, subject: row.email_subject || 'TrustGap',
        // Announcements queue their own email text (email_body), separate from the SMS.
        html: row.email_html || brandedEmail(ctx, { subject: row.email_subject, text: row.email_body || row.sms }).html,
        text: String(row.email_body || row.sms || '').replace(/^TrustGap:\s*/, ''),
        tags: [{ name: 'event', value: row.event }],
      });
      Object.assign(done, { email_sent_at: ctx.now().toISOString(), email_ref: sent.providerRef });
    } catch (err) {
      errors.push(err.message);
      permanent ||= Boolean(err.permanent);
    }
  }
  // Make.com: whatever KudiSMS and Resend don't handle (the SMS without KudiSMS, the email without Resend).
  const makeSms = !kudi && Boolean(row.to_phone && row.sms) && !row.sms_sent_at;
  const makeEmail = !resend && Boolean(row.to_email) && !row.email_sent_at;
  if (env.MAKE_WEBHOOK_URL && (makeSms || makeEmail)) {
    try {
      await toMake(ctx, row, { sms: makeSms, email: makeEmail });
      // Each channel marked on its own, so a retry sends only what didn't go out.
      if (makeSms) done.sms_sent_at = ctx.now().toISOString();
      if (makeEmail) done.email_sent_at = ctx.now().toISOString();
    } catch (err) {
      errors.push(err.message);
    }
  }
  const failed = errors.length > 0;
  await update(env, 'outbox', id, {
    ...done,
    status: failed ? 'failed' : 'sent',
    // A permanent error (bad number, unapproved sender ID…) isn't retried by the timer.
    attempts: permanent ? 5 : row.attempts + 1,
    last_error: failed ? errors.join(' · ').slice(0, 300) : null,
  });
}

async function toMake(ctx, row, { sms, email }) {
  const emailOnly = !sms;
  const { env } = ctx;
  const order = row.order_id ? await first(env, 'SELECT ref FROM orders WHERE id = ?', row.order_id) : null;
  const body = JSON.stringify({
    id: row.id,
    event: row.event,
    channel: emailOnly ? 'email' : 'sms_and_email',
    // With KudiSMS direct, the Worker has sent the SMS already: no phone here, so Make doesn't send it again.
    to_phone: emailOnly ? null : row.to_phone, // +2348031234567
    to_phone_intl: emailOnly ? null : row.to_phone ? row.to_phone.replace(/^\+/, '') : null, // 2348031234567 (KudiSMS format)
    to_email: email ? row.to_email : null,
    sms: emailOnly ? null : row.sms,
    email_subject: row.email_subject || 'TrustGap',
    email_body: row.email_body || row.sms,
    // An HTML version (the founder's emails): use it as the email's HTML content when present.
    email_html: row.email_html || null,
    order_ref: order?.ref || null,
    sent_at: ctx.now().toISOString(),
  });
  const res = await fetch(env.MAKE_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Lets your Make scenario check the message really came from your Worker.
      ...(env.MAKE_WEBHOOK_SECRET ? { 'X-TrustGap-Signature': await hmac(env.MAKE_WEBHOOK_SECRET, body) } : {}),
    },
    body,
  });
  if (!res.ok) throw new Error(`Make.com responded ${res.status}`);
}
