// KudiSMS, called straight from the Worker (no Make.com credits). The API key is a Cloudflare secret
// (KUDISMS_API_KEY) and is sent as the `token` field, as KudiSMS asks. Docs: my.kudisms.net/api
//   KUDISMS_SENDER_ID  your approved sender ID (corporate for the corporate route)
//   KUDISMS_ROUTE      "corporate" (default: reaches DND numbers, for codes and alerts) or "bulk"
//                      (promotional sender ID, gateway 2: DND numbers are refunded and not delivered)
const BASE = 'https://my.kudisms.net/api';

// Codes that won't fix themselves on a retry (bad key, sender ID, number or wording).
const PERMANENT = new Set(['009', '100', '101', '103', '104', '105', '106', '107', '111', '114', '185', '188', '300']);
const MEANING = {
  '009': 'Message too long (more than 6 pages)', 100: 'API key (token) is invalid', 101: 'KudiSMS account deactivated',
  103: 'Gateway does not exist', 104: 'Blocked word in the message', 105: 'Sender ID blocked', 106: 'Sender ID does not exist',
  107: 'Invalid phone number', 108: 'Too many recipients', 109: 'Not enough KudiSMS credit', 111: 'Only an approved promotional sender ID is allowed',
  114: 'No package attached to this service', 185: 'No route attached to the package', 187: 'KudiSMS could not process the request',
  188: 'Sender ID not approved', 300: 'Missing parameters', 401: 'KudiSMS could not complete the request',
};

export const kudiConfigured = (env) => Boolean(String(env.KUDISMS_API_KEY || '').trim()) && String(env.SMS_PROVIDER || '').trim().toLowerCase() !== 'make';

// Sent as form fields, which every KudiSMS route accepts (the corporate route isn't documented for JSON).
async function call(env, path, fields) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ token: String(env.KUDISMS_API_KEY).trim(), ...fields })) form.append(k, String(v));
  let res;
  try {
    res = await fetch(BASE + path, { method: 'POST', headers: { Accept: 'application/json' }, body: form });
  } catch (err) {
    throw Object.assign(new Error(`KudiSMS unreachable: ${err.message}`), { permanent: false });
  }
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* not JSON: shown in the error below */ }
  const code = String(data.error_code ?? (res.ok ? '' : res.status));
  if (data.status === 'success' || code === '000') return data;
  // Say exactly what KudiSMS answered, so Admin → Messages shows the real reason.
  const said = data.msg || text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'empty reply';
  const why = MEANING[code] ? `${MEANING[code]} (${said})` : `HTTP ${res.status}: ${said}`;
  throw Object.assign(new Error(`KudiSMS ${code || res.status}: ${why}`), { permanent: PERMANENT.has(code), code });
}

// One SMS to one Nigerian number (+2348031234567 → 2348031234567). Returns KudiSMS's id and cost.
// `route: 'bulk'` (marketing announcements) always uses the promotional route and sender ID.
export async function sendSms(env, phone, message, { route = null } = {}) {
  const recipients = String(phone).replace(/^\+/, '');
  const bulk = route === 'bulk' || String(env.KUDISMS_ROUTE || 'corporate').trim().toLowerCase() === 'bulk';
  const senderID = String((route === 'bulk' && env.KUDISMS_PROMO_SENDER_ID) || env.KUDISMS_SENDER_ID || 'TrustGap').trim();
  const data = await call(env, bulk ? '/sms' : '/corporate', bulk ? { senderID, recipients, message, gateway: '2' } : { senderID, recipients, message });
  const ref = Array.isArray(data.data) ? data.data[0] : data.data;
  return { providerRef: ref ? String(ref).split('|').pop() : null, cost: data.cost ?? null, balance: findBalance(data), reply: data };
}

// KudiSMS's replies carry the balance under different names ("balance", "current_balance",
// "user_balance", inside "data"…), or only in the message text. Find it wherever it is.
export function findBalance(data) {
  const num = (v) => (v != null && v !== '' && /\d/.test(String(v)) && !/[a-z]{3,}/i.test(String(v).replace(/ngn|naira/gi, '')) ? String(v).trim() : null);
  const queue = [data];
  let loose = null;
  while (queue.length) {
    const o = queue.shift();
    if (!o || typeof o !== 'object') continue;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object') { queue.push(v); continue; }
      if (/^(current_|available_|user_|account_)?balance$/i.test(k) && num(v)) return num(v);
      if (!loose && /balance/i.test(k) && !/initial/i.test(k) && num(v)) loose = num(v);
    }
  }
  if (loose) return loose;
  const text = String(data?.msg ?? data?.message ?? '').trim();
  // The balance reply carries only status, error_code and msg: the amount is the msg itself.
  if (/^(₦|ngn|n)?\s*-?[\d,]+(\.\d+)?\s*(ngn|naira)?$/i.test(text)) return text.replace(/^(₦|ngn|n)\s*/i, '').replace(/\s*(ngn|naira)$/i, '');
  const m = /(?:balance|credit|wallet)[^\d]*([\d,]+(?:\.\d+)?)/i.exec(text) || /₦\s*([\d,]+(?:\.\d+)?)/.exec(text);
  return m ? m[1] : null;
}

// The account's remaining credit, for Admin → Messages.
export async function balance(env) {
  const data = await call(env, '/balance', {});
  const raw = findBalance(data);
  return { balance: raw, amount: raw == null ? null : Number(String(raw).replace(/[^\d.]/g, '')), fields: raw == null ? Object.keys(data).join(', ') : null, said: raw == null ? String(data.msg ?? '').slice(0, 160) : null };
}
