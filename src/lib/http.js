export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what = 'Not found') => new UserError(what, 404);

export function corsHeaders(env, request) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export const redirect = (url) => new Response(null, { status: 302, headers: { Location: url } });

export const html = (body, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

// Minimal router: add(method, '/api/deals/:token', handler). Handlers get (req, params).
export class Router {
  constructor() {
    this.routes = [];
  }
  add(method, pattern, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    this.routes.push({ method, re, keys, handler });
  }
  get(p, h) { this.add('GET', p, h); }
  post(p, h) { this.add('POST', p, h); }
  match(method, path) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = path.match(r.re);
      if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  }
}

// The largest request the API reads: 4 item photos (600 KB each, a third bigger as text) and the
// deal details fit easily. Anything bigger is refused before it is read, so nobody can tie the
// Worker up with huge uploads.
export const MAX_BODY_BYTES = 6 * 1024 * 1024;
export const tooLarge = () => new UserError('That’s too much to send at once. Try smaller or fewer photos.', 413);

export async function readBody(request) {
  const type = request.headers.get('Content-Type') || '';
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) throw tooLarge();
  if (type.includes('application/json')) {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) throw tooLarge();
    try { return JSON.parse(text || '{}') ?? {}; } catch { return {}; }
  }
  if (type.includes('form')) return Object.fromEntries(await request.formData());
  return {};
}
