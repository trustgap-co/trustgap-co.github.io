import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, SELLER, BUYER } from './helpers.js';

// Cloudflare Turnstile (lib/human.js), against a fake siteverify: the token "good" passes once.
const ON = { TURNSTILE_SECRET_KEY: 'test-turnstile-secret', TURNSTILE_SITE_KEY: '1x00000000000000000000AA' };
let realFetch;
let checks;
let down;
beforeEach(() => {
  realFetch = globalThis.fetch;
  checks = [];
  down = false;
  const used = new Set();
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(typeof url === 'string' ? url : url.url);
    if (u.hostname !== 'challenges.cloudflare.com') return realFetch(url, init);
    if (down) throw new TypeError('fetch failed');
    const form = init.body;
    const token = form.get('response');
    checks.push({ secret: form.get('secret'), token, ip: form.get('remoteip') });
    const success = token === 'good' && !used.has(token + checks.length) && form.get('secret') === ON.TURNSTILE_SECRET_KEY;
    return new Response(JSON.stringify({ success, 'error-codes': success ? [] : ['invalid-input-response'] }), { headers: { 'Content-Type': 'application/json' } });
  };
});
afterEach(() => (globalThis.fetch = realFetch));

test('off until the secret is set: no site key in /api/config and no token needed', async () => {
  const t = boot({ TURNSTILE_SITE_KEY: ON.TURNSTILE_SITE_KEY });
  assert.equal((await t.get('/api/config')).data.turnstile_site_key, null);
  assert.equal((await t.post('/api/auth/signup', SELLER)).status, 200);
  assert.equal(checks.length, 0);
});

test('login codes need a checked token; the site key is published once it is on', async () => {
  const t = boot(ON);
  assert.equal((await t.get('/api/config')).data.turnstile_site_key, ON.TURNSTILE_SITE_KEY);
  const none = await t.post('/api/auth/signup', SELLER);
  assert.equal(none.status, 403);
  assert.equal(none.data.code, 'human_check');
  const bad = await t.post('/api/auth/signup', { ...SELLER, human_token: 'bot' });
  assert.equal(bad.status, 403);
  assert.equal(await t.one('SELECT COUNT(*) AS n FROM sellers').then((r) => r.n), 0);
  const ok = await t.call('POST', '/api/auth/signup', { ...SELLER, human_token: 'good' }, null, { 'CF-Connecting-IP': '102.89.1.2' });
  assert.equal(ok.status, 200);
  assert.deepEqual(checks.at(-1), { secret: ON.TURNSTILE_SECRET_KEY, token: 'good', ip: '102.89.1.2' });
  assert.equal((await t.post('/api/auth/login', { phone: SELLER.phone })).status, 403);
  const again = await t.post('/api/auth/login', { phone: SELLER.phone, human_token: 'good' });
  assert.equal(again.status, 200, JSON.stringify(again.data));
  // Typing the code in needs no second check.
  assert.equal((await t.post('/api/auth/verify', { phone: SELLER.phone, code: again.data.dev_code })).status, 200);
});

test('checkout payment and buyer requests need it too', async () => {
  const t = boot({ ...ON, BUYER_REQUESTS: 'on' });
  const token = await onboardSeller(t, { ...SELLER, human_token: 'good' });
  const deal = await createDeal(t, token);
  const accept = await t.post(`/api/deals/${deal.token}/accept`, { penalty_acknowledged: true, terms_accepted: true });
  const total = (await t.get(`/api/deals/${deal.token}`)).data.deal.price.total;
  const pay = { ...BUYER, checkout_id: accept.data.checkout_id, expected_total: total };
  assert.equal((await t.post(`/api/deals/${deal.token}/pay`, pay)).data.code, 'human_check');
  assert.equal((await t.post(`/api/deals/${deal.token}/pay`, { ...pay, human_token: 'good' })).status, 200);
  assert.equal((await t.post('/api/requests', { item_hint: 'Shoes' })).data.code, 'human_check');
});

test('if Cloudflare’s checker can’t be reached, people are let through', async () => {
  const t = boot(ON);
  down = true;
  assert.equal((await t.post('/api/auth/signup', { ...SELLER, human_token: 'anything' })).status, 200);
});

test('the assistant: a checked first message gives a pass for the rest of the chat', async () => {
  const t = boot({ ...ON, ANTHROPIC_API_KEY: 'sk-ant-test' });
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(typeof url === 'string' ? url : url.url);
    if (u.hostname !== 'api.anthropic.com') return prev(url, init);
    return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'Hello.' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'Content-Type': 'application/json' } });
  };
  const messages = [{ role: 'user', content: 'Hi' }];
  assert.equal((await t.post('/api/assistant', { messages })).data.code, 'human_check');
  const first = await t.post('/api/assistant', { messages, human_token: 'good' });
  assert.equal(first.status, 200);
  assert.ok(first.data.human_pass);
  const n = checks.length;
  const next = await t.post('/api/assistant', { messages, human_pass: first.data.human_pass });
  assert.equal(next.status, 200);
  assert.equal(checks.length, n, 'no second check while the pass is valid');
  assert.equal((await t.post('/api/assistant', { messages, human_pass: 'assistant.9999999999.forged' })).data.code, 'human_check');
  t.clock.offsetMs += 31 * 60_000;
  assert.equal((await t.post('/api/assistant', { messages, human_pass: first.data.human_pass })).data.code, 'human_check');
});

test('the flood guard turns a flood away before the database, and never blocks webhooks', async () => {
  const counts = new Map();
  const limiter = (limit) => ({ limit: async ({ key }) => { const n = (counts.get(limit + key) || 0) + 1; counts.set(limit + key, n); return { success: n <= limit }; } });
  const t = boot({ FLOOD_POST: limiter(3), FLOOD_ANY: limiter(100) });
  const ip = { 'CF-Connecting-IP': '2c0f:f5c0:1:2:aaaa::1' };
  for (let i = 0; i < 3; i++) assert.notEqual((await t.call('POST', '/api/check/met', { url: 'x' }, null, ip)).status, 429);
  const before = await t.one('SELECT COUNT(*) AS n FROM rate_limits').then((r) => r.n);
  // Another address in the same IPv6 /64 counts as the same phone.
  const blocked = await t.call('POST', '/api/check/met', { url: 'x' }, null, { 'CF-Connecting-IP': '2c0f:f5c0:1:2:bbbb::9' });
  assert.equal(blocked.status, 429);
  assert.equal(await t.one('SELECT COUNT(*) AS n FROM rate_limits').then((r) => r.n), before, 'no D1 write for a refused request');
  assert.equal((await t.call('GET', '/api/config', null, null, ip)).status, 200, 'reading still works');
  assert.notEqual((await t.call('POST', '/webhooks/flutterwave', {}, null, ip)).status, 429);
  // Without the bindings (dashboard deploys), nothing changes.
  assert.notEqual((await boot().call('POST', '/api/check/met', { url: 'x' }, null, ip)).status, 429);
});
