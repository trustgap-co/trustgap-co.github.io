import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { boot, SELLER, adminLogin } from './helpers.js';
import { createContext } from '../src/context.js';

// Emails through Resend, every one as HTML in TrustGap's colours; SMS still go to KudiSMS.
let realFetch;
let calls;
beforeEach(() => {
  realFetch = globalThis.fetch;
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null });
    if (String(url).startsWith('https://api.resend.com/')) return new Response(JSON.stringify({ id: `re_${calls.length}` }), { status: 200 });
    if (String(url).includes('kudisms')) return new Response(JSON.stringify({ status: 'success', error_code: '000', data: '1|x', balance: '5000' }), { status: 200 });
    return new Response('{}', { status: 200 });
  };
});
afterEach(() => (globalThis.fetch = realFetch));
const ENV = { RESEND_API_KEY: 're_test_123', EMAIL_FROM: 'TrustGap <hello@trustgap.test>', EMAIL_REPLY_TO: 'support@trustgap.test' };
// A Worker with its database ready (tables are made on the first request).
const ready = async (env) => { const t = boot(env); await t.get('/api/config'); calls.length = 0; return t; };
// Sends one message and waits until its delivery has finished.
async function sendNow(t, msg) {
  const pending = [];
  const ctx = createContext(t.env, { waitUntil: (p) => pending.push(p) });
  await ctx.notify.send(msg);
  await Promise.all(pending);
}
const resendCalls = () => calls.filter((c) => c.url.startsWith('https://api.resend.com/'));

test('the seller welcome email goes through Resend as the founder’s HTML email, with a text version', async () => {
  const t = boot(ENV);
  const s = await t.post('/api/auth/signup', SELLER);
  await t.post('/api/auth/verify', { phone: SELLER.phone, code: s.data.dev_code });
  const welcome = resendCalls().find((c) => /Welcome to TrustGap/.test(c.body.subject));
  assert.ok(welcome, JSON.stringify(resendCalls().map((c) => c.body.subject)));
  assert.equal(welcome.headers.get('Authorization'), 'Bearer re_test_123');
  assert.match(welcome.headers.get('Idempotency-Key'), /^tg-outbox-\d+$/);
  assert.deepEqual(welcome.body.to, [SELLER.email]);
  assert.equal(welcome.body.from, 'TrustGap <hello@trustgap.test>');
  assert.equal(welcome.body.reply_to, 'support@trustgap.test');
  assert.match(welcome.body.html, /#0B1B3D/, 'TrustGap navy');
  assert.match(welcome.body.html, /assets\/images\/brand\/email-shield\.png/, 'the TrustGap shield');
  assert.match(welcome.body.html, /Tubalcain M\./);
  assert.match(welcome.body.text, /Welcome to TrustGap/);
  const row = await t.one("SELECT * FROM outbox WHERE event = 'seller_welcome_email'");
  assert.equal(row.status, 'sent');
  assert.match(row.email_ref, /^re_/);
});

test('every other email becomes a branded HTML email: links clickable, the main one a button', async () => {
  const t = await ready(ENV);
  await sendNow(t, { event: 'order_update', email: 'buyer@example.com', phone: '+2348091234567', emailSubject: 'Your order TG-ABC123',
    sms: 'TrustGap: order TG-ABC123 is on its way. Track: https://site.test/track.html?t=abc&x=1' });
  const [mail] = resendCalls();
  assert.equal(mail.body.subject, 'Your order TG-ABC123');
  assert.match(mail.body.html, /<h1[^>]*>Your order TG-ABC123<\/h1>/);
  assert.match(mail.body.html, /href="https:\/\/site\.test\/track\.html\?t=abc&amp;x=1"/);
  assert.match(mail.body.html, />Open your order</);
  assert.match(mail.body.html, /#0B1B3D/);
  assert.equal(mail.body.text, 'order TG-ABC123 is on its way. Track: https://site.test/track.html?t=abc&x=1', 'no “TrustGap:” prefix in the email');
  assert.deepEqual(mail.body.tags, [{ name: 'event', value: 'order_update' }]);
});

test('HTML in a message is escaped, never injected', async () => {
  const t = await ready(ENV);
  await sendNow(t, { event: 'x', email: 'a@example.com', emailSubject: 'Hi <b>', sms: 'Item: <script>alert(1)</script>' });
  const [mail] = resendCalls();
  assert.ok(!mail.body.html.includes('<script>'));
  assert.match(mail.body.html, /&lt;script&gt;/);
});

test('a refused email (unverified domain) is not retried for ever; a Resend outage is', async () => {
  const t = await ready(ENV);
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'The trustgap.test domain is not verified.' }), { status: 403 });
  await sendNow(t, { event: 'x', email: 'a@example.com', sms: 'hello' });
  let row = await t.one('SELECT * FROM outbox ORDER BY id DESC LIMIT 1');
  assert.deepEqual([row.status, row.attempts], ['failed', 5]);
  assert.match(row.last_error, /not verified/);
  globalThis.fetch = async () => new Response('{}', { status: 503 });
  await sendNow(t, { event: 'y', email: 'b@example.com', sms: 'hello' });
  row = await t.one('SELECT * FROM outbox ORDER BY id DESC LIMIT 1');
  assert.deepEqual([row.status, row.attempts], ['failed', 1]);
});

test('without Resend, emails still go to Make.com (now with the branded HTML)', async () => {
  const t = await ready({ MAKE_WEBHOOK_URL: 'https://hook.make.test/x' });
  await sendNow(t, { event: 'x', email: 'a@example.com', phone: '+2348091234567', sms: 'TrustGap: hello https://site.test/track.html?t=1' });
  const make = calls.find((c) => c.url.startsWith('https://hook.make.test'));
  assert.ok(make);
  assert.match(make.body.email_html, /Open your order/);
  assert.equal(resendCalls().length, 0);
});

test('admin health warns when Resend has no verified sender address', async () => {
  const t = boot({ RESEND_API_KEY: 're_x' });
  const token = await adminLogin(t);
  const h = (await t.get('/api/admin/health', token)).data;
  assert.ok(JSON.stringify(h).includes('EMAIL_FROM isn’t'), JSON.stringify(h).slice(0, 400));
});
