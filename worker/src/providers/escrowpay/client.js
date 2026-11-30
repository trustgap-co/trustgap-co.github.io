// EscrowPay Merchant API client (https://production-business-api.escrowpay.app/api/v1), written from
// EscrowPay's public OpenAPI document ("EscrowPay Merchant API" 0.1.0). Test and live keys use the same
// host; the key decides (test or live: see keyKind). Responses come as { message, data }.
//
// The key is a Cloudflare secret: ESCROWPAY_API_KEY. It is never sent to the browser.
// Response shapes are read defensively (several possible field names), because the public document
// types the request bodies but not every response. Check them in the sandbox before going live.
import { hmacHex, safeEqual } from '../../lib/crypto.js';

export const ESCROWPAY_BASE = 'https://production-business-api.escrowpay.app/api/v1';

// A list from EscrowPay ({ items: […] }, or a named array such as { banks: […] }).
export const list = (data) => (Array.isArray(data) ? data : pick(data, 'items', 'banks', 'results', 'data', 'records', 'funding_records') || []);

// First present value among several possible paths ("a.b.c").
export function pick(obj, ...paths) {
  for (const path of paths) {
    let v = obj;
    for (const k of path.split('.')) v = v == null ? undefined : v[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

// Which kind of key: EscrowPay's documentation shows ep_test_sk_… / ep_live_sk_…, and its dashboard
// issues sk_test_… / sk_live_…; both are accepted. A publishable key (pk_…) is not a secret key.
export function keyKind(key) {
  const k = String(key || '').trim();
  if (/^(?:ep_)?(?:test_sk|sk_test)_\S+$/.test(k)) return 'test';
  if (/^(?:ep_)?(?:live_sk|sk_live)_\S+$/.test(k)) return 'live';
  if (/^(?:ep_)?(?:pk|test_pk|live_pk)_/.test(k) || /^pk_(?:test|live)_/.test(k)) return 'publishable';
  return 'unknown';
}

export function escrowPayConfigured(env) {
  return Boolean(String(env.ESCROWPAY_API_KEY || '').trim());
}

export function createEscrowPayClient(env) {
  const key = String(env.ESCROWPAY_API_KEY || '').trim();
  if (!key) throw new Error('ESCROWPAY_API_KEY is required when PAYMENT_PROVIDER=escrowpay');
  const isTest = keyKind(key) === 'test';
  const base = String(env.ESCROWPAY_API_BASE || ESCROWPAY_BASE).replace(/\/$/, '');

  // Errors carry `definite` (EscrowPay answered and said no) or not (network error / 5xx: it may or may
  // not have happened, so the same Idempotency-Key is used again on retry).
  async function call(method, path, body, { idempotencyKey } = {}) {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          'X-API-Key': key,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw Object.assign(new Error(`EscrowPay unreachable: ${err.message}`), { definite: false, retryable: true });
    }
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* not JSON: shown in the error */ }
    if (!res.ok) {
      // EscrowPay's errors: { detail: { code, message, data } }; validation errors: { detail: [ { msg } ] }.
      const d = json.detail;
      const code = d && typeof d === 'object' && !Array.isArray(d) ? d.code || null : null;
      const detail = Array.isArray(d) ? d.map((x) => x.msg || JSON.stringify(x)).join('; ') : d && typeof d === 'object' ? d.message || d.code : d;
      const message = String(detail || json.message || json.error || text || res.status).slice(0, 300);
      throw Object.assign(new Error(`EscrowPay ${method} ${path.replace(/\/(PAR|PAC|PAM|TXN|REL|RFD|PAY|CSN)_[^/?]+/g, '/$1_…')} failed (${res.status}): ${message}`), {
        definite: res.status < 500, retryable: res.status >= 500 || res.status === 429, status: res.status,
        code, reason: pick(d, 'data.identity.verification_reason') || null, data: d && typeof d === 'object' ? d.data : undefined,
      });
    }
    return json.data ?? json;
  }

  return {
    isTest,
    call,
    credentialContext: () => call('GET', '/credential-context'),
    banks: () => call('GET', '/banks'),
    resolveAccount: (bankCode, accountNumber) => call('POST', '/bank-accounts/resolve', { bank_code: bankCode, account_number: accountNumber }),
    onboard: (body) => call('POST', '/parties/onboard', body),
    partyByReference: async (ref) => list(await call('GET', `/parties?external_reference=${encodeURIComponent(ref)}&page_size=5`))[0] || null,
    getParty: (id) => call('GET', `/parties/${encodeURIComponent(id)}`),
    createPayoutAccount: (body, idem) => call('POST', '/payout-accounts', body, { idempotencyKey: idem }),
    verifyPayoutAccount: (id) => call('POST', `/payout-accounts/${encodeURIComponent(id)}/verify`),
    createTransaction: (body, idem) => call('POST', '/transactions', body, { idempotencyKey: idem }),
    getTransaction: (id) => call('GET', `/transactions/${encodeURIComponent(id)}`),
    activate: (id, version, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/activate`, { version }, { idempotencyKey: idem }),
    paymentAccount: (id, body, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/payment-accounts`, body, { idempotencyKey: idem }),
    checkoutSession: (id, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/checkout-sessions`, {}, { idempotencyKey: idem }),
    fundingRecords: (id) => call('GET', `/transactions/${encodeURIComponent(id)}/funding-records?page_size=100`),
    release: (id, body, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/releases`, body, { idempotencyKey: idem }),
    refund: (id, body, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/refunds`, body, { idempotencyKey: idem }),
    getRelease: (id) => call('GET', `/releases/${encodeURIComponent(id)}`),
    getRefund: (id) => call('GET', `/refunds/${encodeURIComponent(id)}`),
    releases: (txnId) => call('GET', `/releases?transaction_id=${encodeURIComponent(txnId)}&page_size=100`),
    cancelTransaction: (id, body, idem) => call('POST', `/transactions/${encodeURIComponent(id)}/cancel`, body, { idempotencyKey: idem }),
    wallets: () => call('GET', '/wallets'),
    payout: (walletId, body, idem) => call('POST', `/wallets/${encodeURIComponent(walletId)}/payouts`, body, { idempotencyKey: idem }),
    getPayout: (id) => call('GET', `/payouts/${encodeURIComponent(id)}`),
  };
}

// Why a check failed, in plain words (EscrowPay's verification_reason codes).
const REASONS = {
  data_mismatch: 'the details don’t match the official record',
  not_found: 'no record was found for that number',
  invalid_document: 'that number isn’t valid',
  manual_review_required: 'it needs a manual check. Please contact TrustGap support',
};

// What a verified party's record says (never the raw NIN/BVN: EscrowPay doesn't return it).
function partyDetails(partyId, identity) {
  const d = identity?.verification_details || {};
  return {
    partyId: String(partyId),
    fullName: d.full_name || [d.first_name, d.middle_name, d.last_name].filter(Boolean).join(' ') || '',
    firstName: d.first_name || '',
    middleName: d.middle_name || '',
    lastName: d.last_name || '',
    dob: String(d.date_of_birth || '').slice(0, 10),
    companyName: d.company_name || '',
    companyStatus: d.company_status || '',
    registrationDate: String(d.registration_date || '').slice(0, 10),
  };
}

// A person (NIN or BVN with date of birth) or a CAC-registered business, verified once.
// `input.external_reference` must be the same for the same NIN/BVN/CAC every time (a keyed fingerprint,
// see identity/escrowpay.js): EscrowPay verifies each identity only once ("identity_already_exists"),
// so a second check finds the party made the first time and TrustGap compares the date of birth itself.
export async function onboardParty(client, input) {
  let data;
  try {
    data = await client.onboard(input);
  } catch (err) {
    if (err.code === 'identity_already_exists' && input.external_reference) {
      const found = await client.partyByReference(input.external_reference);
      if (!found?.id) throw Object.assign(new Error('This identity is already verified with TrustGap’s payment partner under another record. Please contact TrustGap support'), { definite: true });
      const party = found.identity ? found : await client.getParty(found.id);
      const known = partyDetails(found.id, party.identity || pick(party, 'identities.0'));
      if (input.date_of_birth && known.dob && known.dob !== input.date_of_birth) {
        throw Object.assign(new Error(REASONS.data_mismatch), { definite: true });
      }
      return { ...known, existing: true };
    }
    if (err.code === 'identity_verification_failed' || err.code === 'identity_requires_review') {
      throw Object.assign(new Error(REASONS[err.reason] || 'the details couldn’t be verified'), { definite: true, reason: err.reason });
    }
    throw err;
  }
  const partyId = pick(data, 'party.id', 'party.party_id', 'party_id', 'id');
  const status = String(pick(data, 'identity.verification_status', 'identity.status') || '').toLowerCase();
  if (/fail|reject|mismatch|invalid|not_found/.test(status)) {
    throw Object.assign(new Error(REASONS[pick(data, 'identity.verification_reason')] || 'the details couldn’t be verified'), { definite: true });
  }
  if (!partyId) throw Object.assign(new Error('EscrowPay verified the identity but returned no party id'), { definite: true, retryable: true });
  return { ...partyDetails(partyId, pick(data, 'identity')), pending: /pending|processing|review/.test(status) };
}

// EscrowPay-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">, five minutes'
// tolerance. During a secret rotation the previous secret also works (ESCROWPAY_WEBHOOK_SECRET_PREVIOUS).
export async function verifyEscrowPaySignature(env, header, raw, nowMs) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 300) return false;
  for (const secret of [env.ESCROWPAY_WEBHOOK_SECRET, env.ESCROWPAY_WEBHOOK_SECRET_PREVIOUS].map((s) => String(s || '').trim()).filter(Boolean)) {
    if (safeEqual(await hmacHex(secret, `${t}.${raw}`), String(parts.v1).toLowerCase())) return true;
  }
  return false;
}
