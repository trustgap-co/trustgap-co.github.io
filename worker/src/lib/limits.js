// Rate limits, counted in D1 so they hold across all of Cloudflare's servers. Each rule allows `max`
// requests per `seconds` from one connection (Cloudflare's CF-Connecting-IP). Requests without that
// header (local development, tests) aren't limited by these rules.
//
// In Nigeria many phones share one address: the mobile networks put thousands of people behind the
// same IP (carrier-grade NAT). So these per-connection limits are only a ceiling against one machine
// flooding TrustGap, set high enough that a busy MTN or Airtel address on launch day isn't blocked.
// The real protection is per person: each phone number gets a few login codes per window and a few
// tries per code (core/sellers.js), there's a daily SMS budget (OTP_DAILY_LIMIT), PIN tries are
// counted per order, and a buyer's ID check per phone number per day.
import { first, run } from './db.js';
import { UserError } from './http.js';

const RULES = [
  { name: 'code', method: 'POST', path: /^\/api\/auth\/(signup|login)$/, max: 120, seconds: 3600 },
  { name: 'verify', method: 'POST', path: /^\/api\/auth\/verify$/, max: 200, seconds: 900 },
  { name: 'staff-login', method: 'POST', path: /^\/api\/(admin|team)\/login$/, max: 20, seconds: 900 },
  { name: 'checkout', method: 'POST', path: /^\/api\/deals\/[^/]+\/(accept|pay)$/, max: 200, seconds: 600 },
  { name: 'report', method: 'POST', path: /^\/api\/(track\/[^/]+\/(dispute|statement)|seller\/orders\/\d+\/(statement|return-problem)|rider\/[^/]+\/statement)$/, max: 100, seconds: 3600 },
  { name: 'stamp', method: 'GET', path: /\/photo-stamp$/, max: 300, seconds: 3600 },
  { name: 'pin', method: 'POST', path: /^\/api\/rider\/[^/]+\/(pin|return-pin)$/, max: 60, seconds: 900 },
  { name: 'check-met', method: 'POST', path: /^\/api\/check\/met$/, max: 100, seconds: 3600 },
  { name: 'buyer-request', method: 'POST', path: /^\/api\/requests$/, max: 60, seconds: 3600 },
  { name: 'leads', method: 'POST', path: /^\/api\/leads$/, max: 60, seconds: 3600 },
  { name: 'assistant', method: 'POST', path: /^\/api\/assistant$/, max: 60, seconds: 3600 },
  { name: 'any-post', method: 'POST', path: /./, max: 1500, seconds: 600 },
];

// One phone or computer on IPv6 gets a whole block of addresses (a /64), so it could switch address
// for every request. Its first four groups name the block, and the limits count the block.
export function connectionKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const groups = head.split(':').filter(Boolean);
  if (ip.includes('::')) {
    const rest = tail.split(':').filter(Boolean);
    while (groups.length + rest.length < 8) groups.push('0');
    groups.push(...rest);
  }
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

// Counts one request against `key`; false once more than `max` happen within `seconds`.
export async function hit(ctx, key, max, seconds) {
  const now = ctx.now();
  const reset = new Date(now.getTime() + seconds * 1000).toISOString();
  const row = await first(ctx.env,
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
     RETURNING count`, key, reset, now.toISOString(), now.toISOString());
  return row.count <= max;
}

// The flood guard: Cloudflare's rate limiting bindings (wrangler.toml [[ratelimits]]), counted in
// memory at each Cloudflare location, so floods are refused before D1 is read or written. Skipped when
// the bindings aren't there (dashboard deploys, local development, tests).
export async function floodGuard(env, request) {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return;
  const key = connectionKey(ip);
  const checks = [env?.FLOOD_ANY];
  if (request.method === 'POST') checks.push(env?.FLOOD_POST);
  for (const limiter of checks) {
    if (!limiter?.limit) continue;
    let ok = true;
    try { ({ success: ok } = await limiter.limit({ key })); } catch (err) { console.error('[flood guard]', err); }
    if (!ok) throw new UserError('Too many requests from this connection. Please wait a minute and try again.', 429);
  }
}

export async function enforceLimits(ctx, request, method, path) {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || !ctx.env?.DB) return;
  for (const rule of RULES) {
    if (rule.method !== method || !rule.path.test(path)) continue;
    if (!(await hit(ctx, `${rule.name}:${connectionKey(ip)}`, rule.max, rule.seconds))) {
      throw new UserError('Too many requests from this connection. Please wait a few minutes and try again.', 429);
    }
  }
}

export const clearOldLimits = (ctx) => run(ctx.env, 'DELETE FROM rate_limits WHERE reset_at < ?', ctx.now().toISOString());
