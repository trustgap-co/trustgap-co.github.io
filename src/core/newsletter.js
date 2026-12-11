// The newsletter: sign-up from the pop-up on the "Is it safe?" pages, the founder's welcome email
// (tailored to buyer / seller / both), and the stop link. Subscribers can be included in announcements.
import { first, run, insert } from '../lib/db.js';
import { UserError, iso, str, requireLength, normalisePhone, validEmail } from './common.js';
import { newsletterWelcomeEmail } from '../emails/founder.js';
import { optOutUrl, firstName } from './announcements.js';

const ROLES = ['buyer', 'seller', 'both'];

export async function subscribe(ctx, input) {
  if (input.consent !== true) throw new UserError('Tick the box to agree to receive TrustGap news and tips.');
  const name = requireLength(input.name, 'Your name', 2, 80);
  const phone = normalisePhone(input.phone);
  const email = validEmail(input.email);
  const role = ROLES.includes(input.role) ? input.role : 'buyer';
  const now = iso(ctx.now());
  const existing = await first(ctx.env, 'SELECT * FROM newsletter_subscribers WHERE email = ?', email);
  let id;
  if (existing) {
    // Joining again: details updated, and back on the list if they had stopped.
    await run(ctx.env, 'UPDATE newsletter_subscribers SET name = ?, phone = ?, role = ?, consent_at = ?, unsubscribed_at = NULL WHERE id = ?',
      name, phone, role, now, existing.id);
    id = existing.id;
  } else {
    id = await insert(ctx.env, 'newsletter_subscribers', {
      name, phone, email, role, source: str(input.source).slice(0, 20) || null, lang: input.lang === 'en' ? 'en' : 'pcm',
      consent_at: now, created_at: now,
    });
  }
  // One welcome per email address.
  if (!existing?.welcomed_at) {
    const mail = newsletterWelcomeEmail(ctx, { firstName: firstName(name), role, optOutUrl: await optOutUrl(ctx, `l${id}`) });
    await ctx.notify.send({ event: 'newsletter_welcome', email, sms: mail.text, emailSubject: mail.subject, emailHtml: mail.html });
    await run(ctx.env, 'UPDATE newsletter_subscribers SET welcomed_at = ? WHERE id = ?', now, id);
  }
  return { subscribed: true };
}
