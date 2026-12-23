import { Router, json, corsHeaders, readBody, UserError, MAX_BODY_BYTES, tooLarge } from './lib/http.js';
import { createContext } from './context.js';
import { createNotifier } from './providers/notify/make.js';
import { loadConfig } from './config.js';
import { enforceLimits, floodGuard } from './lib/limits.js';
import { publicRoutes } from './routes/public.js';
import { sellerRoutes } from './routes/seller.js';
import { adminRoutes, riderRoutes } from './routes/admin.js';
import { teamRoutes } from './routes/team.js';
import { runJobs } from './core/jobs.js';
import { syncSheets } from './providers/sheets.js';
import { ensureSchema } from './lib/migrate.js';

const MINIMAL_CONTEXT = new Set(['/api/health', '/api/admin/login', '/api/admin/health']);
function minimalContext(env, execCtx) {
  let config = null;
  try { config = loadConfig(env); } catch { /* reported by the health check */ }
  const ctx = { env, config, now: env.__clock || (() => new Date()), waitUntil: (p) => (execCtx?.waitUntil ? execCtx.waitUntil(p) : p) };
  // SMS only (the admin login code): needs no payment or courier setting, so it works when those are broken.
  if (config) ctx.notify = createNotifier(ctx);
  return ctx;
}

const router = new Router();
publicRoutes(router);
sellerRoutes(router);
riderRoutes(router);
adminRoutes(router);
teamRoutes(router);

export default {
  async fetch(request, env, execCtx) {
    const cors = corsHeaders(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      const url = new URL(request.url);
      // Collapse repeated slashes so "…workers.dev//api/…" still finds its route.
      const match = router.match(request.method, url.pathname.replace(/\/{2,}/g, '/'));
      if (!match) throw new UserError('Not found', 404);
      // Webhooks from the payment and delivery partners are never turned away here.
      if (!url.pathname.startsWith('/webhooks/')) await floodGuard(env, request);
      if (url.pathname !== '/api/health') await ensureSchema(env); // creates/updates tables on first use
      // The health check and admin login/health build a minimal context, so they still work (and can
      // report the problem) when a provider setting is broken.
      const ctx = MINIMAL_CONTEXT.has(url.pathname) ? minimalContext(env, execCtx) : createContext(env, execCtx);
      await enforceLimits(ctx, request, request.method, url.pathname.replace(/\/{2,}/g, '/'));
      if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) throw tooLarge();
      // Signed webhooks are checked against the exact bytes that were sent.
      const raw = request.method === 'POST' && url.pathname.startsWith('/webhooks/') ? await request.clone().text() : null;
      const body = request.method === 'POST' ? await readBody(request) : {};
      const out = await match.handler({ ctx, request, params: match.params, body, url, raw });
      res = out instanceof Response ? out : json(out ?? { ok: true });
    } catch (err) {
      if (err instanceof UserError) {
        res = json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, err.status);
      } else {
        // A short reference to find the full error in Cloudflare → the Worker → Logs. In test mode the
        // cause is also shown on the page, so setup problems are easy to spot.
        const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
        console.error(`[error ${ref}]`, err);
        res = json({
          error: `Something went wrong on our side. Your money is safe. Please try again in a moment. (Ref ${ref})`,
          ...(env.TEST_MODE !== 'false' ? { detail: String(err?.message || err) } : {}),
        }, 500);
      }
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    res.headers.set('X-Content-Type-Options', 'nosniff');
    // The API's own pages (e.g. the test checkout) and data are never framed or leak a referrer.
    res.headers.set('X-Frame-Options', 'DENY');
    res.headers.set('Referrer-Policy', 'no-referrer');
    res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (!res.headers.has('Content-Security-Policy')) {
      res.headers.set('Content-Security-Policy', (res.headers.get('Content-Type') || '').includes('text/html')
        // Forms may post here and land back on the website (the test checkout returns to tracking).
        ? `default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self' ${String(env.SITE_URL || 'http://localhost:8080').replace(/\/$/, '')}; frame-ancestors 'none'; base-uri 'none'`
        : "default-src 'none'; frame-ancestors 'none'");
    }
    return res;
  },

  // Cron trigger (wrangler.toml): timers every 5 minutes, Google Sheets copy every 15.
  async scheduled(event, env, execCtx) {
    await ensureSchema(env);
    const ctx = createContext(env, execCtx);
    await runJobs(ctx);
    if (new Date(event.scheduledTime).getUTCMinutes() % 15 === 0) {
      try {
        await syncSheets(ctx);
      } catch (err) {
        console.error('sheets sync failed', err);
      }
    }
  },
};
