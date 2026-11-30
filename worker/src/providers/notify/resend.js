// Emails through Resend (https://resend.com/docs/api-reference/emails/send-email): every email
// TrustGap sends, as HTML in TrustGap's colours with a plain-text version.
//   RESEND_API_KEY  (secret)  re_…, from Resend → API Keys
//   EMAIL_FROM      (variable) e.g. "TrustGap <hello@your-domain>": the domain must be verified in
//                              Resend (Domains). Until then Resend only sends from onboarding@resend.dev,
//                              and only to your own Resend sign-in email.
//   EMAIL_REPLY_TO  (variable, optional) where replies go, e.g. support@your-domain
// Each message carries an Idempotency-Key (its outbox id), so a retry never sends it twice.
const RESEND_URL = 'https://api.resend.com/emails';

export const resendConfigured = (env) => Boolean(String(env.RESEND_API_KEY || '').trim());
export const emailFrom = (env) => String(env.EMAIL_FROM || '').trim() || 'TrustGap <onboarding@resend.dev>';

export async function sendEmail(env, { id, to, subject, html, text, tags = [], unsubscribeUrl = null }) {
  let res;
  try {
    res = await fetch(String(env.RESEND_API_BASE || RESEND_URL), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `tg-outbox-${id}`,
      },
      body: JSON.stringify({
        from: emailFrom(env),
        to: [to],
        subject: subject || 'TrustGap',
        html,
        text,
        ...(String(env.EMAIL_REPLY_TO || '').trim() ? { reply_to: String(env.EMAIL_REPLY_TO).trim() } : {}),
        ...(unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` } } : {}),
        // Resend tags allow letters, numbers, _ and - only.
        tags: tags.filter((t) => t.value).map((t) => ({ name: t.name, value: String(t.value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 256) })),
      }),
    });
  } catch (err) {
    throw Object.assign(new Error(`Resend unreachable: ${err.message}`), { permanent: false });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.message || data.error || res.statusText || String(res.status);
    // 4xx (bad address, unverified domain, bad key) won't fix itself by retrying; 429 and 5xx might.
    throw Object.assign(new Error(`Resend ${res.status}: ${message}`), { permanent: res.status >= 400 && res.status < 500 && res.status !== 429 });
  }
  return { providerRef: data.id || null };
}
