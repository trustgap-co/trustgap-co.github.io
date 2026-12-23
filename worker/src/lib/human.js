// Cloudflare Turnstile: proof that a person, not a script, is sending a login code, a buyer request,
// a payment or the first assistant message. The website shows Cloudflare's widget, which gives it a
// one-use token; the Worker checks that token with Cloudflare (siteverify) before doing any work.
// Off until TURNSTILE_SECRET_KEY and TURNSTILE_SITE_KEY are both set.
import { UserError } from './http.js';
import { signLink, verifyLink } from './crypto.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const PASS_MINUTES = 30;

export const humanCheckOn = (ctx) => Boolean(ctx.config?.turnstile?.secret && ctx.config.turnstile.siteKey);

const refused = () => Object.assign(
  new UserError('Please complete the security check (“Verify you are human”) and try again.', 403),
  { code: 'human_check' },
);

/** Throws a 403 (code human_check) unless the request carries a valid Turnstile token. */
export async function requireHuman(ctx, request, body) {
  if (!humanCheckOn(ctx)) return;
  const token = String(body?.human_token || '');
  if (!token || token.length > 2048) throw refused();
  const form = new FormData();
  form.append('secret', ctx.config.turnstile.secret);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  let data;
  try {
    const res = await globalThis.fetch(SITEVERIFY, { method: 'POST', body: form });
    if (res.status >= 500) throw new Error(`siteverify ${res.status}`);
    data = await res.json();
  } catch (err) {
    // Cloudflare's checker itself is unreachable: let the person through rather than lock everyone out.
    // The rate limits and per-phone limits still apply.
    console.error('[turnstile] siteverify failed, allowing the request', err);
    return;
  }
  if (!data?.success) throw refused();
}

/** The assistant: a checked first message earns a pass for the rest of the chat (30 minutes). */
export async function requireHumanForChat(ctx, request, body) {
  if (!humanCheckOn(ctx)) return null;
  if (body?.human_pass && await verifyLink(ctx.config.turnstile.secret, String(body.human_pass), ctx.now()) === 'assistant') return null;
  await requireHuman(ctx, request, body);
  return signLink(ctx.config.turnstile.secret, 'assistant', new Date(ctx.now().getTime() + PASS_MINUTES * 60_000));
}
