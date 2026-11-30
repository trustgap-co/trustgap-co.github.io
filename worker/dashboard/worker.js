// TrustGap Worker: GENERATED FILE, do not edit by hand.
// Built from worker/src/ with `npm run dashboard-files`. Paste ALL of it into
// Cloudflare → Workers & Pages → trustgap-api → Edit code, replacing what is there, then Deploy.
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all2) => {
  for (var name in all2)
    __defProp(target, name, { get: all2[name], enumerable: true });
};

// src/lib/http.js
function corsHeaders(env, request) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}
async function readBody(request) {
  const type = request.headers.get("Content-Type") || "";
  if (type.includes("application/json")) return request.json().catch(() => ({}));
  if (type.includes("form")) return Object.fromEntries(await request.formData());
  return {};
}
var UserError, notFound, json, redirect, html, Router;
var init_http = __esm({
  "src/lib/http.js"() {
    UserError = class extends Error {
      static {
        __name(this, "UserError");
      }
      constructor(message, status = 400) {
        super(message);
        this.status = status;
      }
    };
    notFound = /* @__PURE__ */ __name((what = "Not found") => new UserError(what, 404), "notFound");
    __name(corsHeaders, "corsHeaders");
    json = /* @__PURE__ */ __name((data, status = 200) => new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
    }), "json");
    redirect = /* @__PURE__ */ __name((url) => new Response(null, { status: 302, headers: { Location: url } }), "redirect");
    html = /* @__PURE__ */ __name((body, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }), "html");
    Router = class {
      static {
        __name(this, "Router");
      }
      constructor() {
        this.routes = [];
      }
      add(method, pattern, handler) {
        const keys = [];
        const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "$");
        this.routes.push({ method, re, keys, handler });
      }
      get(p2, h) {
        this.add("GET", p2, h);
      }
      post(p2, h) {
        this.add("POST", p2, h);
      }
      match(method, path) {
        for (const r of this.routes) {
          if (r.method !== method) continue;
          const m = path.match(r.re);
          if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
        }
        return null;
      }
    };
    __name(readBody, "readBody");
  }
});

// src/lib/db.js
function insertStmt(env, table, row) {
  const keys = Object.keys(row);
  return stmt(env, `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, ...keys.map((k) => row[k]));
}
async function insert(env, table, row) {
  return (await insertStmt(env, table, row).run()).meta.last_row_id;
}
function updateStmt(env, table, id, fields) {
  const keys = Object.keys(fields);
  return stmt(env, `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...keys.map((k) => fields[k]), id);
}
function guardedInsert(env, table, row, guard) {
  const keys = Object.keys(row);
  return stmt(env, `INSERT INTO ${table} (${keys.join(", ")}) SELECT ${keys.map(() => "?").join(", ")} WHERE ${guard}`, ...keys.map((k) => row[k]));
}
var norm, stmt, first, all, run, update;
var init_db = __esm({
  "src/lib/db.js"() {
    norm = /* @__PURE__ */ __name((v) => v === void 0 ? null : typeof v === "boolean" ? Number(v) : v, "norm");
    stmt = /* @__PURE__ */ __name((env, sql, ...args) => env.DB.prepare(sql).bind(...args.map(norm)), "stmt");
    first = /* @__PURE__ */ __name((env, sql, ...args) => stmt(env, sql, ...args).first(), "first");
    all = /* @__PURE__ */ __name(async (env, sql, ...args) => (await stmt(env, sql, ...args).all()).results, "all");
    run = /* @__PURE__ */ __name((env, sql, ...args) => stmt(env, sql, ...args).run(), "run");
    __name(insertStmt, "insertStmt");
    __name(insert, "insert");
    __name(updateStmt, "updateStmt");
    update = /* @__PURE__ */ __name((env, table, id, fields) => updateStmt(env, table, id, fields).run(), "update");
    __name(guardedInsert, "guardedInsert");
  }
});

// src/lib/crypto.js
function randomDigits(n) {
  const bytes = crypto.getRandomValues(new Uint32Array(n));
  return Array.from(bytes, (b) => b % 10).join("");
}
function humanRef(prefix, length = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return `${prefix}-${Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("")}`;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function hmac(secret, message) {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message)));
}
async function hmacHex(secret, message) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  a = String(a);
  b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
async function signLink(secret, data, expiresAt) {
  const body = `${data}.${Math.floor(expiresAt.getTime() / 1e3)}`;
  return `${body}.${await hmac(secret, "link:" + body)}`;
}
async function verifyLink(secret, token, now) {
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const [data, exp, sig] = parts;
  if (!safeEqual(sig, await hmac(secret, `link:${data}.${exp}`))) return null;
  if (Number(exp) * 1e3 < now.getTime()) return null;
  return data;
}
async function aesKey(secret) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("trustgap-encryption:" + secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(plaintext, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(String(plaintext)));
  return `${b64url(iv)}.${b64url(data)}`;
}
async function decrypt(payload, secret) {
  const [iv, data] = String(payload).split(".").map(fromB64url);
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(secret), data));
}
async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return b64url(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ROUNDS }, key, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ROUNDS}$${b64url(salt)}$${await pbkdf2(password, salt)}`;
}
async function checkPassword(password, stored) {
  const [scheme, rounds, salt, hash] = String(stored || "").split("$");
  if (scheme !== "pbkdf2" || Number(rounds) !== PBKDF2_ROUNDS) return false;
  return safeEqual(await pbkdf2(String(password), fromB64url(salt)), hash);
}
var enc, dec, b64url, fromB64url, randomToken, REF_ALPHABET, PBKDF2_ROUNDS;
var init_crypto = __esm({
  "src/lib/crypto.js"() {
    enc = new TextEncoder();
    dec = new TextDecoder();
    b64url = /* @__PURE__ */ __name((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), "b64url");
    fromB64url = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)), "fromB64url");
    randomToken = /* @__PURE__ */ __name((bytes = 18) => b64url(crypto.getRandomValues(new Uint8Array(bytes))), "randomToken");
    __name(randomDigits, "randomDigits");
    REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    __name(humanRef, "humanRef");
    __name(sha256Hex, "sha256Hex");
    __name(hmacKey, "hmacKey");
    __name(hmac, "hmac");
    __name(hmacHex, "hmacHex");
    __name(safeEqual, "safeEqual");
    __name(signLink, "signLink");
    __name(verifyLink, "verifyLink");
    __name(aesKey, "aesKey");
    __name(encrypt, "encrypt");
    __name(decrypt, "decrypt");
    PBKDF2_ROUNDS = 1e5;
    __name(pbkdf2, "pbkdf2");
    __name(hashPassword, "hashPassword");
    __name(checkPassword, "checkPassword");
  }
});

// src/core/common.js
var common_exports = {};
__export(common_exports, {
  BUYER_DISPUTE_CATEGORIES: () => BUYER_DISPUTE_CATEGORIES,
  CASE_UPDATE_HOURS: () => CASE_UPDATE_HOURS,
  CONDITIONS: () => CONDITIONS,
  DISPUTE_CATEGORIES: () => DISPUTE_CATEGORIES,
  EXPIRY_OPTIONS: () => EXPIRY_OPTIONS,
  HELD_STATUSES: () => HELD_STATUSES,
  HOUR: () => HOUR,
  INSPECTION_OPTIONS: () => INSPECTION_OPTIONS,
  UserError: () => UserError,
  addHours: () => addHours,
  caseRef: () => caseRef,
  caseUpdateBy: () => caseUpdateBy,
  eventStmt: () => eventStmt,
  fmtDate: () => fmtDate,
  getDeal: () => getDeal,
  getOrder: () => getOrder,
  getSeller: () => getSeller,
  identityOk: () => identityOk,
  iso: () => iso,
  ledgerRow: () => ledgerRow,
  logEvent: () => logEvent,
  normalisePhone: () => normalisePhone,
  payUrl: () => payUrl,
  releaseView: () => releaseView,
  requireLength: () => requireLength,
  sandboxName: () => sandboxName,
  settlesAt: () => settlesAt,
  str: () => str,
  trackUrl: () => trackUrl,
  transition: () => transition,
  validEmail: () => validEmail
});
function requireLength(value, label, min, max) {
  const v = str(value);
  if (v.length < min) throw new UserError(`${label} is too short.`);
  if (v.length > max) throw new UserError(`${label} is too long (max ${max} characters).`);
  return v;
}
function normalisePhone(input) {
  const digits = str(input).replace(/[^\d+]/g, "");
  const m = digits.match(/^(?:\+?234|0)([789][01]\d{8})$/);
  if (m) return "+234" + m[1];
  throw new UserError("Enter a valid Nigerian phone number, e.g. 0803 123 4567.");
}
function validEmail(input) {
  const email = str(input).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new UserError("Enter a valid email address.");
  return email;
}
function settlesAt(ctx, paidAt) {
  if (!ctx.config.settlementHours) return new Date(paidAt);
  const t = new Date(new Date(paidAt).getTime() + ctx.config.settlementHours * HOUR);
  const day = new Date(t.getTime() + HOUR).getUTCDay();
  if (day === 6) return new Date(t.getTime() + 48 * HOUR);
  if (day === 0) return new Date(t.getTime() + 24 * HOUR);
  return t;
}
async function transition(ctx, orderId, from, fields, followUps = () => []) {
  const nonce = randomToken(12);
  const set = { ...fields, last_transition: nonce };
  const keys = Object.keys(set);
  const cas = stmt(
    ctx.env,
    `UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ? AND status IN (${from.map(() => "?").join(", ")})`,
    ...keys.map((k) => set[k]),
    orderId,
    ...from
  );
  const guard = `EXISTS (SELECT 1 FROM orders WHERE id = ${Number(orderId)} AND last_transition = '${nonce}')`;
  const helpers = {
    guard,
    insert: /* @__PURE__ */ __name((table, row) => guardedInsert(ctx.env, table, row, guard), "insert"),
    event: /* @__PURE__ */ __name((actor, type, detail) => guardedInsert(ctx.env, "order_events", { order_id: orderId, actor, type, detail: detailText(detail), created_at: iso(ctx.now()) }, guard), "event"),
    sql: /* @__PURE__ */ __name((sql, ...args) => stmt(ctx.env, `${sql} AND ${guard}`, ...args), "sql")
  };
  const results = await ctx.env.DB.batch([cas, ...followUps(helpers)]);
  return results[0].meta.changes === 1;
}
function releaseView(order, { dispute = null, activeReturn: activeReturn2 = null } = {}) {
  const held = order.status === "disputed" || dispute && ["open", "awaiting_return"].includes(dispute.status) || Boolean(activeReturn2);
  if (["completed"].includes(order.status)) return { state: "released", at: order.closed_at };
  if (["refunded", "duplicate_refunded"].includes(order.status)) return { state: "refunded", at: order.closed_at };
  if (held) return { state: "held", expected_at: null };
  if (order.status === "delivered" && order.inspection_ends_at) return { state: "counting", expected_at: order.inspection_ends_at, started_at: order.delivered_at };
  if (["paid", "shipping"].includes(order.status)) return { state: "after_delivery", expected_at: null };
  return { state: "none", expected_at: null };
}
function fmtDate(d) {
  return new Date(d).toLocaleString("en-NG", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  });
}
function identityOk(config, s) {
  if (!s?.identity_verified_at) return false;
  return config?.identityProvider !== "escrowpay" || Boolean(s.escrow_party_id);
}
var CONDITIONS, EXPIRY_OPTIONS, BUYER_DISPUTE_CATEGORIES, DISPUTE_CATEGORIES, HELD_STATUSES, HOUR, iso, addHours, str, getSeller, getDeal, getOrder, trackUrl, payUrl, CASE_UPDATE_HOURS, caseRef, caseUpdateBy, detailText, eventStmt, logEvent, ledgerRow, INSPECTION_OPTIONS, sandboxName;
var init_common = __esm({
  "src/core/common.js"() {
    init_db();
    init_http();
    init_crypto();
    CONDITIONS = ["Brand new (sealed)", "Brand new (open box)", "Used - like new", "Used - good condition", "Used - fair condition"];
    EXPIRY_OPTIONS = [1, 6, 24, 72];
    BUYER_DISPUTE_CATEGORIES = {
      not_delivered: "Item not delivered",
      wrong_item: "Wrong item sent",
      damaged: "Item damaged",
      not_as_described: "Not as described",
      counterfeit: "Item is fake",
      changed_mind: "I changed my mind",
      other: "Something else"
    };
    DISPUTE_CATEGORIES = {
      ...BUYER_DISPUTE_CATEGORIES,
      refused_at_door: "Refused at the door",
      returned_by_courier: "Returned by the courier",
      not_shipped: "Seller did not ship in time",
      seller_issue: "Raised by seller",
      returned_item_problem: "Returned item isn\u2019t what was delivered"
    };
    HELD_STATUSES = ["paid", "shipping", "delivered", "disputed"];
    HOUR = 36e5;
    iso = /* @__PURE__ */ __name((d) => d.toISOString(), "iso");
    addHours = /* @__PURE__ */ __name((d, h) => new Date(d.getTime() + h * HOUR), "addHours");
    str = /* @__PURE__ */ __name((v) => String(v ?? "").trim(), "str");
    __name(requireLength, "requireLength");
    __name(normalisePhone, "normalisePhone");
    __name(validEmail, "validEmail");
    getSeller = /* @__PURE__ */ __name((ctx, id) => first(ctx.env, "SELECT * FROM sellers WHERE id = ?", id), "getSeller");
    getDeal = /* @__PURE__ */ __name((ctx, id) => first(ctx.env, "SELECT * FROM deals WHERE id = ?", id), "getDeal");
    getOrder = /* @__PURE__ */ __name((ctx, id) => first(ctx.env, "SELECT * FROM orders WHERE id = ?", id), "getOrder");
    trackUrl = /* @__PURE__ */ __name((ctx, order) => `${ctx.config.siteUrl}/track.html?t=${order.buyer_token}`, "trackUrl");
    payUrl = /* @__PURE__ */ __name((ctx, deal) => `${ctx.config.siteUrl}/pay.html?d=${deal.token}`, "payUrl");
    CASE_UPDATE_HOURS = 24;
    caseRef = /* @__PURE__ */ __name((order, dispute) => `${order.ref}-C${dispute.id}`, "caseRef");
    caseUpdateBy = /* @__PURE__ */ __name((dispute) => new Date(new Date(dispute.created_at).getTime() + CASE_UPDATE_HOURS * 36e5), "caseUpdateBy");
    detailText = /* @__PURE__ */ __name((d) => d == null ? null : typeof d === "string" ? d : JSON.stringify(d), "detailText");
    eventStmt = /* @__PURE__ */ __name((ctx, orderId, actor, type, detail = null) => insertStmt(ctx.env, "order_events", { order_id: orderId, actor, type, detail: detailText(detail), created_at: iso(ctx.now()) }), "eventStmt");
    logEvent = /* @__PURE__ */ __name((ctx, ...args) => eventStmt(ctx, ...args).run(), "logEvent");
    ledgerRow = /* @__PURE__ */ __name((ctx, orderId, kind, amount, counterparty, status, notBefore = null) => ({
      order_id: orderId,
      kind,
      amount,
      counterparty,
      status,
      not_before: notBefore,
      created_at: iso(ctx.now())
    }), "ledgerRow");
    __name(settlesAt, "settlesAt");
    __name(transition, "transition");
    INSPECTION_OPTIONS = [12, 24, 48, 72];
    __name(releaseView, "releaseView");
    __name(fmtDate, "fmtDate");
    __name(identityOk, "identityOk");
    sandboxName = /* @__PURE__ */ __name((ctx, name) => Boolean(ctx.identity?.simulatedNames) && /^SIMULATED\b/i.test(String(name || "").trim()), "sandboxName");
  }
});

// src/index.js
init_http();

// src/config.js
function loadConfig(env) {
  const num = /* @__PURE__ */ __name((v, d) => v === void 0 || v === "" ? d : Number(v), "num");
  const choice = /* @__PURE__ */ __name((v, d) => String(v ?? "").trim().toLowerCase() || d, "choice");
  const range = /* @__PURE__ */ __name((v, d) => {
    const m = String(v ?? "").match(/^\s*(\d+)\s*-\s*(\d+)\s*$/);
    return m ? [Number(m[1]), Number(m[2])] : d;
  }, "range");
  const testMode = env.TEST_MODE !== "false";
  const escrowPay = choice(env.PAYMENT_PROVIDER, "mock") === "escrowpay";
  if (!env.APP_SECRET && !testMode) throw new Error("APP_SECRET must be set when TEST_MODE is false");
  return {
    testMode,
    appSecret: env.APP_SECRET || "dev-only-insecure-secret",
    adminPassword: env.ADMIN_PASSWORD || (testMode ? "admin" : ""),
    siteUrl: String(env.SITE_URL || "http://localhost:8080").replace(/\/$/, ""),
    apiUrl: String(env.API_URL || "http://localhost:8787").replace(/\/$/, ""),
    // Logo on Flutterwave's checkout page: a public square PNG/JPG. Defaults to the website's icon.
    checkoutLogoUrl: String(env.CHECKOUT_LOGO_URL || "").trim() || `${String(env.SITE_URL || "http://localhost:8080").replace(/\/$/, "")}/assets/favicon.png`,
    paymentProvider: choice(env.PAYMENT_PROVIDER, "mock"),
    logisticsProvider: choice(env.LOGISTICS_PROVIDER, "manual"),
    // With EscrowPay, sellers (and buyers) are verified by EscrowPay itself: it holds the money only for
    // people it has verified, so IDENTITY_PROVIDER follows the payment provider.
    identityProvider: escrowPay ? "escrowpay" : choice(env.IDENTITY_PROVIDER, "mock"),
    // Buyers verify once (NIN or BVN with date of birth) before their first payment. EscrowPay requires it.
    // BUYER_VERIFICATION = true tries it with the simulator in test mode.
    buyerVerification: escrowPay || String(env.BUYER_VERIFICATION || "").trim().toLowerCase() === "true",
    // Card checkout (Flutterwave or the simulator). EscrowPay takes bank transfers only.
    cardPayments: !escrowPay,
    requireSellerId: env.REQUIRE_SELLER_ID !== "false",
    // TrustGap fee: FEE_PERCENT of the price up to FEE_TIER_NAIRA, FEE_PERCENT_ABOVE on the rest,
    // with a minimum and a cap (a cap of 0 means no cap). 1.5% to ₦200,000, then 1%, at most ₦15,000.
    fee: {
      percent: num(env.FEE_PERCENT, 1.5),
      tierKobo: num(env.FEE_TIER_NAIRA, 2e5) * 100,
      percentAbove: num(env.FEE_PERCENT_ABOVE, 1),
      minKobo: num(env.FEE_MIN_NAIRA, 100) * 100,
      maxKobo: num(env.FEE_CAP_NAIRA, 15e3) * 100
    },
    // Delivery is TrustGap's own service, priced as the courier's cost plus a handling margin
    // (DELIVERY_MARGIN_PERCENT, at most DELIVERY_MARGIN_CAP_NAIRA). Not added to your own riders'
    // prices (LOGISTICS_PROVIDER=manual), which you set directly.
    deliveryMargin: {
      percent: num(env.DELIVERY_MARGIN_PERCENT, 15),
      capKobo: num(env.DELIVERY_MARGIN_CAP_NAIRA, 2e3) * 100
    },
    // Dispute fee, paid by whoever TrustGap finds at fault: DISPUTE_FEE_PERCENT of the item price,
    // between DISPUTE_FEE_MIN_NAIRA and DISPUTE_FEE_NAIRA. DISPUTE_FEE_NAIRA = 0 switches it off.
    disputeFee: {
      maxKobo: num(env.DISPUTE_FEE_NAIRA, 15e3) * 100,
      percent: num(env.DISPUTE_FEE_PERCENT, 4),
      minKobo: num(env.DISPUTE_FEE_MIN_NAIRA, 1e3) * 100
    },
    // Flutterwave: 2% capped at ₦2,000, plus a ₦57.79 transfer (₦53.75 + 7.5% VAT, worst case).
    // EscrowPay: 1.5% (1.25% above ₦250,000, so 1.5% is the worst case) with no cap, plus ₦150 per
    // transaction and ₦70 for the payout (₦40 up to ₦50,000): ₦220.
    processing: {
      percent: num(env.PROCESSING_PERCENT, escrowPay ? 1.5 : 2),
      capKobo: num(env.PROCESSING_CAP_NAIRA, escrowPay ? 0 : 2e3) * 100,
      // 0 = no cap
      payoutFeeKobo: Math.round(num(env.PAYOUT_FEE_NAIRA, escrowPay ? 220 : 57.79) * 100)
    },
    // Flutterwave settles collections into the wallet T+1, so seller payouts wait this long after payment.
    // EscrowPay holds the buyer's money at the bank from the moment it arrives, so there is no wait.
    settlementHours: num(env.SETTLEMENT_HOURS, escrowPay ? 0 : 24),
    maxTransferAttempts: 3,
    maxIdentityAttempts: 3,
    // Largest deal a seller can create themselves; above it they contact support, and the admin can
    // raise the limit for that seller (Admin → Sellers).
    maxDealKobo: num(env.MAX_DEAL_NAIRA, 1e6) * 100,
    // The item price must be at least this many times the delivery fee, so a buyer who refuses a
    // correct item has paid enough to cover both delivery trips. 0 turns the rule off.
    minPriceDeliveryMultiple: num(env.MIN_PRICE_DELIVERY_MULTIPLE, 2),
    // Delivery prices used when LOGISTICS_PROVIDER=manual (your own riders). With Fez, the price
    // comes from Fez's /order/cost for the buyer's state instead.
    manualDelivery: {
      sameStateKobo: num(env.DELIVERY_SAME_STATE_NAIRA, 3e3) * 100,
      otherStateKobo: num(env.DELIVERY_OTHER_STATE_NAIRA, 6e3) * 100,
      vatPercent: num(env.DELIVERY_VAT_PERCENT, 7.5)
    },
    // Early-access code: removes the TrustGap fee from one deal per seller account and one order per
    // buyer phone number, until the end date (inclusive, Lagos time) or until it has been used
    // PROMO_MAX_USES times. Leave PROMO_CODE empty to switch the offer off.
    promo: {
      code: String(env.PROMO_CODE ?? "EARLYGAP").trim().toUpperCase(),
      endsAt: env.PROMO_ENDS === "" ? null : /* @__PURE__ */ new Date(`${env.PROMO_ENDS || "2027-01-31"}T23:59:59+01:00`),
      maxUses: num(env.PROMO_MAX_USES, 1e3)
    },
    // The default inspection window on a new link; the seller can choose 12 hours to 3 days.
    inspectionHours: [12, 24, 48, 72].includes(num(env.INSPECTION_HOURS, 24)) ? num(env.INSPECTION_HOURS, 24) : 24,
    // Referrals (core/referrals.js). REFERRALS = "off" switches the programme off.
    referrals: {
      on: String(env.REFERRALS || "on").trim().toLowerCase() !== "off",
      welcomeDeals: num(env.REFERRAL_WELCOME_DEALS, 2),
      rewardDeals: num(env.REFERRAL_REWARD_DEALS, 1),
      minOrderKobo: num(env.REFERRAL_MIN_ORDER_NAIRA, 1e4) * 100,
      monthlyCap: num(env.REFERRAL_MONTHLY_CAP, 10),
      creditDays: num(env.REFERRAL_CREDIT_DAYS, 90),
      ambassadorAt: num(env.REFERRAL_AMBASSADOR_AT, 5)
    },
    // Delivery estimates (lib/eta.js), from the courier's timelines: same state 24-48 hours after pickup
    // (up to 72 for remote areas), another state 3-7 working days. ETA_BUSY_UNTIL (YYYY-MM-DD) shows a
    // "busy season, allow a little longer" note until that day (Fez's Ember season ends 31 Jan 2027).
    eta: {
      sameStateHours: range(env.ETA_SAME_STATE_HOURS, [24, 48]),
      sameStateRemoteHours: num(env.ETA_SAME_STATE_REMOTE_HOURS, 72),
      otherStateWorkingDays: range(env.ETA_OTHER_STATE_WORKING_DAYS, [3, 7]),
      busyUntil: env.ETA_BUSY_UNTIL === "" ? null : /* @__PURE__ */ new Date(`${env.ETA_BUSY_UNTIL || "2027-01-31"}T23:59:59+01:00`)
    },
    // Customer relations members may decide disputes only on orders up to this (the Customer Relations
    // Admin and the admin decide any). Dispute alerts go to ADMIN_ALERT_PHONE and the CR Admin.
    teamDisputeCapKobo: num(env.TEAM_DISPUTE_CAP_NAIRA, 2e5) * 100,
    adminAlertPhone: String(env.ADMIN_ALERT_PHONE || "").trim(),
    paymentTimeoutMinutes: num(env.PAYMENT_TIMEOUT_MINUTES, 60),
    // Pay by bank transfer: a temporary account number for each order (Flutterwave dynamic virtual
    // accounts). On by default with the simulator; with Flutterwave, set PAY_BY_TRANSFER = true once
    // Flutterwave has confirmed virtual accounts are on for your account.
    payByTransfer: escrowPay || (String(env.PAY_BY_TRANSFER ?? "").trim() === "" ? choice(env.PAYMENT_PROVIDER, "mock") === "mock" : String(env.PAY_BY_TRANSFER).trim().toLowerCase() === "true"),
    // What Flutterwave's checkout offers buyers ("card", "card, ussd", …). Empty = everything on the
    // account. Defaults to card only when pay by bank transfer is on.
    checkoutPaymentOptions: (() => {
      const set = String(env.CHECKOUT_PAYMENT_OPTIONS ?? "").trim().toLowerCase();
      if (set === "all") return null;
      if (set) return set;
      const transfer = String(env.PAY_BY_TRANSFER ?? "").trim() === "" ? choice(env.PAYMENT_PROVIDER, "mock") === "mock" : String(env.PAY_BY_TRANSFER).trim().toLowerCase() === "true";
      return transfer ? "card" : null;
    })(),
    // Announcements: texts and emails sent per timer run (Cloudflare's free plan allows ~50 outside
    // calls per run), and the rough price of one SMS page, for the cost estimate.
    announcePerRun: Math.min(Math.max(num(env.ANNOUNCE_PER_RUN, 20), 1), 200),
    smsPriceNaira: num(env.SMS_PRICE_NAIRA, 5),
    // EscrowPay's pay-in account numbers last 30 minutes, so TrustGap's countdown can't be longer.
    transferMinutes: Math.min(Math.max(num(env.TRANSFER_ACCOUNT_MINUTES, escrowPay ? 30 : 60), 15), escrowPay ? 30 : 24 * 60),
    // The name Flutterwave puts on the account (its "narration"); banks show it before the buyer sends.
    // Days after dispatch before an unconfirmed delivery goes to the team as "not received".
    deliveryOverdueDays: Math.min(Math.max(num(env.DELIVERY_OVERDUE_DAYS, 7), 2), 30),
    // What one live NIN or BVN check costs TrustGap at EscrowPay (a ledger cost).
    idCheckFeeKobo: Math.round(num(env.ID_CHECK_FEE_NAIRA, 80) * 100),
    transferAccountName: String(env.TRANSFER_ACCOUNT_NAME || "TrustGap").trim().slice(0, 50),
    pinMaxAttempts: 5,
    otp: { ttlMinutes: 10, maxAttempts: 5, maxPerWindow: 3, windowMinutes: 15 },
    // Most login/sign-up code SMS sent in a day, across everyone: a cap on SMS spending if abused.
    otpDailyLimit: num(env.OTP_DAILY_LIMIT, 300),
    sessionDays: 30,
    riderLinkDays: 14,
    // How long the buyer has to hand a returned item to the courier before TrustGap staff step in.
    returnPickupDays: num(env.RETURN_PICKUP_DAYS, 3)
  };
}
__name(loadConfig, "loadConfig");

// src/providers/payments/mock.js
init_db();

// src/providers/payments/banks.js
var NIGERIAN_BANKS = [
  { code: "044", name: "Access Bank" },
  { code: "023", name: "Citibank Nigeria" },
  { code: "050", name: "Ecobank Nigeria" },
  { code: "070", name: "Fidelity Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "214", name: "First City Monument Bank" },
  { code: "058", name: "Guaranty Trust Bank" },
  { code: "030", name: "Heritage Bank" },
  { code: "082", name: "Keystone Bank" },
  { code: "50211", name: "Kuda Microfinance Bank" },
  { code: "50515", name: "Moniepoint Microfinance Bank" },
  { code: "999992", name: "OPay" },
  { code: "999991", name: "PalmPay" },
  { code: "076", name: "Polaris Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "032", name: "Union Bank of Nigeria" },
  { code: "033", name: "United Bank for Africa" },
  { code: "215", name: "Unity Bank" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" }
];
var NIP_CODES = {
  "044": "000014",
  "023": "000009",
  "050": "000010",
  "070": "000007",
  "011": "000016",
  "214": "000003",
  "058": "000013",
  "030": "000020",
  "082": "000002",
  "50211": "090267",
  "50515": "090405",
  "999992": "100004",
  "999991": "100033",
  "076": "000008",
  "221": "000012",
  "232": "000001",
  "032": "000018",
  "033": "000004",
  "215": "000011",
  "035": "000017",
  "057": "000015"
};

// src/providers/payments/mock.js
var MOCK_ACCOUNTS = {
  "0000000001": "ADEBAYO OLUWASEUN JOHN",
  "0000000002": "CHIOMA NGOZI OKAFOR",
  "0000000003": "MUSA IBRAHIM BELLO",
  "0000000004": "FUNMILAYO GRACE ADEYEMI",
  "0000000005": "EMEKA PETER NWOSU",
  "0000000009": "ADEBAYO STORES LTD"
  // a business account (for a seller verified as RC 1234567)
};
var MOCK_LOCKED = "Payments are set to TrustGap\u2019s simulator (PAYMENT_PROVIDER = mock) but TEST_MODE is false. Set TEST_MODE = true to test with the simulator, or PAYMENT_PROVIDER = flutterwave to take real payments.";
function createMockPayments(ctx) {
  const { env, config } = ctx;
  const blocked = config.testMode ? null : MOCK_LOCKED;
  const guard = /* @__PURE__ */ __name(() => {
    if (blocked) throw Object.assign(new Error(blocked), { definite: false, locked: true });
  }, "guard");
  return {
    name: "mock",
    isTest: true,
    blocked,
    async listBanks() {
      return NIGERIAN_BANKS;
    },
    async resolveAccount({ accountNumber }) {
      guard();
      const accountName = MOCK_ACCOUNTS[accountNumber];
      if (!accountName) throw new Error("Account not found. In test mode use one of the test account numbers.");
      return { accountName };
    },
    async createCheckout({ order }) {
      guard();
      await run(env, "DELETE FROM mock_transactions WHERE tx_ref = ?", order.tx_ref);
      await insert(env, "mock_transactions", {
        tx_ref: order.tx_ref,
        amount: order.amount,
        status: "pending",
        created_at: ctx.now().toISOString()
      });
      return { url: `${config.apiUrl}/mock/pay/${encodeURIComponent(order.tx_ref)}` };
    },
    // A pretend account number. The test page (/mock/transfer/<ref>) plays the buyer's bank,
    // including sending the wrong amount.
    async createTransferAccount({ order, txRef }) {
      guard();
      await run(env, "DELETE FROM mock_transactions WHERE tx_ref = ?", txRef);
      await insert(env, "mock_transactions", { tx_ref: txRef, amount: order.amount, status: "pending", created_at: ctx.now().toISOString() });
      return { bankName: "Test Bank (simulator)", accountNumber: "99" + String(order.id).padStart(8, "0").slice(-8), accountName: `${config.transferAccountName} (test)`, providerRef: "mock-va-" + txRef, expiresAt: null };
    },
    async setMockTransfer(txRef, amount) {
      guard();
      await run(env, "UPDATE mock_transactions SET status = 'successful', amount = ? WHERE tx_ref = ?", amount, txRef);
    },
    async verify(txRef) {
      guard();
      const tx = await first(env, "SELECT * FROM mock_transactions WHERE tx_ref = ?", txRef);
      if (!tx) return { status: "not_found" };
      return { status: tx.status, amount: tx.amount, currency: "NGN", providerTxId: "mock-" + txRef };
    },
    async setMockStatus(txRef, status) {
      guard();
      await run(env, "UPDATE mock_transactions SET status = ? WHERE tx_ref = ?", status, txRef);
    },
    async parseWebhook() {
      return null;
    },
    async verifyTransfer() {
      guard();
      return { status: "success" };
    },
    async transfer({ reference }) {
      guard();
      return { status: "success", providerRef: "mock-transfer-" + reference };
    }
  };
}
__name(createMockPayments, "createMockPayments");

// src/providers/payments/flutterwave.js
init_crypto();
function createFlutterwavePayments(ctx) {
  const { env, config } = ctx;
  const secretKey = String(env.FLW_SECRET_KEY || "").trim();
  if (!secretKey) throw new Error("FLW_SECRET_KEY is required when PAYMENT_PROVIDER=flutterwave");
  const isTest = secretKey.startsWith("FLWSECK_TEST");
  const blocked = isTest ? null : !secretKey.startsWith("FLWSECK-") ? "FLW_SECRET_KEY doesn\u2019t look like a Flutterwave v3 secret key (it should start with FLWSECK_TEST- or FLWSECK-). Copy it from Flutterwave \u2192 Settings \u2192 API keys." : String(env.ALLOW_LIVE_PAYMENTS).trim() !== "true" ? "A live Flutterwave key is set, but live payments are locked. Use your test key (FLWSECK_TEST-\u2026) or, only once holding customer money is approved, set ALLOW_LIVE_PAYMENTS = true." : null;
  const apiBase = env.FLW_API_BASE || "https://api.flutterwave.com/v3";
  async function call2(method, path, body) {
    if (blocked) throw Object.assign(new Error(blocked), { definite: false, locked: true });
    let res;
    try {
      res = await fetch(apiBase + path, {
        method,
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : void 0
      });
    } catch (err) {
      throw Object.assign(new Error(`Flutterwave unreachable: ${err.message}`), { definite: false });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === "error") {
      const message = data.message || String(res.status);
      throw Object.assign(new Error(`Flutterwave ${method} ${path} failed: ${message}`), {
        definite: res.status < 500,
        duplicate: /already exist|duplicate/i.test(message)
      });
    }
    return data.data;
  }
  __name(call2, "call");
  return {
    name: "flutterwave",
    isTest,
    blocked,
    async listBanks() {
      try {
        const data = await call2("GET", "/banks/NG");
        return data.map((b) => ({ code: b.code, name: b.name })).sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        return NIGERIAN_BANKS;
      }
    },
    // Errors here are shown to the person as they are, so they're written in plain words.
    async resolveAccount({ bankCode, accountNumber }) {
      try {
        const data = await call2("POST", "/accounts/resolve", { account_number: accountNumber, account_bank: bankCode });
        return { accountName: data.account_name };
      } catch (err) {
        if (err.locked) throw err;
        if (err.definite === false) {
          throw new Error("We couldn\u2019t reach the bank to check this account just now. Please try again in a minute.");
        }
        console.warn("account resolve refused", bankCode, err.message);
        throw new Error("We couldn\u2019t find that account number at that bank. Check both and try again." + (isTest ? " (Flutterwave test mode only recognises its test accounts, e.g. Access Bank 0690000032.)" : ""));
      }
    },
    async createCheckout({ order, title, buyerOrder = false }) {
      const data = await call2("POST", "/payments", {
        tx_ref: order.tx_ref,
        amount: order.amount / 100,
        currency: "NGN",
        redirect_url: `${config.apiUrl}/api/payments/callback`,
        customer: { email: order.buyer_email, phonenumber: order.buyer_phone, name: order.buyer_name },
        // Branding on Flutterwave's checkout page. The Flutterwave account belongs to Tubalcain Ads
        // Enterprise; this shows TrustGap's name and logo to buyers instead. (No "escrow" wording.)
        customizations: {
          title: "TrustGap",
          description: `${title} \xB7 Payment secured under TrustGap deal rules`.slice(0, 150),
          logo: config.checkoutLogoUrl
        },
        meta: { order_ref: order.ref },
        session_duration: config.paymentTimeoutMinutes,
        // With TrustGap's own bank transfer on, a buyer's checkout is for cards only: Flutterwave's
        // own transfer tab shows the account holder's registered name, not TrustGap.
        ...buyerOrder && config.checkoutPaymentOptions ? { payment_options: config.checkoutPaymentOptions } : {},
        max_retry_attempt: 3
      });
      return { url: data.link };
    },
    // A temporary (dynamic) account number for one payment of exactly this amount. Flutterwave
    // reports money sent to it as a charge with this tx_ref, confirmed below like any payment.
    async createTransferAccount({ order, txRef }) {
      const [firstname, ...rest] = String(order.buyer_name || "").trim().split(/\s+/);
      const data = await call2("POST", "/virtual-account-numbers", {
        email: order.buyer_email,
        amount: order.amount / 100,
        currency: "NGN",
        tx_ref: txRef,
        is_permanent: false,
        narration: config.transferAccountName,
        firstname,
        lastname: rest.join(" ") || firstname,
        phonenumber: String(order.buyer_phone || "").replace(/^\+234/, "0")
      });
      const expires = data.expiry_date ? new Date(String(data.expiry_date).replace(" ", "T")) : null;
      return {
        bankName: data.bank_name || null,
        accountNumber: data.account_number ? String(data.account_number) : null,
        accountName: data.account_name || null,
        providerRef: data.flw_ref || data.order_ref || null,
        expiresAt: expires && !Number.isNaN(expires.getTime()) ? expires : null
      };
    },
    async verify(txRef) {
      try {
        const data = await call2("GET", `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`);
        return {
          status: data.status === "successful" ? "successful" : data.status === "failed" ? "failed" : "pending",
          amount: Math.round(Number(data.amount) * 100),
          currency: data.currency,
          providerTxId: String(data.id)
        };
      } catch {
        return { status: "not_found" };
      }
    },
    // Tells the Worker what to re-check. The webhook body itself is never trusted: payments and
    // transfers are always confirmed with Flutterwave's API before anything changes.
    async parseWebhook(request, body) {
      const hash = env.FLW_WEBHOOK_HASH;
      if (!hash || !safeEqual(request.headers.get("verif-hash") || "", hash)) return null;
      const event = String(body?.event || body?.["event.type"] || "");
      const data = body?.data || {};
      if (event.startsWith("transfer") || !data.tx_ref && data.account_number !== void 0) {
        return data.reference ? { kind: "transfer", reference: data.reference, providerRef: String(data.id || "") } : null;
      }
      return data.tx_ref ? { kind: "charge", txRef: data.tx_ref } : null;
    },
    async verifyTransfer({ providerRef }) {
      if (!providerRef) return { status: "pending" };
      try {
        const data = await call2("GET", `/transfers/${encodeURIComponent(providerRef)}`);
        const st = String(data.status).toUpperCase();
        return {
          status: st === "SUCCESSFUL" ? "success" : st === "FAILED" ? "failed" : "pending",
          reason: data.complete_message,
          providerRef: String(data.id)
        };
      } catch {
        return { status: "pending" };
      }
    },
    async transfer({ amount, bankCode, accountNumber, narration, reference }) {
      const data = await call2("POST", "/transfers", {
        account_bank: bankCode,
        account_number: accountNumber,
        amount: amount / 100,
        currency: "NGN",
        debit_currency: "NGN",
        narration,
        reference
      });
      return { status: "submitted", providerRef: String(data.id) };
    }
  };
}
__name(createFlutterwavePayments, "createFlutterwavePayments");

// src/providers/payments/escrowpay.js
init_db();

// src/providers/escrowpay/client.js
init_crypto();
var ESCROWPAY_BASE = "https://production-business-api.escrowpay.app/api/v1";
var list = /* @__PURE__ */ __name((data) => Array.isArray(data) ? data : pick(data, "items", "banks", "results", "data", "records", "funding_records") || [], "list");
function pick(obj, ...paths) {
  for (const path of paths) {
    let v = obj;
    for (const k of path.split(".")) v = v == null ? void 0 : v[k];
    if (v !== void 0 && v !== null && v !== "") return v;
  }
  return void 0;
}
__name(pick, "pick");
function keyKind(key) {
  const k = String(key || "").trim();
  if (/^(?:ep_)?(?:test_sk|sk_test)_\S+$/.test(k)) return "test";
  if (/^(?:ep_)?(?:live_sk|sk_live)_\S+$/.test(k)) return "live";
  if (/^(?:ep_)?(?:pk|test_pk|live_pk)_/.test(k) || /^pk_(?:test|live)_/.test(k)) return "publishable";
  return "unknown";
}
__name(keyKind, "keyKind");
function createEscrowPayClient(env) {
  const key = String(env.ESCROWPAY_API_KEY || "").trim();
  if (!key) throw new Error("ESCROWPAY_API_KEY is required when PAYMENT_PROVIDER=escrowpay");
  const isTest = keyKind(key) === "test";
  const base = String(env.ESCROWPAY_API_BASE || ESCROWPAY_BASE).replace(/\/$/, "");
  async function call2(method, path, body, { idempotencyKey } = {}) {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          "X-API-Key": key,
          Accept: "application/json",
          ...body ? { "Content-Type": "application/json" } : {},
          ...idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}
        },
        body: body ? JSON.stringify(body) : void 0
      });
    } catch (err) {
      throw Object.assign(new Error(`EscrowPay unreachable: ${err.message}`), { definite: false, retryable: true });
    }
    const text = await res.text();
    let json2 = {};
    try {
      json2 = JSON.parse(text);
    } catch {
    }
    if (!res.ok) {
      const d = json2.detail;
      const code = d && typeof d === "object" && !Array.isArray(d) ? d.code || null : null;
      const detail = Array.isArray(d) ? d.map((x) => x.msg || JSON.stringify(x)).join("; ") : d && typeof d === "object" ? d.message || d.code : d;
      const message = String(detail || json2.message || json2.error || text || res.status).slice(0, 300);
      throw Object.assign(new Error(`EscrowPay ${method} ${path.replace(/\/(PAR|PAC|PAM|TXN|REL|RFD|PAY|CSN)_[^/?]+/g, "/$1_\u2026")} failed (${res.status}): ${message}`), {
        definite: res.status < 500,
        retryable: res.status >= 500 || res.status === 429,
        status: res.status,
        code,
        reason: pick(d, "data.identity.verification_reason") || null,
        data: d && typeof d === "object" ? d.data : void 0
      });
    }
    return json2.data ?? json2;
  }
  __name(call2, "call");
  return {
    isTest,
    call: call2,
    credentialContext: /* @__PURE__ */ __name(() => call2("GET", "/credential-context"), "credentialContext"),
    banks: /* @__PURE__ */ __name(() => call2("GET", "/banks"), "banks"),
    resolveAccount: /* @__PURE__ */ __name((bankCode, accountNumber) => call2("POST", "/bank-accounts/resolve", { bank_code: bankCode, account_number: accountNumber }), "resolveAccount"),
    onboard: /* @__PURE__ */ __name((body) => call2("POST", "/parties/onboard", body), "onboard"),
    partyByReference: /* @__PURE__ */ __name(async (ref) => list(await call2("GET", `/parties?external_reference=${encodeURIComponent(ref)}&page_size=5`))[0] || null, "partyByReference"),
    getParty: /* @__PURE__ */ __name((id) => call2("GET", `/parties/${encodeURIComponent(id)}`), "getParty"),
    createPayoutAccount: /* @__PURE__ */ __name((body, idem) => call2("POST", "/payout-accounts", body, { idempotencyKey: idem }), "createPayoutAccount"),
    verifyPayoutAccount: /* @__PURE__ */ __name((id) => call2("POST", `/payout-accounts/${encodeURIComponent(id)}/verify`), "verifyPayoutAccount"),
    createTransaction: /* @__PURE__ */ __name((body, idem) => call2("POST", "/transactions", body, { idempotencyKey: idem }), "createTransaction"),
    getTransaction: /* @__PURE__ */ __name((id) => call2("GET", `/transactions/${encodeURIComponent(id)}`), "getTransaction"),
    activate: /* @__PURE__ */ __name((id, version, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/activate`, { version }, { idempotencyKey: idem }), "activate"),
    paymentAccount: /* @__PURE__ */ __name((id, body, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/payment-accounts`, body, { idempotencyKey: idem }), "paymentAccount"),
    checkoutSession: /* @__PURE__ */ __name((id, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/checkout-sessions`, {}, { idempotencyKey: idem }), "checkoutSession"),
    fundingRecords: /* @__PURE__ */ __name((id) => call2("GET", `/transactions/${encodeURIComponent(id)}/funding-records?page_size=100`), "fundingRecords"),
    release: /* @__PURE__ */ __name((id, body, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/releases`, body, { idempotencyKey: idem }), "release"),
    refund: /* @__PURE__ */ __name((id, body, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/refunds`, body, { idempotencyKey: idem }), "refund"),
    getRelease: /* @__PURE__ */ __name((id) => call2("GET", `/releases/${encodeURIComponent(id)}`), "getRelease"),
    getRefund: /* @__PURE__ */ __name((id) => call2("GET", `/refunds/${encodeURIComponent(id)}`), "getRefund"),
    releases: /* @__PURE__ */ __name((txnId) => call2("GET", `/releases?transaction_id=${encodeURIComponent(txnId)}&page_size=100`), "releases"),
    cancelTransaction: /* @__PURE__ */ __name((id, body, idem) => call2("POST", `/transactions/${encodeURIComponent(id)}/cancel`, body, { idempotencyKey: idem }), "cancelTransaction"),
    wallets: /* @__PURE__ */ __name(() => call2("GET", "/wallets"), "wallets"),
    payout: /* @__PURE__ */ __name((walletId, body, idem) => call2("POST", `/wallets/${encodeURIComponent(walletId)}/payouts`, body, { idempotencyKey: idem }), "payout"),
    getPayout: /* @__PURE__ */ __name((id) => call2("GET", `/payouts/${encodeURIComponent(id)}`), "getPayout")
  };
}
__name(createEscrowPayClient, "createEscrowPayClient");
var REASONS = {
  data_mismatch: "the details don\u2019t match the official record",
  not_found: "no record was found for that number",
  invalid_document: "that number isn\u2019t valid",
  manual_review_required: "it needs a manual check. Please contact TrustGap support"
};
function partyDetails(partyId, identity) {
  const d = identity?.verification_details || {};
  return {
    partyId: String(partyId),
    fullName: d.full_name || [d.first_name, d.middle_name, d.last_name].filter(Boolean).join(" ") || "",
    firstName: d.first_name || "",
    middleName: d.middle_name || "",
    lastName: d.last_name || "",
    dob: String(d.date_of_birth || "").slice(0, 10),
    companyName: d.company_name || "",
    companyStatus: d.company_status || "",
    registrationDate: String(d.registration_date || "").slice(0, 10)
  };
}
__name(partyDetails, "partyDetails");
async function onboardParty(client, input) {
  let data;
  try {
    data = await client.onboard(input);
  } catch (err) {
    if (err.code === "identity_already_exists" && input.external_reference) {
      const found = await client.partyByReference(input.external_reference);
      if (!found?.id) throw Object.assign(new Error("This identity is already verified with TrustGap\u2019s payment partner under another record. Please contact TrustGap support"), { definite: true });
      const party = found.identity ? found : await client.getParty(found.id);
      const known = partyDetails(found.id, party.identity || pick(party, "identities.0"));
      if (input.date_of_birth && known.dob && known.dob !== input.date_of_birth) {
        throw Object.assign(new Error(REASONS.data_mismatch), { definite: true });
      }
      return { ...known, existing: true };
    }
    if (err.code === "identity_verification_failed" || err.code === "identity_requires_review") {
      throw Object.assign(new Error(REASONS[err.reason] || "the details couldn\u2019t be verified"), { definite: true, reason: err.reason });
    }
    throw err;
  }
  const partyId = pick(data, "party.id", "party.party_id", "party_id", "id");
  const status = String(pick(data, "identity.verification_status", "identity.status") || "").toLowerCase();
  if (/fail|reject|mismatch|invalid|not_found/.test(status)) {
    throw Object.assign(new Error(REASONS[pick(data, "identity.verification_reason")] || "the details couldn\u2019t be verified"), { definite: true });
  }
  if (!partyId) throw Object.assign(new Error("EscrowPay verified the identity but returned no party id"), { definite: true, retryable: true });
  return { ...partyDetails(partyId, pick(data, "identity")), pending: /pending|processing|review/.test(status) };
}
__name(onboardParty, "onboardParty");
async function verifyEscrowPaySignature(env, header, raw, nowMs) {
  const parts = Object.fromEntries(String(header || "").split(",").map((p2) => p2.trim().split("=")).filter((p2) => p2.length === 2));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(nowMs / 1e3 - t) > 300) return false;
  for (const secret of [env.ESCROWPAY_WEBHOOK_SECRET, env.ESCROWPAY_WEBHOOK_SECRET_PREVIOUS].map((s) => String(s || "").trim()).filter(Boolean)) {
    if (safeEqual(await hmacHex(secret, `${t}.${raw}`), String(parts.v1).toLowerCase())) return true;
  }
  return false;
}
__name(verifyEscrowPaySignature, "verifyEscrowPaySignature");

// src/providers/payments/escrowpay.js
var FUNDED = /* @__PURE__ */ new Set(["verified", "succeeded", "successful", "success", "completed", "complete", "confirmed", "settled", "received", "credited", "funded", "held", "in_escrow"]);
var FAILED = /* @__PURE__ */ new Set(["failed", "reversed", "cancelled", "canceled", "rejected", "declined", "expired", "returned"]);
var DONE = /* @__PURE__ */ new Set(["completed", "complete", "succeeded", "successful", "success", "paid", "settled", "processed"]);
var NOT_PAID = /* @__PURE__ */ new Set([...FAILED, "requires_action"]);
var lower = /* @__PURE__ */ __name((v) => String(v || "").trim().toLowerCase(), "lower");
var minor = /* @__PURE__ */ __name((v) => v === void 0 || v === null || v === "" ? null : Math.round(Number(v)), "minor");
var BANK_CACHE = /* @__PURE__ */ Symbol.for("trustgap.escrowpay.banks");
var WALLET_CACHE = /* @__PURE__ */ Symbol.for("trustgap.escrowpay.wallet");
var idemKey = /* @__PURE__ */ __name((...parts) => `trustgap-${parts.join("-")}`.slice(0, 255), "idemKey");
function debtCharge(owed) {
  let charge = Math.ceil((owed + 15e3) / 0.985 / 100) * 100;
  while (charge - escrowPayFee(charge) < owed) charge += 100;
  return charge;
}
__name(debtCharge, "debtCharge");
function escrowPayBankCode(code, banks) {
  const listed = /* @__PURE__ */ __name((c) => banks.some((b) => b.code === c), "listed");
  if (listed(code)) return code;
  return NIP_CODES[code] && listed(NIP_CODES[code]) ? NIP_CODES[code] : null;
}
__name(escrowPayBankCode, "escrowPayBankCode");
async function sellerPayoutAccount(ctx, client, seller) {
  if (!seller.escrow_party_id) {
    throw Object.assign(new Error("This seller hasn\u2019t been verified with TrustGap\u2019s payment partner yet. They need to verify their identity again in Settings."), { definite: true, seller: true });
  }
  if (seller.escrow_payout_account_id && seller.escrow_payout_account_for === `${seller.payout_bank_code}:${seller.payout_account_number}`) {
    return seller.escrow_payout_account_id;
  }
  if (!seller.payout_verified_at) throw Object.assign(new Error("This seller has no verified payout account."), { definite: true, seller: true });
  const banks = await ctx.payments.listBanks();
  const bankCode = escrowPayBankCode(seller.payout_bank_code, banks);
  if (!bankCode) {
    throw Object.assign(new Error(`EscrowPay doesn\u2019t recognise the seller\u2019s bank (${seller.payout_bank_name}, code ${seller.payout_bank_code}). The seller must choose their bank again in Settings.`), { definite: true, seller: true });
  }
  const sandboxAccount = client.isTest && seller.id_type === "nin" && /^\d{4}$/.test(seller.id_last4 || "") && !String(seller.payout_account_number).endsWith(seller.id_last4) ? `000000${seller.id_last4}` : null;
  const accountNumber = sandboxAccount || seller.payout_account_number;
  let created;
  try {
    created = await client.createPayoutAccount({
      owner_type: "party",
      owner_id: seller.escrow_party_id,
      bank_code: bankCode,
      account_number: accountNumber,
      is_default: true
    }, `tg-seller-${seller.id}-pac-${bankCode}-${accountNumber}`);
  } catch (err) {
    if (err.definite && /account_name_mismatch|destination_invalid|name does not match|could not be resolved/i.test(`${err.code} ${err.message}`)) {
      throw Object.assign(new Error(`EscrowPay refused the seller\u2019s payout account: ${err.message.replace(/^EscrowPay [A-Z]+ \S+ failed \(\d+\): /, "")}`), { definite: true, seller: true });
    }
    throw err;
  }
  const id = pick(created, "id", "payout_account_id", "payout_account.id");
  if (!id) throw Object.assign(new Error("EscrowPay created the payout account but returned no id."), { definite: true });
  const status = lower(pick(created, "status", "verification_status"));
  if (!["verified", "active"].includes(status)) {
    try {
      await client.verifyPayoutAccount(id);
    } catch (err) {
      console.warn("EscrowPay payout account verify", err.message);
    }
  }
  await run(
    ctx.env,
    "UPDATE sellers SET escrow_payout_account_id = ?, escrow_payout_account_for = ?, payout_bank_code = ? WHERE id = ?",
    String(id),
    `${bankCode}:${seller.payout_account_number}`,
    bankCode,
    seller.id
  );
  return String(id);
}
__name(sellerPayoutAccount, "sellerPayoutAccount");
function escrowPayFee(amount) {
  const tier = 25e6;
  return Math.ceil(Math.min(amount, tier) * 0.015 + Math.max(0, amount - tier) * 0.0125) + 15e3;
}
__name(escrowPayFee, "escrowPayFee");
function commissionBps(env, order) {
  if (lower(env.ESCROWPAY_COMMISSION) === "off" || !(order.amount > 0)) return null;
  const held = order.amount - escrowPayFee(order.amount);
  const share = held - order.seller_payout;
  return share > 0 && held > 0 ? Math.floor(share * 1e4 / held) : 0;
}
__name(commissionBps, "commissionBps");
function createEscrowPayPayments(ctx) {
  const { env, config } = ctx;
  const client = createEscrowPayClient(env);
  const { isTest } = client;
  const key = String(env.ESCROWPAY_API_KEY || "").trim();
  const kind = keyKind(key);
  const blocked = isTest ? null : kind === "publishable" ? "ESCROWPAY_API_KEY is a publishable key (pk_\u2026). Use the secret key (sk_test_\u2026 while testing) from the EscrowPay dashboard \u2192 Developers \u2192 API keys." : kind !== "live" ? "ESCROWPAY_API_KEY doesn\u2019t look like an EscrowPay secret key (it should start with sk_test_ or sk_live_). Copy it from the EscrowPay dashboard \u2192 Developers \u2192 API keys, with no spaces or quotes around it." : String(env.ALLOW_LIVE_PAYMENTS).trim() !== "true" ? "A live EscrowPay key is set, but live payments are locked. Use your test key (sk_test_\u2026) or, once EscrowPay has approved your live account, set ALLOW_LIVE_PAYMENTS = true." : null;
  const guard = /* @__PURE__ */ __name(() => {
    if (blocked) throw Object.assign(new Error(blocked), { definite: false, locked: true });
  }, "guard");
  async function orderTransaction(order) {
    if (order.escrow_txn_id) return order.escrow_txn_id;
    if (!order.buyer_party_id) throw Object.assign(new Error("The buyer hasn\u2019t been verified for this order."), { definite: true });
    const seller = await first(env, "SELECT * FROM sellers WHERE id = ?", order.seller_id);
    const payoutAccountId = await sellerPayoutAccount(ctx, client, seller);
    const deal = await first(env, "SELECT item_title, inspection_hours FROM deals WHERE id = ?", order.deal_id);
    const bps = commissionBps(env, order);
    const payoutPreference = "retain_in_wallet";
    const attempt = order.escrow_txn_attempt ? `-${order.escrow_txn_attempt}` : "";
    const create = /* @__PURE__ */ __name((preference) => client.createTransaction({
      type: "standard",
      amount_minor: order.amount,
      currency: "NGN",
      funding_mode: "exact",
      payer: { party_type: "party", party_id: order.buyer_party_id },
      beneficiary: { party_type: "party", party_id: seller.escrow_party_id },
      release_policy: "manual_only",
      refund_policy: "manual_only",
      payout_preference: preference,
      payout_account_id: payoutAccountId,
      ...bps !== null ? { marketplace_commission_bps: bps } : {},
      external_reference: order.ref,
      description: `${String(deal?.item_title || "TrustGap order").slice(0, 120)}; released after delivery and inspection`,
      metadata: {
        trustgap_order: order.ref,
        seller_payout_kobo: order.seller_payout,
        inspection_window_hours: deal?.inspection_hours || config.inspectionHours
      }
    }, `tg-order-${order.ref}-create-${preference}${attempt}`), "create");
    const created = await create(payoutPreference);
    const txnId = String(pick(created, "id", "transaction_id", "transaction.id") || "");
    if (!txnId) throw Object.assign(new Error("EscrowPay created the transaction but returned no id."), { definite: true });
    await run(env, "UPDATE orders SET escrow_txn_id = ? WHERE id = ? AND escrow_txn_id IS NULL", txnId, order.id);
    const status = lower(pick(created, "status", "state"));
    if (!status || status === "draft") {
      try {
        await client.activate(txnId, Number(pick(created, "version") ?? 1), `tg-order-${order.ref}-activate${attempt}`);
      } catch (err) {
        const now = lower(pick(await client.getTransaction(txnId), "status", "state"));
        if (!now || now === "draft") throw err;
      }
    }
    return txnId;
  }
  __name(orderTransaction, "orderTransaction");
  async function walletId() {
    const cached = env[WALLET_CACHE];
    if (cached && Date.now() - cached.at < 36e5) return cached.id;
    const wallets = list(await client.wallets());
    const w = wallets.find((x) => lower(pick(x, "currency")) === "ngn" && pick(x, "enabled") !== false) || wallets[0];
    const id = pick(w || {}, "id", "wallet_id");
    if (!id) throw Object.assign(new Error("EscrowPay returned no wallet for this account."), { definite: false });
    env[WALLET_CACHE] = { at: Date.now(), id: String(id) };
    return String(id);
  }
  __name(walletId, "walletId");
  async function releaseOnce({ txnId, order, amount, refund, ledgerId, reference }) {
    const row = ledgerId ? await first(env, "SELECT escrow_release_id FROM ledger WHERE id = ?", ledgerId) : null;
    if (row?.escrow_release_id) {
      const status2 = lower(pick(await client.getRelease(row.escrow_release_id), "status", "state"));
      if (DONE.has(status2)) return row.escrow_release_id;
      if (NOT_PAID.has(status2)) {
        await run(env, "UPDATE ledger SET escrow_release_id = NULL WHERE id = ?", ledgerId);
        throw Object.assign(new Error(`EscrowPay's release for ${order.ref} ${status2}; it will be tried again.`), { definite: false });
      }
      throw Object.assign(new Error(`Waiting for EscrowPay to complete the release for ${order.ref}.`), { definite: false });
    }
    const why = `TrustGap ${order.ref} (${reference}): ${refund ? "refund to buyer" : "buyer accepted the item"}`;
    let data = list(await client.releases(txnId)).find((r) => String(pick(r, "reason") || "").includes(`(${reference})`));
    if (!data) {
      const t = await client.getTransaction(txnId);
      const remaining = Math.max(0, (minor(pick(t, "funded_minor")) || 0) - (minor(pick(t, "released_minor")) || 0) - (minor(pick(t, "refunded_minor")) || 0));
      let amountToRelease = Math.min(amount, remaining);
      if (!refund) {
        const reserved = await first(env, `SELECT COALESCE(SUM(amount), 0) n FROM ledger WHERE order_id = ? AND kind = 'buyer_refund'
          AND status NOT IN ('success', 'info') AND escrow_release_id IS NULL`, order.id);
        amountToRelease = Math.max(0, remaining - (reserved?.n || 0));
      }
      if (amountToRelease <= 0) throw Object.assign(new Error(`Nothing is held for order ${order.ref} at EscrowPay.`), { definite: true });
      data = await client.release(txnId, { amount_minor: amountToRelease, reason: why }, idemKey(reference, "release"));
    }
    const id = String(pick(data, "id", "release_id", "release.id") || "");
    if (!id) throw Object.assign(new Error("EscrowPay made the release but returned no id."), { definite: false });
    if (ledgerId) await run(env, "UPDATE ledger SET escrow_release_id = ? WHERE id = ?", id, ledgerId);
    const status = lower(pick(data, "status", "state", "release.status"));
    if (!DONE.has(status)) throw Object.assign(new Error(`Waiting for EscrowPay to complete the release for ${order.ref}.`), { definite: false });
    return id;
  }
  __name(releaseOnce, "releaseOnce");
  async function buyerPayoutAccount(order, { bankCode, accountNumber }) {
    if (!order.buyer_party_id) throw Object.assign(new Error("The buyer has no EscrowPay party for this order."), { definite: true });
    const code = escrowPayBankCode(bankCode, await ctx.payments.listBanks());
    if (!code) throw Object.assign(new Error(`EscrowPay doesn\u2019t recognise the buyer\u2019s refund bank (code ${bankCode}).`), { definite: true });
    const created = await client.createPayoutAccount({
      owner_type: "party",
      owner_id: order.buyer_party_id,
      bank_code: code,
      account_number: accountNumber,
      is_default: true
    }, idemKey("buyer", order.id, "pac", code, accountNumber));
    const id = pick(created, "id", "payout_account_id", "payout_account.id");
    if (!id) throw Object.assign(new Error("EscrowPay created the buyer\u2019s payout account but returned no id."), { definite: true });
    if (!["verified", "active"].includes(lower(pick(created, "status", "verification_status")))) {
      try {
        await client.verifyPayoutAccount(id);
      } catch (err) {
        console.warn("EscrowPay payout account verify", err.message);
      }
    }
    return String(id);
  }
  __name(buyerPayoutAccount, "buyerPayoutAccount");
  async function payOut({ amount, payoutAccountId, txnId, reason, reference }) {
    const wallet = await walletId();
    let data;
    try {
      data = await client.payout(wallet, { amount_minor: amount, payout_account_id: payoutAccountId, ...txnId ? { transaction_id: txnId } : {}, reason }, idemKey(reference, "payout"));
    } catch (err) {
      if (!txnId || !/destination_ineligible/.test(`${err.code} ${err.message}`)) throw err;
      data = await client.payout(wallet, { amount_minor: amount, payout_account_id: payoutAccountId, reason }, idemKey(reference, "payout-wallet"));
    }
    const id = pick(data, "id", "payout_id", "payout.id");
    const status = lower(pick(data, "status", "state", "payout.status"));
    if (NOT_PAID.has(status)) {
      throw Object.assign(new Error(`EscrowPay payout ${status}${pick(data, "failure_category") ? ` (${pick(data, "failure_category")})` : ""}`), { definite: true });
    }
    return { status: DONE.has(status) ? "success" : "submitted", providerRef: id ? `payout:${id}` : null };
  }
  __name(payOut, "payOut");
  async function paymentInstructions(txnId, amount, txRef) {
    const expires = new Date(ctx.now().getTime() + config.transferMinutes * 6e4);
    const data = await client.paymentAccount(txnId, {
      type: "transaction_temporary",
      expected_amount_minor: amount,
      currency: "NGN",
      expires_at: expires.toISOString()
    }, `tg-pa-${txRef}`);
    const accountId = pick(data, "id", "payment_account_id", "payment_account.id");
    let shown = {};
    let hosted = "";
    try {
      const session2 = await client.checkoutSession(txnId, `tg-cs-${txRef}`);
      shown = pick(session2, "payment_instructions") || {};
      if (isTest) hosted = String(pick(session2, "hosted_url") || "");
    } catch (err) {
      console.warn("EscrowPay checkout session", err.message);
    }
    if (shown.amount_minor && Number(shown.amount_minor) !== amount) {
      throw Object.assign(new Error(`EscrowPay would ask the buyer for ${Number(shown.amount_minor) / 100} naira instead of ${amount / 100}. Set the fee payer to "business" in EscrowPay (Fees), so the buyer pays exactly TrustGap's total.`), { definite: true });
    }
    const bankCode = String(pick(data, "bank_code") || shown.bank_code || "");
    const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
    const exp = pick(data, "expires_at", "expiry", "payment_account.expires_at");
    const expiresAt = exp ? new Date(exp) : null;
    const name = String(pick(data, "account_name") || shown.account_name || "").trim();
    return {
      accountId: accountId ? String(accountId) : null,
      bankName: pick(data, "bank_name", "bank.name") || shown.bank_name || bank?.name || String(env.ESCROWPAY_BANK_NAME || (isTest ? "EscrowPay test bank" : "Rubies MFB")).trim(),
      accountNumber: String(pick(data, "account_number", "nuban") || shown.account_number || "") || null,
      // The name the buyer's bank shows on its name check, as EscrowPay's own checkout displays it
      // ("EscrowPay / Tubalcain Ads Enterprise"), so the payer sees the same name in both places.
      accountName: name ? /escrowpay/i.test(name) ? name : `EscrowPay / ${name}` : null,
      hosted: /^https:\/\/[^|\s]+$/.test(hosted) ? hosted : "",
      expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null
    };
  }
  __name(paymentInstructions, "paymentInstructions");
  async function accountFor(txRef) {
    const a = await first(env, "SELECT provider_ref FROM transfer_accounts WHERE tx_ref = ?", txRef);
    const [txnId, accountId] = String(a?.provider_ref || "").split("|");
    return txnId ? { txnId, accountId: accountId || null } : null;
  }
  __name(accountFor, "accountFor");
  return {
    name: "escrowpay",
    isTest,
    blocked,
    cards: false,
    client,
    async listBanks() {
      const cached = env[BANK_CACHE];
      if (cached && Date.now() - cached.at < 36e5) return cached.banks;
      try {
        const banks = list(await client.banks()).map((b) => ({ code: String(pick(b, "code", "bank_code", "nip_code") || ""), name: String(pick(b, "name", "bank_name") || "") })).filter((b) => b.code && b.name).sort((a, b) => a.name.localeCompare(b.name));
        if (!banks.length) return NIGERIAN_BANKS;
        env[BANK_CACHE] = { at: Date.now(), banks };
        return banks;
      } catch (err) {
        console.warn("EscrowPay banks", err.message);
        return NIGERIAN_BANKS;
      }
    },
    async resolveAccount({ bankCode, accountNumber }) {
      guard();
      try {
        const data = await client.resolveAccount(bankCode, accountNumber);
        const accountName = pick(data, "account_name", "accountName", "name", "account.account_name");
        if (!accountName) throw Object.assign(new Error("no name"), { definite: true });
        return { accountName: String(accountName) };
      } catch (err) {
        if (err.definite === false) throw new Error("We couldn\u2019t reach the bank to check this account just now. Please try again in a minute.");
        throw new Error("We couldn\u2019t find that account number at that bank. Check both and try again.");
      }
    },
    async createCheckout() {
      throw Object.assign(new Error("Card payments aren\u2019t available. Please pay by bank transfer."), { definite: true, locked: true });
    },
    async createTransferAccount({ order, txRef }) {
      guard();
      const txnId = await orderTransaction(order);
      const p2 = await paymentInstructions(txnId, order.amount, txRef);
      return {
        bankName: p2.bankName,
        accountNumber: p2.accountNumber,
        accountName: p2.accountName,
        // With a test key, EscrowPay's hosted test checkout is kept after the ids (core/transfers.js).
        providerRef: `${txnId}|${p2.accountId || ""}${p2.hosted ? `|${p2.hosted}` : ""}`,
        expiresAt: p2.expiresAt
      };
    },
    // An unpaid order that timed out: its EscrowPay transaction is cancelled (only possible before any
    // money is verified), and a new one is made if the buyer comes back to pay.
    async cancelUnpaid(order) {
      if (!order.escrow_txn_id || blocked) return false;
      try {
        const t = await client.getTransaction(order.escrow_txn_id);
        if (!["draft", "pending_funding", "active"].includes(lower(pick(t, "status"))) || (minor(pick(t, "funded_minor")) || 0) > 0) return false;
        await client.cancelTransaction(
          order.escrow_txn_id,
          { version: Number(pick(t, "version") ?? 1), reason: `TrustGap ${order.ref}: not paid in time` },
          idemKey(order.ref, "cancel", order.escrow_txn_attempt || 0)
        );
      } catch (err) {
        console.warn("EscrowPay cancel", order.ref, err.message);
        return false;
      }
      await run(env, "UPDATE orders SET escrow_txn_id = NULL, escrow_txn_attempt = escrow_txn_attempt + 1 WHERE id = ? AND escrow_txn_id = ?", order.id, order.escrow_txn_id);
      return true;
    },
    // A seller settling what they owe: a transaction of their own (they pay, and the whole amount goes
    // to TrustGap's wallet as commission), with an account number for this payment only. The charge
    // covers EscrowPay's fee on money in, so TrustGap receives exactly what is owed.
    async createDebtPayment({ seller, txRef, owed }) {
      guard();
      if (!seller.escrow_party_id) throw Object.assign(new Error("Verify your identity in Settings first."), { definite: true, seller: true });
      const charge = debtCharge(owed);
      let payoutAccountId = null;
      try {
        payoutAccountId = await sellerPayoutAccount(ctx, client, seller);
      } catch {
      }
      const created = await client.createTransaction({
        type: "standard",
        amount_minor: charge,
        currency: "NGN",
        funding_mode: "exact",
        payer: { party_type: "party", party_id: seller.escrow_party_id },
        beneficiary: { party_type: "party", party_id: seller.escrow_party_id },
        release_policy: "manual_only",
        refund_policy: "manual_only",
        payout_preference: "retain_in_wallet",
        ...payoutAccountId ? { payout_account_id: payoutAccountId } : {},
        marketplace_commission_bps: 1e4,
        external_reference: txRef,
        description: "Seller settling their TrustGap balance",
        metadata: { trustgap_debt: txRef, owed_kobo: owed }
      }, idemKey(txRef, "create"));
      const txnId = String(pick(created, "id", "transaction_id") || "");
      if (!txnId) throw Object.assign(new Error("EscrowPay created the transaction but returned no id."), { definite: true });
      if (!lower(pick(created, "status")) || lower(pick(created, "status")) === "draft") {
        await client.activate(txnId, Number(pick(created, "version") ?? 1), idemKey(txRef, "activate"));
      }
      const p2 = await paymentInstructions(txnId, charge, txRef);
      return { txnId, charge, ...p2 };
    },
    // Whether a seller's debt payment has arrived; once it has, it is released into TrustGap's wallet.
    async checkDebtPayment(row) {
      const t = await client.getTransaction(row.escrow_txn_id);
      const status = lower(pick(t, "status"));
      const funded = minor(pick(t, "funded_minor")) || 0;
      if (["cancelled", "expired"].includes(status)) return { status: "failed" };
      if (!["funded", "active", "released", "partially_released"].includes(status) || funded <= 0) return { status: "pending" };
      const left = funded - (minor(pick(t, "released_minor")) || 0) - (minor(pick(t, "refunded_minor")) || 0);
      if (left > 0) {
        const data = await client.release(row.escrow_txn_id, { amount_minor: left, reason: `TrustGap ${row.tx_ref}: seller balance settled` }, idemKey(row.tx_ref, "release"));
        if (!DONE.has(lower(pick(data, "status")))) return { status: "pending" };
      }
      return { status: "successful", amount: row.amount, currency: "NGN", providerTxId: row.escrow_txn_id };
    },
    // What has arrived in this payment account, from EscrowPay's funding records. When the records
    // don't name their payment account, the transaction's own funded amount is used instead.
    async verify(txRef) {
      guard();
      const where = await accountFor(txRef);
      if (!where) return { status: "not_found" };
      let data;
      try {
        data = await client.fundingRecords(where.txnId);
      } catch (err) {
        console.warn("EscrowPay funding records", err.message);
        return { status: "pending" };
      }
      const records = list(data);
      const accountOf = /* @__PURE__ */ __name((r) => pick(r, "payment_account_id", "payment_account.id", "source.payment_account_id", "payment_account"), "accountOf");
      const named = records.some((r) => accountOf(r));
      const mine = named && where.accountId ? records.filter((r) => String(accountOf(r)) === where.accountId) : records;
      const received = mine.filter((r) => FUNDED.has(lower(pick(r, "status", "state"))));
      const amount = received.reduce((sum, r) => sum + (minor(pick(r, "amount_minor", "gross_amount_minor", "received_amount_minor", "amount_received_minor", "credited_amount_minor")) || 0), 0);
      if (amount > 0) {
        return { status: "successful", amount, currency: String(pick(received[0], "currency") || "NGN").toUpperCase(), providerTxId: where.txnId };
      }
      const total = minor(pick(data, "totals.verified_minor"));
      if (!named && total > 0) return { status: "successful", amount: total, currency: String(pick(data, "totals.currency") || "NGN").toUpperCase(), providerTxId: where.txnId };
      if (!records.length) {
        try {
          const t = await client.getTransaction(where.txnId);
          const funded = minor(pick(t, "funded_minor", "funded_amount_minor", "amount_funded_minor"));
          if (funded > 0) return { status: "successful", amount: funded, currency: String(pick(t, "currency") || "NGN").toUpperCase(), providerTxId: where.txnId };
        } catch (err) {
          console.warn("EscrowPay transaction read", err.message);
        }
      }
      if (mine.length && mine.every((r) => FAILED.has(lower(pick(r, "status", "state"))))) return { status: "failed" };
      return { status: "pending" };
    },
    // EscrowPay's webhooks come to /webhooks/escrowpay (core/escrowpay.js), not the Flutterwave route.
    async parseWebhook() {
      return null;
    },
    // A seller payout: a release into TrustGap's wallet, then a payout to the seller's bank account.
    // A buyer refund: a refund from the held money to the buyer's transfer, or (where EscrowPay can't
    // do that yet) a release and a payout to the buyer's refund account.
    async transfer({ kind: kind2, order, amount, reference, ledgerId, bankCode, accountNumber }) {
      guard();
      const txnId = order?.escrow_txn_id;
      if (!txnId) throw Object.assign(new Error(`Order ${order?.ref} has no EscrowPay transaction.`), { definite: true });
      const refund = kind2 === "buyer_refund";
      const row = ledgerId ? await first(env, "SELECT escrow_release_id FROM ledger WHERE id = ?", ledgerId) : null;
      if (refund && !row?.escrow_release_id) {
        try {
          const data = await client.refund(txnId, { amount_minor: amount, source: "escrow_held", reason: `TrustGap ${order.ref}: refund to buyer` }, reference.length >= 16 ? reference : idemKey(reference, "refund"));
          const id = pick(data, "id", "refund_id", "refund.id");
          const status = lower(pick(data, "status", "state", "refund.status"));
          if (NOT_PAID.has(status)) throw Object.assign(new Error(`EscrowPay refund ${status}`), { definite: true });
          return { status: DONE.has(status) ? "success" : "submitted", providerRef: id ? `refund:${id}` : null };
        } catch (err) {
          if (!/provider_unavailable/.test(`${err.code} ${err.message}`)) throw err;
          console.warn("EscrowPay refunds to the original transfer are unavailable; refunding from the wallet", order.ref);
        }
      }
      await releaseOnce({ txnId, order, amount, refund, ledgerId, reference });
      const payoutAccountId = refund ? await buyerPayoutAccount(order, { bankCode, accountNumber }) : await sellerPayoutAccount(ctx, client, await first(env, "SELECT * FROM sellers WHERE id = ?", order.seller_id));
      return payOut({
        amount,
        payoutAccountId,
        txnId: refund ? null : txnId,
        reason: `TrustGap ${order.ref}: ${refund ? "refund to buyer" : "payment for the order"}`,
        reference
      });
    },
    async verifyTransfer({ providerRef }) {
      const [type, id] = String(providerRef || "").split(":");
      if (!id || !["release", "refund", "payout"].includes(type)) return { status: "pending" };
      try {
        const data = type === "refund" ? await client.getRefund(id) : type === "payout" ? await client.getPayout(id) : await client.getRelease(id);
        const status = lower(pick(data, "status", "state"));
        return {
          status: DONE.has(status) ? "success" : NOT_PAID.has(status) ? "failed" : "pending",
          reason: pick(data, "failure_reason", "failure_category", "reason", "error.message") || void 0,
          providerRef
        };
      } catch {
        return { status: "pending" };
      }
    }
  };
}
__name(createEscrowPayPayments, "createEscrowPayPayments");

// src/providers/identity/mock.js
var MOCK_IDS = {
  "11111111111": { firstName: "ADEBAYO", middleName: "OLUWASEUN", lastName: "JOHN", dob: "1990-01-15" },
  "22222222222": { firstName: "CHIOMA", middleName: "NGOZI", lastName: "OKAFOR", dob: "1994-06-02" },
  "33333333333": { firstName: "MUSA", middleName: "IBRAHIM", lastName: "BELLO", dob: "1988-11-30" }
};
var MOCK_BVNS = {
  "22211111111": MOCK_IDS["11111111111"],
  "22222222220": MOCK_IDS["22222222222"],
  "22233333333": MOCK_IDS["33333333333"]
};
var MOCK_BUSINESSES = {
  "1234567": { companyType: "rc", companyName: "ADEBAYO STORES LIMITED", registrationDate: "2019-04-10", companyStatus: "ACTIVE" },
  "7654321": { companyType: "bn", companyName: "CHIOMA FASHION ENTERPRISES", registrationDate: "2021-09-01", companyStatus: "ACTIVE" },
  "1111111": { companyType: "rc", companyName: "OLD TRADING COMPANY LIMITED", registrationDate: "2010-01-01", companyStatus: "INACTIVE" }
};
function createMockIdentity(ctx) {
  const blocked = ctx?.config?.testMode === false ? "Identity checks are set to the simulator (IDENTITY_PROVIDER = mock) but TEST_MODE is false. Set IDENTITY_PROVIDER = monnify, or TEST_MODE = true to test." : null;
  return {
    name: "mock",
    blocked,
    async verify({ idType = "nin", idNumber, dob, companyType }) {
      if (blocked) throw Object.assign(new Error(blocked), { retryable: true });
      if (idType === "business") {
        const b = MOCK_BUSINESSES[idNumber];
        if (!b || b.companyType !== companyType) throw new Error("No business found with that registration number and type. In test mode use RC 1234567 or BN 7654321");
        return { ...b, fullName: b.companyName, partyId: "mock-PAR-B" + idNumber, providerRef: "mock-PAR-B" + idNumber };
      }
      const person = (idType === "bvn" ? MOCK_BVNS : MOCK_IDS)[idNumber];
      if (!person) throw new Error(`No record found for that number. In test mode use a test ${idType === "bvn" ? "BVN" : "NIN"}.`);
      const fullName = [person.firstName, person.middleName, person.lastName].join(" ");
      return { ...person, fullName, partyId: `mock-PAR-${idType}-${idNumber.slice(-4)}`, providerRef: "mock-" + idNumber.slice(-4) };
    }
  };
}
__name(createMockIdentity, "createMockIdentity");

// src/providers/identity/monnify.js
var MONTHS = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
function parseMonnifyDate(value) {
  const s = String(value || "").trim();
  let m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}
__name(parseMonnifyDate, "parseMonnifyDate");
var cachedToken = null;
function createMonnifyIdentity({ env, now }) {
  const apiKey = env.MONNIFY_API_KEY;
  const secretKey = env.MONNIFY_SECRET_KEY;
  if (!apiKey || !secretKey) throw new Error("MONNIFY_API_KEY and MONNIFY_SECRET_KEY are required when IDENTITY_PROVIDER=monnify");
  const base = String(env.MONNIFY_BASE_URL || "https://api.monnify.com").replace(/\/$/, "");
  const fail = /* @__PURE__ */ __name((message, retryable) => Object.assign(new Error(message), { retryable }), "fail");
  async function request(path, init) {
    let res;
    try {
      res = await fetch(base + path, init);
    } catch {
      throw fail("The identity service could not be reached. Please try again in a few minutes.", true);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.requestSuccessful === false || body.responseCode !== void 0 && String(body.responseCode) !== "0") {
      const message = body.responseMessage || `Identity service error (${res.status})`;
      throw fail(message, res.status >= 500 || /unavailable|timeout|try again/i.test(message));
    }
    return body.responseBody;
  }
  __name(request, "request");
  async function token() {
    const key = `${base}|${apiKey}`;
    if (cachedToken?.key === key && cachedToken.expiresAt > now().getTime() + 6e4) return cachedToken.token;
    const data = await request("/api/v1/auth/login", {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${apiKey}:${secretKey}`)}` }
    });
    cachedToken = { key, token: data.accessToken, expiresAt: now().getTime() + Number(data.expiresIn || 3e3) * 1e3 };
    return cachedToken.token;
  }
  __name(token, "token");
  return {
    name: "monnify",
    async verify({ idNumber }) {
      const data = await request("/api/v1/vas/nin-verification", {
        method: "POST",
        headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ nin: idNumber })
      });
      return {
        firstName: data.firstName || "",
        middleName: data.middleName || "",
        lastName: data.lastName || "",
        dob: parseMonnifyDate(data.dateOfBirth),
        phone: data.phoneNumber || "",
        providerRef: `monnify-nin-${idNumber.slice(-4)}`
      };
    }
  };
}
__name(createMonnifyIdentity, "createMonnifyIdentity");

// src/providers/identity/escrowpay.js
init_crypto();
async function identityReference(appSecret, idType, idNumber) {
  const kind = idType === "business" ? "cac" : idType;
  return `tg-${kind}-${(await hmacHex(appSecret, `escrowpay-identity:${kind}:${idNumber}`)).slice(0, 40)}`;
}
__name(identityReference, "identityReference");
function createEscrowPayIdentity(ctx) {
  const client = createEscrowPayClient(ctx.env);
  return {
    name: "escrowpay",
    makesParty: true,
    // With a test key, sandbox names ("SIMULATED …") pass TrustGap's own name checks (core/common.js).
    simulatedNames: client.isTest,
    async verify({ idType = "nin", idNumber, dob, email, phone, name, companyType }) {
      const business = idType === "business";
      try {
        const r = await onboardParty(client, {
          type: business ? "business_registration" : idType,
          identifier: business ? `${String(companyType).toUpperCase()}${idNumber}` : idNumber,
          ...business ? { company_type: companyType } : { date_of_birth: dob },
          email,
          ...phone ? { phone } : {},
          ...name ? { name } : {},
          consent: true,
          external_reference: await identityReference(ctx.config.appSecret, idType, idNumber),
          country_code: "NG"
        });
        if (r.pending) throw Object.assign(new Error("The check is still in progress. Please try again in a few minutes"), { retryable: true, definite: true });
        return { ...r, providerRef: r.partyId };
      } catch (err) {
        if (err.retryable || err.definite === false) {
          throw Object.assign(new Error(err.status || err.definite === false ? "The identity service could not be reached. Please try again in a few minutes" : err.message), { retryable: true });
        }
        throw Object.assign(new Error(String(err.message).replace(/^EscrowPay [A-Z]+ \S+ failed \(\d+\): /, "").replace(/\.$/, "")), { retryable: false });
      }
    }
  };
}
__name(createEscrowPayIdentity, "createEscrowPayIdentity");

// src/providers/logistics/manual.js
init_crypto();
function createManualLogistics(ctx) {
  return {
    name: "manual",
    async quote({ pickupState, dropoffState }) {
      const { sameStateKobo, otherStateKobo, vatPercent } = ctx.config.manualDelivery;
      const base = pickupState === dropoffState ? sameStateKobo : otherStateKobo;
      return { feeKobo: Math.ceil(base * (100 + vatPercent) / 100 / 100) * 100 };
    },
    async book({ order }) {
      const expires = new Date(ctx.now().getTime() + ctx.config.riderLinkDays * 864e5);
      const token = await signLink(ctx.config.appSecret, `rider-${order.id}`, expires);
      return { deliveryRef: "MAN-" + order.ref, riderUrl: `${ctx.config.siteUrl}/rider.html?t=${encodeURIComponent(token)}` };
    },
    // A return: the rider collects from the buyer and enters the seller's return PIN at hand-back.
    async bookReturn({ order, riderToken }) {
      return { deliveryRef: "MAN-" + order.ref + "-R", riderUrl: `${ctx.config.siteUrl}/rider.html?t=${encodeURIComponent(riderToken)}` };
    },
    async getStatus() {
      return null;
    },
    async parseWebhook() {
      return null;
    }
  };
}
__name(createManualLogistics, "createManualLogistics");

// src/providers/logistics/fez.js
init_crypto();
function mapFezStatus(raw) {
  const s = String(raw || "").toLowerCase();
  if (s.includes("deliver")) return "delivered";
  if (s.includes("return")) return "returned";
  if (s.includes("cancel")) return "cancelled";
  if (s.includes("dispatch")) return "out_for_delivery";
  if (s.includes("picked")) return "picked_up";
  if (s.includes("failed") || s.includes("rejected")) return "problem";
  if (s.includes("pending payment")) return "awaiting_payment";
  return "booked";
}
__name(mapFezStatus, "mapFezStatus");
var session = null;
function parseFezExpiry(value) {
  const m = String(value || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
  return m ? Date.parse(`${m[1]}T${m[2]}+01:00`) : NaN;
}
__name(parseFezExpiry, "parseFezExpiry");
function createFezLogistics(ctx) {
  const clean = /* @__PURE__ */ __name((v) => String(v ?? "").trim(), "clean");
  const env = { ...ctx.env, FEZ_USER_ID: clean(ctx.env.FEZ_USER_ID), FEZ_PASSWORD: clean(ctx.env.FEZ_PASSWORD), FEZ_SECRET_KEY: clean(ctx.env.FEZ_SECRET_KEY), FEZ_API_BASE: clean(ctx.env.FEZ_API_BASE) };
  if (!env.FEZ_USER_ID || !env.FEZ_PASSWORD) {
    throw new Error("FEZ_USER_ID and FEZ_PASSWORD are required when LOGISTICS_PROVIDER=fez");
  }
  const base = String(env.FEZ_API_BASE || "https://apisandbox.fezdelivery.co/v1").replace(/\/$/, "");
  async function send(method, path, body, auth) {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...auth ? { "secret-key": auth.secretKey, Authorization: `Bearer ${auth.token}` } : {}
        },
        body: body ? JSON.stringify(body) : void 0
      });
    } catch (err) {
      throw new Error(`Fez unreachable: ${err.message}`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || String(data.status).toLowerCase() === "error") {
      const sandbox = base.includes("sandbox") ? "sandbox" : "live";
      const hint = path === "/user/authenticate" ? ` (checked against Fez ${sandbox} at ${base}; ${sandbox === "sandbox" ? "sandbox logins are separate from your normal Fez account" : "use your live Fez API user ID and password"})` : "";
      throw Object.assign(new Error(`Fez: ${data.description || data.message || res.status}${hint}`), { status: res.status });
    }
    return data;
  }
  __name(send, "send");
  async function login({ force = false } = {}) {
    const key = `${base}|${env.FEZ_USER_ID}`;
    if (!force && session?.key === key && session.expiresAt > ctx.now().getTime() + 5 * 6e4) return session;
    const data = await send("POST", "/user/authenticate", { user_id: env.FEZ_USER_ID, password: env.FEZ_PASSWORD });
    const token = data.authDetails?.authToken;
    const secretKey = env.FEZ_SECRET_KEY || data.orgDetails?.["secret-key"];
    if (!token) throw new Error("Fez login worked but returned no authToken.");
    if (!secretKey) throw new Error("Fez login returned no secret-key; set FEZ_SECRET_KEY.");
    const expiry = parseFezExpiry(data.authDetails?.expireToken);
    session = { key, token, secretKey, expiresAt: Number.isFinite(expiry) ? expiry : ctx.now().getTime() + 50 * 6e4 };
    return session;
  }
  __name(login, "login");
  async function call2(method, path, body) {
    try {
      return await send(method, path, body, await login());
    } catch (err) {
      if (err.status !== 401) throw err;
      return send(method, path, body, await login({ force: true }));
    }
  }
  __name(call2, "call");
  return {
    name: "fez",
    // Live Fez books real pickups that Fez bills for; the sandbox doesn't.
    live: !base.includes("sandbox"),
    // Fez makes its own delivery code and texts it to the recipient at dispatch (read back as
    // delivery_OTP); TrustGap's PIN isn't used.
    givesCode: true,
    // POST /order/cost: the amount charged is cost + VAT ("totalCost").
    async quote({ pickupState, dropoffState, weightKg }) {
      const data = await call2("POST", "/order/cost", { state: dropoffState, pickUpState: pickupState, weight: weightKg });
      const total = Number(data.totalCost ?? Number(data.cost?.cost ?? data.Cost?.cost) + Number(data.vat?.vatAmount || 0));
      if (!Number.isFinite(total) || total <= 0) throw new Error(`Fez returned no delivery price for ${dropoffState}.`);
      return { feeKobo: Math.ceil(total) * 100 };
    },
    // POST /order books the pickup. uniqueID is our order reference. Fez generates the delivery code
    // itself (CustToken is only for organisations that send their own), so none is sent.
    async book({ order, deal, seller }) {
      const data = await call2("POST", "/order", [
        {
          recipientAddress: order.delivery_address,
          recipientState: order.delivery_state,
          recipientName: order.buyer_name,
          recipientPhone: order.buyer_phone,
          recipientEmail: order.buyer_email,
          uniqueID: order.ref,
          BatchID: order.ref,
          itemDescription: `${deal.item_title} (x${deal.quantity})`.slice(0, 250),
          additionalDetails: [order.delivery_landmark && `Landmark: ${order.delivery_landmark}`, order.packing_note && `Contents: ${order.packing_note}`, "TrustGap order: the buyer checks the item before giving the delivery code."].filter(Boolean).join(" | "),
          valueOfItem: String(Math.round(deal.item_price / 100)),
          weight: deal.weight_kg,
          pickUpState: deal.pickup_state,
          pickUpAddress: deal.pickup_address,
          thirdparty: "true",
          senderName: seller.business_name,
          senderAddress: deal.pickup_address,
          senderPhone: seller.phone,
          fragile: Boolean(deal.fragile)
        }
      ]);
      const orderNo = data.orderNos?.[order.ref];
      if (!orderNo) throw new Error(`Fez did not return an order number (${data.description || "no details"}).`);
      return { deliveryRef: orderNo, riderUrl: null };
    },
    // A return is a new Fez order the other way round: collected from the buyer, delivered to the
    // seller's pickup address. Fez texts the seller its own code for it, so Fez marks it delivered only
    // when the seller gives the rider that code.
    async bookReturn({ order, deal, seller, ref }) {
      const data = await call2("POST", "/order", [
        {
          recipientAddress: deal.pickup_address,
          recipientState: deal.pickup_state,
          recipientName: seller.business_name,
          recipientPhone: seller.phone,
          recipientEmail: seller.email,
          uniqueID: ref,
          BatchID: ref,
          itemDescription: `RETURN: ${deal.item_title} (x${deal.quantity})`.slice(0, 250),
          additionalDetails: [`Return for order ${order.ref}`, order.delivery_landmark && `Pickup landmark: ${order.delivery_landmark}`, "TrustGap return: the seller checks the item before giving the delivery code."].filter(Boolean).join(" | "),
          valueOfItem: String(Math.round(deal.item_price / 100)),
          weight: deal.weight_kg,
          pickUpState: order.delivery_state,
          pickUpAddress: order.delivery_address,
          thirdparty: "true",
          senderName: order.buyer_name,
          senderAddress: order.delivery_address,
          senderPhone: order.buyer_phone,
          fragile: Boolean(deal.fragile)
        }
      ]);
      const orderNo = data.orderNos?.[ref];
      if (!orderNo) throw new Error(`Fez did not return an order number (${data.description || "no details"}).`);
      return { deliveryRef: orderNo, riderUrl: null };
    },
    // GET /orders/{orderNo}
    async getStatus(orderNo) {
      const data = await call2("GET", `/orders/${encodeURIComponent(orderNo)}`);
      const details = Array.isArray(data.orderDetails) ? data.orderDetails[0] : data.orderDetails;
      if (!details) return null;
      return {
        raw: details.orderStatus,
        stage: mapFezStatus(details.orderStatus),
        reason: details.returnReason || details.statusDescription || null,
        code: details.delivery_OTP != null && String(details.delivery_OTP).trim() ? String(details.delivery_OTP).trim() : null
      };
    },
    // Fez's status webhook: { orderNumber, status } with X-Timestamp and
    // X-Signature = SHA-256 HMAC (hex) of orderNo + status + timestamp, keyed with your secret key.
    // It is only a hint: the status is always re-read with getStatus() before anything changes.
    async parseWebhook(request, body) {
      const orderNo = body?.orderNumber || body?.orderNo;
      const status = body?.status ?? body?.orderStatus ?? "";
      if (!orderNo) return null;
      const timestamp = request.headers.get("X-Timestamp") || "";
      const signature = (request.headers.get("X-Signature") || "").toLowerCase();
      const { secretKey } = await login();
      const expected = await hmacHex(secretKey, `${orderNo}${status}${timestamp}`);
      const fresh = Math.abs(ctx.now().getTime() / 1e3 - Number(timestamp)) < 15 * 60;
      return { deliveryRef: String(orderNo), signatureValid: safeEqual(signature, expected) && fresh };
    },
    // POST /webhooks/store
    async registerWebhook(url) {
      return call2("POST", "/webhooks/store", { webhook: url });
    },
    // POST /order/cancel: only while Fez still allows it (before dispatch).
    async cancel(orderNo, reason) {
      return call2("POST", "/order/cancel", { orderNo, reason: String(reason).slice(0, 255) });
    }
  };
}
__name(createFezLogistics, "createFezLogistics");

// src/providers/notify/make.js
init_db();
init_crypto();

// src/providers/notify/kudisms.js
var BASE = "https://my.kudisms.net/api";
var PERMANENT = /* @__PURE__ */ new Set(["009", "100", "101", "103", "104", "105", "106", "107", "111", "114", "185", "188", "300"]);
var MEANING = {
  "009": "Message too long (more than 6 pages)",
  100: "API key (token) is invalid",
  101: "KudiSMS account deactivated",
  103: "Gateway does not exist",
  104: "Blocked word in the message",
  105: "Sender ID blocked",
  106: "Sender ID does not exist",
  107: "Invalid phone number",
  108: "Too many recipients",
  109: "Not enough KudiSMS credit",
  111: "Only an approved promotional sender ID is allowed",
  114: "No package attached to this service",
  185: "No route attached to the package",
  187: "KudiSMS could not process the request",
  188: "Sender ID not approved",
  300: "Missing parameters",
  401: "KudiSMS could not complete the request"
};
var kudiConfigured = /* @__PURE__ */ __name((env) => Boolean(String(env.KUDISMS_API_KEY || "").trim()) && String(env.SMS_PROVIDER || "").trim().toLowerCase() !== "make", "kudiConfigured");
async function call(env, path, fields) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ token: String(env.KUDISMS_API_KEY).trim(), ...fields })) form.append(k, String(v));
  let res;
  try {
    res = await fetch(BASE + path, { method: "POST", headers: { Accept: "application/json" }, body: form });
  } catch (err) {
    throw Object.assign(new Error(`KudiSMS unreachable: ${err.message}`), { permanent: false });
  }
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
  }
  const code = String(data.error_code ?? (res.ok ? "" : res.status));
  if (data.status === "success" || code === "000") return data;
  const said = data.msg || text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "empty reply";
  const why = MEANING[code] ? `${MEANING[code]} (${said})` : `HTTP ${res.status}: ${said}`;
  throw Object.assign(new Error(`KudiSMS ${code || res.status}: ${why}`), { permanent: PERMANENT.has(code), code });
}
__name(call, "call");
async function sendSms(env, phone, message, { route = null } = {}) {
  const recipients = String(phone).replace(/^\+/, "");
  const bulk = route === "bulk" || String(env.KUDISMS_ROUTE || "corporate").trim().toLowerCase() === "bulk";
  const senderID = String(route === "bulk" && env.KUDISMS_PROMO_SENDER_ID || env.KUDISMS_SENDER_ID || "TrustGap").trim();
  const data = await call(env, bulk ? "/sms" : "/corporate", bulk ? { senderID, recipients, message, gateway: "2" } : { senderID, recipients, message });
  const ref = Array.isArray(data.data) ? data.data[0] : data.data;
  return { providerRef: ref ? String(ref).split("|").pop() : null, cost: data.cost ?? null, balance: findBalance(data), reply: data };
}
__name(sendSms, "sendSms");
function findBalance(data) {
  const num = /* @__PURE__ */ __name((v) => v != null && v !== "" && /\d/.test(String(v)) && !/[a-z]{3,}/i.test(String(v).replace(/ngn|naira/gi, "")) ? String(v).trim() : null, "num");
  const queue = [data];
  let loose = null;
  while (queue.length) {
    const o = queue.shift();
    if (!o || typeof o !== "object") continue;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === "object") {
        queue.push(v);
        continue;
      }
      if (/^(current_|available_|user_|account_)?balance$/i.test(k) && num(v)) return num(v);
      if (!loose && /balance/i.test(k) && !/initial/i.test(k) && num(v)) loose = num(v);
    }
  }
  if (loose) return loose;
  const text = String(data?.msg ?? data?.message ?? "").trim();
  if (/^(₦|ngn|n)?\s*-?[\d,]+(\.\d+)?\s*(ngn|naira)?$/i.test(text)) return text.replace(/^(₦|ngn|n)\s*/i, "").replace(/\s*(ngn|naira)$/i, "");
  const m = /(?:balance|credit|wallet)[^\d]*([\d,]+(?:\.\d+)?)/i.exec(text) || /₦\s*([\d,]+(?:\.\d+)?)/.exec(text);
  return m ? m[1] : null;
}
__name(findBalance, "findBalance");
async function balance(env) {
  const data = await call(env, "/balance", {});
  const raw = findBalance(data);
  return { balance: raw, amount: raw == null ? null : Number(String(raw).replace(/[^\d.]/g, "")), fields: raw == null ? Object.keys(data).join(", ") : null, said: raw == null ? String(data.msg ?? "").slice(0, 160) : null };
}
__name(balance, "balance");

// src/providers/notify/resend.js
var RESEND_URL = "https://api.resend.com/emails";
var resendConfigured = /* @__PURE__ */ __name((env) => Boolean(String(env.RESEND_API_KEY || "").trim()), "resendConfigured");
var emailFrom = /* @__PURE__ */ __name((env) => String(env.EMAIL_FROM || "").trim() || "TrustGap <onboarding@resend.dev>", "emailFrom");
async function sendEmail(env, { id, to, subject, html: html2, text, tags = [], unsubscribeUrl = null }) {
  let res;
  try {
    res = await fetch(String(env.RESEND_API_BASE || RESEND_URL), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `tg-outbox-${id}`
      },
      body: JSON.stringify({
        from: emailFrom(env),
        to: [to],
        subject: subject || "TrustGap",
        html: html2,
        text,
        ...String(env.EMAIL_REPLY_TO || "").trim() ? { reply_to: String(env.EMAIL_REPLY_TO).trim() } : {},
        ...unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` } } : {},
        // Resend tags allow letters, numbers, _ and - only.
        tags: tags.filter((t) => t.value).map((t) => ({ name: t.name, value: String(t.value).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) }))
      })
    });
  } catch (err) {
    throw Object.assign(new Error(`Resend unreachable: ${err.message}`), { permanent: false });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.message || data.error || res.statusText || String(res.status);
    throw Object.assign(new Error(`Resend ${res.status}: ${message}`), { permanent: res.status >= 400 && res.status < 500 && res.status !== 429 });
  }
  return { providerRef: data.id || null };
}
__name(sendEmail, "sendEmail");

// src/emails/branded.js
var COLORS = { NAVY: "#0B1B3D", INK: "#1F2A44", MUTED: "#4A5878", GOLD: "#F4B740", BG: "#F4F7FC", LINE: "#DCE3EF", LINK: "#2350B0" };
var { NAVY, INK, MUTED, GOLD, BG, LINE, LINK } = COLORS;
var esc = /* @__PURE__ */ __name((s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]), "esc");
var URL_RE = /https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g;
function buttonLabel(url) {
  if (/track\.html/.test(url)) return "Open your order";
  if (/pay\.html/.test(url)) return "Open the payment link";
  if (/\/seller\/order\.html/.test(url)) return "Open the order";
  if (/\/seller\//.test(url)) return "Go to my dashboard";
  if (/\/admin\//.test(url)) return "Open in admin";
  if (/\/team\//.test(url)) return "Open the task";
  if (/rider\.html/.test(url)) return "Open the delivery";
  return "Open TrustGap";
}
__name(buttonLabel, "buttonLabel");
var emailButton = /* @__PURE__ */ __name((href, label) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 4px"><tr>
  <td style="border-radius:10px;background:${NAVY}"><a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font:600 16px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table>`, "emailButton");
function emailLayout(ctx, { preheader = "", heading = "", body, footer = "" }) {
  const site = ctx.config.siteUrl;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(heading || "TrustGap")}</title></head>
<body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid ${LINE}">
  <tr><td style="background:${NAVY};padding:20px 28px;font:700 24px Arial,Helvetica,sans-serif;color:#FFFFFF">Trust<span style="font-weight:400">Gap</span>
    <span style="float:right;font:600 12px Arial,Helvetica,sans-serif;color:${GOLD};padding-top:8px">\u{1F512} Payment secured</span></td></tr>
  <tr><td style="height:4px;background:${GOLD};font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td style="padding:26px 28px 22px">
    ${heading ? `<h1 style="margin:0 0 14px;font:700 22px/29px Arial,Helvetica,sans-serif;color:${NAVY}">${esc(heading)}</h1>` : ""}
    ${body}
  </td></tr>
  <tr><td style="background:${BG};padding:18px 28px;font:12px/18px Arial,Helvetica,sans-serif;color:${MUTED}">
    ${footer ? `${footer}<br>` : ""}TrustGap: payment protection and delivery for WhatsApp, Instagram and Facebook deals in Nigeria.
    <a href="${esc(site)}" style="color:${MUTED}">${esc(site.replace(/^https?:\/\//, ""))}</a></td></tr>
</table></td></tr></table></body></html>`;
}
__name(emailLayout, "emailLayout");
function textToHtml(text, { note = true } = {}) {
  const plain = String(text || "").trim();
  const links = plain.match(URL_RE) || [];
  const linked = esc(plain).replace(/https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g, (u) => `<a href="${u}" style="color:${LINK};word-break:break-all">${u}</a>`);
  const paras = linked.split(/\n{2,}/).map((para) => `<p style="margin:0 0 14px;font:16px/25px Arial,Helvetica,sans-serif;color:${INK}">${para.replace(/\n/g, "<br>")}</p>`).join("");
  return `${paras}${links[0] ? emailButton(links[0].replace(/&amp;/g, "&"), buttonLabel(links[0])) : ""}${note ? `<p style="margin:18px 0 0;font:13px/20px Arial,Helvetica,sans-serif;color:${MUTED}">Questions? Reply to this email or contact TrustGap support. We never ask for your PIN, password or card details by email.</p>` : ""}`;
}
__name(textToHtml, "textToHtml");
function brandedEmail(ctx, { subject, text }) {
  const plain = String(text || "").replace(/^TrustGap:\s*/, "").trim();
  return {
    html: emailLayout(ctx, { preheader: plain.slice(0, 110), heading: subject || "TrustGap", body: textToHtml(plain), footer: "You\u2019re getting this because of a TrustGap deal or account." }),
    text: plain
  };
}
__name(brandedEmail, "brandedEmail");

// src/providers/notify/make.js
function createNotifier(ctx) {
  return {
    async send({ orderId = null, event, phone = null, email = null, sms, emailSubject = null, emailHtml = null }) {
      if (email && !emailHtml) emailHtml = brandedEmail(ctx, { subject: emailSubject, text: sms }).html;
      const id = await insert(ctx.env, "outbox", {
        order_id: orderId,
        event,
        to_phone: phone,
        to_email: email,
        sms,
        email_subject: emailSubject,
        email_html: emailHtml,
        status: "pending",
        created_at: ctx.now().toISOString()
      });
      ctx.waitUntil(deliver(ctx, id));
      return id;
    }
  };
}
__name(createNotifier, "createNotifier");
var saveBalance = /* @__PURE__ */ __name((env, balance2, at) => run(
  env,
  "INSERT INTO meta (key, value) VALUES ('kudisms_balance', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  JSON.stringify({ balance: balance2, at: at.toISOString() })
), "saveBalance");
async function deliver(ctx, id) {
  const { env } = ctx;
  const kudi = kudiConfigured(env);
  const resend = resendConfigured(env);
  if (!kudi && !resend && !env.MAKE_WEBHOOK_URL) {
    await update(env, "outbox", id, { status: "logged" });
    return;
  }
  const claim = await run(env, "UPDATE outbox SET status = 'sending' WHERE id = ? AND status IN ('pending', 'failed')", id);
  if (claim.meta.changes !== 1) return;
  const row = await first(env, "SELECT * FROM outbox WHERE id = ?", id);
  const done = {};
  const errors = [];
  let permanent = false;
  if (kudi && row.to_phone && row.sms && !row.sms_sent_at) {
    try {
      const sent = await sendSms(env, row.to_phone, row.sms, { route: row.sms_route });
      Object.assign(done, { sms_sent_at: ctx.now().toISOString(), provider_ref: sent.providerRef, cost: sent.cost });
      if (sent.balance) await saveBalance(env, sent.balance, ctx.now()).catch(() => {
      });
    } catch (err) {
      errors.push(err.message);
      permanent ||= Boolean(err.permanent);
    }
  }
  if (resend && row.to_email && !row.email_sent_at) {
    try {
      const sent = await sendEmail(env, {
        id: row.id,
        to: row.to_email,
        subject: row.email_subject || "TrustGap",
        // Announcements queue their own email text (email_body), separate from the SMS.
        html: row.email_html || brandedEmail(ctx, { subject: row.email_subject, text: row.email_body || row.sms }).html,
        text: String(row.email_body || row.sms || "").replace(/^TrustGap:\s*/, ""),
        tags: [{ name: "event", value: row.event }]
      });
      Object.assign(done, { email_sent_at: ctx.now().toISOString(), email_ref: sent.providerRef });
    } catch (err) {
      errors.push(err.message);
      permanent ||= Boolean(err.permanent);
    }
  }
  const makeSms = !kudi && Boolean(row.to_phone && row.sms) && !row.sms_sent_at;
  const makeEmail = !resend && Boolean(row.to_email) && !row.email_sent_at;
  if (env.MAKE_WEBHOOK_URL && (makeSms || makeEmail)) {
    try {
      await toMake(ctx, row, { sms: makeSms, email: makeEmail });
      if (makeSms) done.sms_sent_at = ctx.now().toISOString();
      if (makeEmail) done.email_sent_at = ctx.now().toISOString();
    } catch (err) {
      errors.push(err.message);
    }
  }
  const failed = errors.length > 0;
  await update(env, "outbox", id, {
    ...done,
    status: failed ? "failed" : "sent",
    // A permanent error (bad number, unapproved sender ID…) isn't retried by the timer.
    attempts: permanent ? 5 : row.attempts + 1,
    last_error: failed ? errors.join(" \xB7 ").slice(0, 300) : null
  });
}
__name(deliver, "deliver");
async function toMake(ctx, row, { sms, email }) {
  const emailOnly = !sms;
  const { env } = ctx;
  const order = row.order_id ? await first(env, "SELECT ref FROM orders WHERE id = ?", row.order_id) : null;
  const body = JSON.stringify({
    id: row.id,
    event: row.event,
    channel: emailOnly ? "email" : "sms_and_email",
    // With KudiSMS direct, the Worker has sent the SMS already: no phone here, so Make doesn't send it again.
    to_phone: emailOnly ? null : row.to_phone,
    // +2348031234567
    to_phone_intl: emailOnly ? null : row.to_phone ? row.to_phone.replace(/^\+/, "") : null,
    // 2348031234567 (KudiSMS format)
    to_email: email ? row.to_email : null,
    sms: emailOnly ? null : row.sms,
    email_subject: row.email_subject || "TrustGap",
    email_body: row.email_body || row.sms,
    // An HTML version (the founder's emails): use it as the email's HTML content when present.
    email_html: row.email_html || null,
    order_ref: order?.ref || null,
    sent_at: ctx.now().toISOString()
  });
  const res = await fetch(env.MAKE_WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Lets your Make scenario check the message really came from your Worker.
      ...env.MAKE_WEBHOOK_SECRET ? { "X-TrustGap-Signature": await hmac(env.MAKE_WEBHOOK_SECRET, body) } : {}
    },
    body
  });
  if (!res.ok) throw new Error(`Make.com responded ${res.status}`);
}
__name(toMake, "toMake");

// src/context.js
var pick2 = /* @__PURE__ */ __name((name, options, kind) => {
  const make = options[name];
  if (!make) throw new Error(`${kind} is "${name}", which isn't one of: ${Object.keys(options).join(", ")}. Fix it under Settings \u2192 Variables.`);
  return make;
}, "pick");
function createContext(env, execCtx) {
  const ctx = {
    env,
    config: loadConfig(env),
    // Tests inject a controllable clock through env.__clock.
    now: env.__clock || (() => /* @__PURE__ */ new Date()),
    waitUntil: /* @__PURE__ */ __name((promise) => execCtx?.waitUntil ? execCtx.waitUntil(promise) : promise, "waitUntil")
  };
  ctx.payments = pick2(ctx.config.paymentProvider, { mock: createMockPayments, flutterwave: createFlutterwavePayments, escrowpay: createEscrowPayPayments }, "PAYMENT_PROVIDER")(ctx);
  ctx.identity = pick2(ctx.config.identityProvider, { mock: createMockIdentity, monnify: createMonnifyIdentity, escrowpay: createEscrowPayIdentity }, "IDENTITY_PROVIDER")(ctx);
  ctx.logistics = pick2(ctx.config.logisticsProvider, { manual: createManualLogistics, fez: createFezLogistics }, "LOGISTICS_PROVIDER")(ctx);
  ctx.notify = createNotifier(ctx);
  return ctx;
}
__name(createContext, "createContext");

// src/lib/limits.js
init_db();
init_http();
var RULES = [
  { name: "code", method: "POST", path: /^\/api\/auth\/(signup|login)$/, max: 10, seconds: 3600 },
  { name: "verify", method: "POST", path: /^\/api\/auth\/verify$/, max: 20, seconds: 900 },
  { name: "staff-login", method: "POST", path: /^\/api\/(admin|team)\/login$/, max: 20, seconds: 900 },
  { name: "checkout", method: "POST", path: /^\/api\/deals\/[^/]+\/(accept|pay)$/, max: 40, seconds: 600 },
  { name: "report", method: "POST", path: /^\/api\/(track\/[^/]+\/(dispute|statement)|seller\/orders\/\d+\/(statement|return-problem)|rider\/[^/]+\/statement)$/, max: 20, seconds: 3600 },
  { name: "stamp", method: "GET", path: /\/photo-stamp$/, max: 60, seconds: 3600 },
  { name: "pin", method: "POST", path: /^\/api\/rider\/[^/]+\/(pin|return-pin)$/, max: 30, seconds: 900 },
  { name: "check-met", method: "POST", path: /^\/api\/check\/met$/, max: 20, seconds: 3600 },
  { name: "leads", method: "POST", path: /^\/api\/leads$/, max: 6, seconds: 3600 },
  { name: "any-post", method: "POST", path: /./, max: 300, seconds: 600 }
];
async function hit(ctx, key, max, seconds) {
  const now = ctx.now();
  const reset = new Date(now.getTime() + seconds * 1e3).toISOString();
  const row = await first(
    ctx.env,
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
     RETURNING count`,
    key,
    reset,
    now.toISOString(),
    now.toISOString()
  );
  return row.count <= max;
}
__name(hit, "hit");
async function enforceLimits(ctx, request, method, path) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !ctx.env?.DB) return;
  for (const rule of RULES) {
    if (rule.method !== method || !rule.path.test(path)) continue;
    if (!await hit(ctx, `${rule.name}:${ip}`, rule.max, rule.seconds)) {
      throw new UserError("Too many requests from this connection. Please wait a few minutes and try again.", 429);
    }
  }
}
__name(enforceLimits, "enforceLimits");
var clearOldLimits = /* @__PURE__ */ __name((ctx) => run(ctx.env, "DELETE FROM rate_limits WHERE reset_at < ?", ctx.now().toISOString()), "clearOldLimits");

// src/core/referrals.js
init_db();
init_crypto();
init_common();
var FREE_DEAL_CODE = "FREE-DEAL";
var ACTIVE = "('expired', 'cancelled', 'replaced')";
async function refCode(ctx, seller) {
  if (seller.ref_code) return seller.ref_code;
  const base = String(seller.business_name || seller.full_name || "TG").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) || "TG";
  for (let i = 0; i < 5; i++) {
    const code = `${base}${randomDigits(3)}`;
    const res = await run(ctx.env, "UPDATE sellers SET ref_code = ? WHERE id = ? AND ref_code IS NULL AND NOT EXISTS (SELECT 1 FROM sellers WHERE ref_code = ?)", code, seller.id, code);
    if (res.meta.changes === 1) return code;
    const now = await first(ctx.env, "SELECT ref_code FROM sellers WHERE id = ?", seller.id);
    if (now?.ref_code) return now.ref_code;
  }
  throw new Error("Could not create an invite code.");
}
__name(refCode, "refCode");
var inviteLink = /* @__PURE__ */ __name((ctx, code) => `${ctx.config.siteUrl}/seller/signup.html?ref=${encodeURIComponent(code)}`, "inviteLink");
var findReferrer = /* @__PURE__ */ __name((ctx, code) => first(ctx.env, "SELECT * FROM sellers WHERE ref_code = ? AND suspended_at IS NULL", String(code || "").trim().toUpperCase()), "findReferrer");
async function grant(ctx, sellerId, count, source, referralId = null) {
  const expires = iso(addHours(ctx.now(), ctx.config.referrals.creditDays * 24));
  for (let i = 0; i < count; i++) {
    await insert(ctx.env, "free_deals", { seller_id: sellerId, source, referral_id: referralId, expires_at: expires, created_at: iso(ctx.now()) });
  }
}
__name(grant, "grant");
async function recordReferral(ctx, newSellerId, code) {
  if (!ctx.config.referrals.on || !code) return null;
  const referrer = await findReferrer(ctx, code);
  if (!referrer || referrer.id === newSellerId) return null;
  if (await first(ctx.env, "SELECT id FROM referrals WHERE referred_id = ?", newSellerId)) return null;
  const id = await insert(ctx.env, "referrals", { referrer_id: referrer.id, referred_id: newSellerId, status: "pending", created_at: iso(ctx.now()) });
  await run(ctx.env, "UPDATE sellers SET referred_by = ? WHERE id = ?", referrer.id, newSellerId);
  await grant(ctx, newSellerId, ctx.config.referrals.welcomeDeals, "welcome", id);
  return referrer;
}
__name(recordReferral, "recordReferral");
async function availableFreeDeal(ctx, seller, revising = null) {
  return first(ctx.env, `SELECT f.* FROM free_deals f LEFT JOIN deals d ON d.id = f.used_on_deal_id
    WHERE f.seller_id = ? AND f.expires_at > ? AND (f.used_on_deal_id IS NULL OR d.status IN ${ACTIVE} OR d.id IS ?)
    ORDER BY f.expires_at LIMIT 1`, seller.id, iso(ctx.now()), revising);
}
__name(availableFreeDeal, "availableFreeDeal");
async function freeDealsLeft(ctx, sellerId) {
  return (await first(ctx.env, `SELECT COUNT(*) n FROM free_deals f LEFT JOIN deals d ON d.id = f.used_on_deal_id
    WHERE f.seller_id = ? AND f.expires_at > ? AND (f.used_on_deal_id IS NULL OR d.status IN ${ACTIVE})`, sellerId, iso(ctx.now()))).n;
}
__name(freeDealsLeft, "freeDealsLeft");
async function rewardReferral(ctx, order) {
  const cfg = ctx.config.referrals;
  if (!cfg.on) return null;
  const ref = await first(ctx.env, "SELECT * FROM referrals WHERE referred_id = ? AND status = 'pending'", order.seller_id);
  if (!ref) return null;
  const deal = await first(ctx.env, "SELECT item_price FROM deals WHERE id = ?", order.deal_id);
  if (deal.item_price < cfg.minOrderKobo) return null;
  if (await first(ctx.env, "SELECT id FROM disputes WHERE order_id = ?", order.id)) return null;
  const referrer = await getSeller(ctx, ref.referrer_id);
  const referred = await getSeller(ctx, ref.referred_id);
  const block = /* @__PURE__ */ __name(async (note) => {
    await run(ctx.env, "UPDATE referrals SET status = 'blocked', note = ?, order_id = ? WHERE id = ?", note, order.id, ref.id);
    await logEvent(ctx, order.id, "system", "referral_blocked", note);
    return null;
  }, "block");
  const samePerson = referrer.payout_account_number && referrer.payout_account_number === referred.payout_account_number || referrer.id_last4 && referrer.id_verified_name && referrer.id_last4 === referred.id_last4 && referrer.id_verified_name === referred.id_verified_name;
  if (samePerson) return block("Same bank account or identity as the inviter.");
  if ([referrer.phone, referred.phone].includes(order.buyer_phone)) return block("The buyer was the inviter or the seller.");
  if (referrer.suspended_at) return block("The inviter is suspended.");
  const month = iso(addHours(ctx.now(), -30 * 24));
  const recent = await first(ctx.env, "SELECT COUNT(*) n FROM referrals WHERE referrer_id = ? AND status = 'rewarded' AND rewarded_at > ?", referrer.id, month);
  if (recent.n >= cfg.monthlyCap) return block(`The inviter already had ${cfg.monthlyCap} rewards in the last 30 days.`);
  const won = await run(ctx.env, "UPDATE referrals SET status = 'rewarded', rewarded_at = ?, order_id = ? WHERE id = ? AND status = 'pending'", iso(ctx.now()), order.id, ref.id);
  if (won.meta.changes !== 1) return null;
  await grant(ctx, referrer.id, cfg.rewardDeals, "referral", ref.id);
  await logEvent(ctx, order.id, "system", "referral_rewarded", { referrer: referrer.id });
  const total = await rewardedCount(ctx, referrer.id);
  await ctx.notify.send({
    event: "referral_rewarded",
    phone: referrer.phone,
    sms: `TrustGap: ${referred.business_name}, who joined with your invite, just completed their first protected deal. You\u2019ve earned ${cfg.rewardDeals === 1 ? "a free deal" : `${cfg.rewardDeals} free deals`} (no TrustGap fee), used on your next link.${total === cfg.ambassadorAt ? " You are now a TrustGap Ambassador: buyers see your badge." : ""}`
  });
  return { referrer_id: referrer.id };
}
__name(rewardReferral, "rewardReferral");
var rewardedCount = /* @__PURE__ */ __name(async (ctx, sellerId) => (await first(ctx.env, "SELECT COUNT(*) n FROM referrals WHERE referrer_id = ? AND status = 'rewarded'", sellerId)).n, "rewardedCount");
async function referralView(ctx, seller) {
  const code = await refCode(ctx, seller);
  const counts = await first(ctx.env, `SELECT COUNT(*) invited, SUM(status = 'rewarded') active FROM referrals WHERE referrer_id = ?`, seller.id);
  const soon = await first(ctx.env, `SELECT MIN(f.expires_at) at FROM free_deals f LEFT JOIN deals d ON d.id = f.used_on_deal_id
    WHERE f.seller_id = ? AND f.expires_at > ? AND (f.used_on_deal_id IS NULL OR d.status IN ${ACTIVE})`, seller.id, iso(ctx.now()));
  const active = counts.active || 0;
  return {
    on: ctx.config.referrals.on,
    code,
    link: inviteLink(ctx, code),
    invited: counts.invited || 0,
    active,
    free_deals: await freeDealsLeft(ctx, seller.id),
    next_expiry: soon?.at || null,
    ambassador: active >= ctx.config.referrals.ambassadorAt,
    ambassador_at: ctx.config.referrals.ambassadorAt,
    welcome_deals: ctx.config.referrals.welcomeDeals,
    reward_deals: ctx.config.referrals.rewardDeals,
    min_order: ctx.config.referrals.minOrderKobo
  };
}
__name(referralView, "referralView");
async function topReferrers(ctx, limit = 10) {
  return all(ctx.env, `SELECT s.id, s.business_name, COUNT(r.id) invited, SUM(r.status = 'rewarded') active, SUM(r.status = 'blocked') blocked
    FROM referrals r JOIN sellers s ON s.id = r.referrer_id GROUP BY s.id ORDER BY active DESC, invited DESC LIMIT ?`, limit);
}
__name(topReferrers, "topReferrers");

// src/core/checkstats.js
init_db();
init_http();
var CHARACTERS = /* @__PURE__ */ new Set([
  "pay_first",
  "deposit",
  "too_cheap",
  "pressure",
  "no_video",
  "name_mismatch",
  "new_page",
  "no_reviews",
  "no_refund",
  "fake_alert",
  "overpay",
  "ship_first",
  "otp",
  "pending",
  "s_pressure",
  "address",
  "new_account",
  "smooth"
]);
function weekOf(now) {
  const lagos = new Date(now.getTime() + 36e5);
  const day = (lagos.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() - day)).toISOString().slice(0, 10);
}
__name(weekOf, "weekOf");
async function recordMet(ctx, villain) {
  const id = String(villain || "");
  if (!CHARACTERS.has(id)) throw new UserError("Unknown character.");
  await first(ctx.env, `INSERT INTO check_stats (week, villain, count) VALUES (?, ?, 1)
    ON CONFLICT(week, villain) DO UPDATE SET count = count + 1 RETURNING count`, weekOf(ctx.now()), id);
  return { ok: true };
}
__name(recordMet, "recordMet");
async function topMet(ctx, limit = 3) {
  const week = weekOf(ctx.now());
  const rows = await all(ctx.env, "SELECT villain, count FROM check_stats WHERE week = ? ORDER BY count DESC, villain LIMIT ?", week, limit);
  const total = (await first(ctx.env, "SELECT COALESCE(SUM(count), 0) n FROM check_stats WHERE week = ?", week)).n;
  return { week, total, top: rows };
}
__name(topMet, "topMet");

// src/routes/public.js
init_db();

// src/schema.js
var MIGRATIONS = [
  {
    "name": "0001_init.sql",
    "sql": "-- TrustGap schema for Cloudflare D1 (SQLite). Money is integer kobo; times are ISO-8601 UTC strings.\n\nCREATE TABLE sellers (\n  id INTEGER PRIMARY KEY,\n  full_name TEXT NOT NULL,\n  business_name TEXT NOT NULL,\n  phone TEXT NOT NULL UNIQUE,\n  email TEXT NOT NULL,\n  phone_verified_at TEXT,\n  pickup_address TEXT,\n  pickup_zone TEXT,\n  payout_bank_code TEXT,\n  payout_bank_name TEXT,\n  payout_account_number TEXT,\n  payout_account_name TEXT,\n  payout_verified_at TEXT,\n  id_type TEXT,\n  id_last4 TEXT,\n  id_verified_name TEXT,\n  id_provider_ref TEXT,\n  identity_verified_at TEXT,\n  amount_owed INTEGER NOT NULL DEFAULT 0,\n  suspended_at TEXT,\n  created_at TEXT NOT NULL\n);\n\nCREATE TABLE sessions (\n  token_hash TEXT PRIMARY KEY,\n  seller_id INTEGER REFERENCES sellers(id),\n  is_admin INTEGER NOT NULL DEFAULT 0,\n  expires_at TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\n\nCREATE TABLE otps (\n  id INTEGER PRIMARY KEY,\n  phone TEXT NOT NULL,\n  code_hash TEXT NOT NULL,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  expires_at TEXT NOT NULL,\n  consumed_at TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX otps_phone ON otps(phone, created_at);\n\nCREATE TABLE deals (\n  id INTEGER PRIMARY KEY,\n  token TEXT NOT NULL UNIQUE,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  replaces_deal_id INTEGER REFERENCES deals(id),\n  item_title TEXT NOT NULL,\n  item_description TEXT NOT NULL,\n  item_condition TEXT NOT NULL,\n  quantity INTEGER NOT NULL,\n  item_price INTEGER NOT NULL,\n  pickup_address TEXT NOT NULL,\n  pickup_zone TEXT NOT NULL,\n  delivery_zone TEXT NOT NULL,\n  delivery_fee INTEGER NOT NULL,\n  delivery_payer TEXT NOT NULL,\n  fee_payer TEXT NOT NULL,\n  platform_fee INTEGER NOT NULL,\n  buyer_total INTEGER NOT NULL,\n  seller_payout INTEGER NOT NULL,\n  delivery_days INTEGER NOT NULL,\n  inspection_hours INTEGER NOT NULL,\n  status TEXT NOT NULL,\n  expires_at TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX deals_seller ON deals(seller_id, status);\n\nCREATE TABLE checkouts (\n  id TEXT PRIMARY KEY,\n  deal_id INTEGER NOT NULL REFERENCES deals(id),\n  terms_json TEXT NOT NULL,\n  terms_hash TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\n\nCREATE TABLE orders (\n  id INTEGER PRIMARY KEY,\n  ref TEXT NOT NULL UNIQUE,\n  deal_id INTEGER NOT NULL REFERENCES deals(id),\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  buyer_token TEXT NOT NULL UNIQUE,\n  buyer_name TEXT NOT NULL,\n  buyer_phone TEXT NOT NULL,\n  buyer_email TEXT NOT NULL,\n  delivery_address TEXT NOT NULL,\n  delivery_landmark TEXT,\n  refund_bank_code TEXT NOT NULL,\n  refund_bank_name TEXT NOT NULL,\n  refund_account_enc TEXT NOT NULL,\n  refund_account_last4 TEXT NOT NULL,\n  refund_account_name TEXT NOT NULL,\n  terms_json TEXT NOT NULL,\n  terms_hash TEXT NOT NULL,\n  terms_accepted_at TEXT NOT NULL,\n  amount INTEGER NOT NULL,\n  status TEXT NOT NULL,\n  last_transition TEXT,\n  tx_ref TEXT NOT NULL UNIQUE,\n  provider_tx_id TEXT,\n  paid_at TEXT,\n  delivery_pin_enc TEXT,\n  pin_attempts INTEGER NOT NULL DEFAULT 0,\n  delivery_ref TEXT,\n  rider_url TEXT,\n  delivery_status TEXT NOT NULL DEFAULT 'not_booked',\n  packing_note TEXT,\n  ship_by TEXT,\n  dispatched_at TEXT,\n  delivered_at TEXT,\n  inspection_ends_at TEXT,\n  closed_at TEXT,\n  created_at TEXT NOT NULL\n);\n-- A deal can be paid for only once, however many checkout attempts it had.\nCREATE UNIQUE INDEX orders_one_paid_per_deal\n  ON orders(deal_id) WHERE status IN ('paid', 'shipping', 'delivered', 'disputed', 'completed', 'refunded');\nCREATE INDEX orders_status ON orders(status);\nCREATE INDEX orders_seller ON orders(seller_id);\n\nCREATE TABLE order_events (\n  id INTEGER PRIMARY KEY,\n  order_id INTEGER NOT NULL REFERENCES orders(id),\n  actor TEXT NOT NULL,\n  type TEXT NOT NULL,\n  detail TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX order_events_order ON order_events(order_id);\n\nCREATE TABLE disputes (\n  id INTEGER PRIMARY KEY,\n  order_id INTEGER NOT NULL REFERENCES orders(id),\n  opened_by TEXT NOT NULL,\n  category TEXT NOT NULL,\n  description TEXT NOT NULL,\n  status TEXT NOT NULL,\n  resolution_note TEXT,\n  buyer_refund INTEGER,\n  seller_payout INTEGER,\n  seller_charge INTEGER,\n  created_at TEXT NOT NULL,\n  resolved_at TEXT\n);\n\nCREATE TABLE ledger (\n  id INTEGER PRIMARY KEY,\n  order_id INTEGER REFERENCES orders(id),\n  kind TEXT NOT NULL,\n  amount INTEGER NOT NULL,\n  counterparty TEXT,\n  provider_ref TEXT,\n  status TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX ledger_order ON ledger(order_id);\n\n-- Messages handed to Make.com (which sends SMS via KudiSMS and email).\nCREATE TABLE outbox (\n  id INTEGER PRIMARY KEY,\n  order_id INTEGER,\n  event TEXT NOT NULL,\n  to_phone TEXT,\n  to_email TEXT,\n  sms TEXT,\n  email_subject TEXT,\n  status TEXT NOT NULL,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  last_error TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX outbox_status ON outbox(status);\n\nCREATE TABLE mock_transactions (\n  tx_ref TEXT PRIMARY KEY,\n  amount INTEGER NOT NULL,\n  status TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\n\nCREATE TABLE meta (\n  key TEXT PRIMARY KEY,\n  value TEXT\n);\n"
  },
  {
    "name": "0002_processing_payouts_identity.sql",
    "sql": "-- Payment processing line (Flutterwave's costs, passed on at cost) stored per deal.\nALTER TABLE deals ADD COLUMN processing_fee INTEGER NOT NULL DEFAULT 0;\n\n-- Payouts: a stable reference per attempt (Flutterwave's idempotency key), the attempt number,\n-- and the earliest time a payout may be sent (after the buyer's payment settles, T+1).\nALTER TABLE ledger ADD COLUMN transfer_ref TEXT;\nALTER TABLE ledger ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;\nALTER TABLE ledger ADD COLUMN not_before TEXT;\nALTER TABLE ledger ADD COLUMN last_error TEXT;\nCREATE INDEX ledger_status ON ledger(status, not_before);\nCREATE UNIQUE INDEX ledger_transfer_ref ON ledger(transfer_ref) WHERE transfer_ref IS NOT NULL;\n\n-- Each NIN check costs money, so failed attempts are counted and capped.\nALTER TABLE sellers ADD COLUMN id_attempts INTEGER NOT NULL DEFAULT 0;\n"
  },
  {
    "name": "0003_states_and_courier.sql",
    "sql": `-- Delivery is priced per order by the courier (Fez) from the buyer's address, instead of from
-- fixed areas chosen by the seller. Links keep the pickup address/state and parcel details;
-- the final delivery fee, processing fee and seller payout are stored on the order.
ALTER TABLE deals ADD COLUMN pickup_state TEXT;
ALTER TABLE deals ADD COLUMN weight_kg INTEGER NOT NULL DEFAULT 1;
ALTER TABLE deals ADD COLUMN fragile INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sellers ADD COLUMN pickup_state TEXT;

ALTER TABLE orders ADD COLUMN delivery_state TEXT;
ALTER TABLE orders ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN platform_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN processing_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN seller_payout INTEGER NOT NULL DEFAULT 0;
-- Which courier carries the parcel ("manual" rider link or "fez") and the courier's own status text.
ALTER TABLE orders ADD COLUMN courier TEXT;
ALTER TABLE orders ADD COLUMN courier_status TEXT;
CREATE INDEX orders_delivery_ref ON orders(delivery_ref);
`
  },
  {
    "name": "0004_seller_sets_delivery_address.sql",
    "sql": "-- The seller puts the buyer's delivery address on the link (from the chat), so the delivery fee is\n-- known and shown to both sides before anyone pays. The buyer confirms it read-only in step 1.\nALTER TABLE deals ADD COLUMN delivery_address TEXT;\nALTER TABLE deals ADD COLUMN delivery_landmark TEXT;\nALTER TABLE deals ADD COLUMN delivery_state TEXT;\n"
  },
  {
    "name": "0005_item_photos.sql",
    "sql": "-- Photos of the item, added by the seller with the link. The buyer sees them before paying, their\n-- fingerprints are part of the terms the buyer accepts, and they stay with the order as evidence.\nCREATE TABLE IF NOT EXISTS deal_photos (\n  id INTEGER PRIMARY KEY,\n  deal_id INTEGER NOT NULL REFERENCES deals(id),\n  position INTEGER NOT NULL,\n  mime TEXT NOT NULL,\n  data BLOB NOT NULL,\n  sha256 TEXT NOT NULL,\n  bytes INTEGER NOT NULL,\n  created_at TEXT NOT NULL,\n  UNIQUE (deal_id, position)\n);\nALTER TABLE deals ADD COLUMN photo_count INTEGER NOT NULL DEFAULT 0;\n"
  },
  {
    "name": "0006_early_access_code.sql",
    "sql": "-- Early-access code: removes the TrustGap fee (1.5%) from one deal. A seller can use it on one link\n-- (the whole fee is removed); a buyer can use it on one order (their share of the fee is removed).\nALTER TABLE deals ADD COLUMN promo_code TEXT;\nALTER TABLE orders ADD COLUMN promo_code TEXT;\nALTER TABLE orders ADD COLUMN promo_discount INTEGER NOT NULL DEFAULT 0;\n"
  },
  {
    "name": "0007_dispute_photos.sql",
    "sql": "-- Photos the buyer attaches when reporting a problem (up to 2). Private evidence: only TrustGap staff\n-- and the buyer can open them, through signed links that expire.\nCREATE TABLE IF NOT EXISTS dispute_photos (\n  id INTEGER PRIMARY KEY,\n  dispute_id INTEGER NOT NULL REFERENCES disputes(id),\n  position INTEGER NOT NULL,\n  mime TEXT NOT NULL,\n  data BLOB NOT NULL,\n  sha256 TEXT NOT NULL,\n  bytes INTEGER NOT NULL,\n  created_at TEXT NOT NULL,\n  UNIQUE (dispute_id, position)\n);\n"
  },
  {
    "name": "0008_debt_payments_consents_marketing.sql",
    "sql": "-- Sellers can pay a dispute charge straight away through the payment page, instead of only having it\n-- taken from a later payout.\nCREATE TABLE IF NOT EXISTS debt_payments (\n  id INTEGER PRIMARY KEY,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  amount INTEGER NOT NULL,\n  tx_ref TEXT NOT NULL UNIQUE,\n  status TEXT NOT NULL,\n  confirm_nonce TEXT,\n  provider_tx_id TEXT,\n  created_at TEXT NOT NULL,\n  paid_at TEXT\n);\n-- What each side confirmed before the deal: the seller's condition pledge (exact wording) and the time\n-- the buyer accepted the change-of-mind notice (its wording is in the order's accepted terms).\nALTER TABLE deals ADD COLUMN condition_confirmed_at TEXT;\nALTER TABLE deals ADD COLUMN condition_pledge TEXT;\nALTER TABLE orders ADD COLUMN buyer_ack_at TEXT;\n-- Opt-ins for TrustGap news and offers (separate from the messages needed to run a deal).\nALTER TABLE sellers ADD COLUMN marketing_opt_in_at TEXT;\nALTER TABLE orders ADD COLUMN buyer_marketing_opt_in_at TEXT;\n"
  },
  {
    "name": "0009_terms_of_service_acceptance.sql",
    "sql": "-- Acceptance of the TrustGap Terms of Service (a required, unticked checkbox). Sellers accept when\n-- signing up; buyers accept in step 1 of each deal (the version and time are also in the order's\n-- accepted terms).\nALTER TABLE sellers ADD COLUMN terms_accepted_at TEXT;\nALTER TABLE sellers ADD COLUMN terms_version TEXT;\nALTER TABLE orders ADD COLUMN buyer_terms_accepted_at TEXT;\n"
  },
  {
    "name": "0010_returns.sql",
    "sql": `-- Returns to the seller. The buyer's refund waits until the seller has the item back, confirmed by
-- the seller's 4-digit return PIN (given to the rider at hand-back), the courier's own record, the
-- seller's "I've received it" button, or TrustGap staff.
--   kind 'door':   refused at the door; the same rider takes the parcel straight back.
--   kind 'pickup': a problem found after delivery; a new courier order collects it from the buyer.
CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  pin_enc TEXT NOT NULL,
  pin_attempts INTEGER NOT NULL DEFAULT 0,
  courier TEXT,
  delivery_ref TEXT,
  rider_url TEXT,
  courier_status TEXT,
  cost INTEGER,
  deadline_at TEXT,
  received_at TEXT,
  received_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS returns_order ON returns(order_id);
`
  },
  {
    "name": "0011_team_and_tasks.sql",
    "sql": "-- Team members (e.g. customer relations) with their own password, and tasks the admin assigns them.\nCREATE TABLE IF NOT EXISTS staff (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  email TEXT NOT NULL UNIQUE,\n  phone TEXT,\n  role TEXT NOT NULL,\n  password_hash TEXT NOT NULL,\n  must_change_password INTEGER NOT NULL DEFAULT 1,\n  disabled_at TEXT,\n  last_login_at TEXT,\n  created_at TEXT NOT NULL\n);\nALTER TABLE sessions ADD COLUMN staff_id INTEGER;\n\nCREATE TABLE IF NOT EXISTS tasks (\n  id INTEGER PRIMARY KEY,\n  title TEXT NOT NULL,\n  details TEXT,\n  order_id INTEGER REFERENCES orders(id),\n  assigned_to INTEGER REFERENCES staff(id),\n  priority TEXT NOT NULL DEFAULT 'normal',\n  status TEXT NOT NULL DEFAULT 'todo',\n  due_at TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL,\n  completed_at TEXT\n);\nCREATE INDEX IF NOT EXISTS tasks_assignee ON tasks(assigned_to, status);\n\nCREATE TABLE IF NOT EXISTS task_notes (\n  id INTEGER PRIMARY KEY,\n  task_id INTEGER NOT NULL REFERENCES tasks(id),\n  author TEXT NOT NULL,\n  body TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS task_notes_task ON task_notes(task_id);\n"
  },
  {
    "name": "0012_team_dispute_decisions.sql",
    "sql": `-- "Decide a dispute" tasks: the admin can let a team member decide one order's dispute. Each
-- decision records who made it.
ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'general';
ALTER TABLE disputes ADD COLUMN decided_by TEXT;
`
  },
  {
    "name": "0013_photo_evidence.sql",
    "sql": "-- How each evidence photo was taken, and what TrustGap's checks found:\n--   source       'camera' (TrustGap's in-page camera, stamped) or 'upload' (chosen from the phone)\n--   stamp_code   the code stamped on a camera photo; captured_at is when TrustGap issued it\n--   phash        a 64-bit picture fingerprint, to spot a photo copied from the listing or reused\n--   flags        JSON list of warnings for whoever decides (e.g. old photo, copy of listing photo)\nALTER TABLE dispute_photos ADD COLUMN source TEXT;\nALTER TABLE dispute_photos ADD COLUMN stamp_code TEXT;\nALTER TABLE dispute_photos ADD COLUMN captured_at TEXT;\nALTER TABLE dispute_photos ADD COLUMN phash TEXT;\nALTER TABLE dispute_photos ADD COLUMN flags TEXT;\nALTER TABLE deal_photos ADD COLUMN phash TEXT;\n-- A return the seller accepted but reported as not the item that was delivered.\nALTER TABLE returns ADD COLUMN problem_at TEXT;\nALTER TABLE returns ADD COLUMN problem_note TEXT;\n"
  },
  {
    "name": "0014_parcel_location.sql",
    "sql": "-- Where the parcel was when the buyer reported a problem during delivery: 'rider' (refused at the\n-- door, the rider took it back) or 'buyer' (the rider left it with them). Decides which return starts.\nALTER TABLE disputes ADD COLUMN parcel_location TEXT;\n"
  },
  {
    "name": "0015_case_statements.sql",
    "sql": "-- Each side's account of an open case (buyer, seller, rider, courier), added after the first report.\n-- One case per problem: a second person adds their side instead of opening another dispute.\nCREATE TABLE IF NOT EXISTS dispute_statements (\n  id INTEGER PRIMARY KEY,\n  dispute_id INTEGER NOT NULL REFERENCES disputes(id),\n  party TEXT NOT NULL,\n  body TEXT NOT NULL,\n  parcel_location TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS dispute_statements_dispute ON dispute_statements(dispute_id);\n-- Photos sent with a statement (NULL: photos sent with the first report).\nALTER TABLE dispute_photos ADD COLUMN statement_id INTEGER;\n"
  },
  {
    "name": "0016_rate_limits.sql",
    "sql": "-- Request counters for rate limits (per connection, per phone, and the daily SMS budget).\nCREATE TABLE IF NOT EXISTS rate_limits (\n  key TEXT PRIMARY KEY,\n  count INTEGER NOT NULL,\n  reset_at TEXT NOT NULL\n);\n"
  },
  {
    "name": "0017_seller_suspension.sql",
    "sql": "-- Suspension: why and by whom, and a history of every suspend/unsuspend. While a seller is suspended\n-- their payouts wait in the ledger with status 'held' and are sent when they're unsuspended.\nALTER TABLE sellers ADD COLUMN suspend_reason TEXT;\nALTER TABLE sellers ADD COLUMN suspended_by TEXT;\nCREATE TABLE IF NOT EXISTS seller_actions (\n  id INTEGER PRIMARY KEY,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  action TEXT NOT NULL,\n  reason TEXT,\n  actor TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS seller_actions_seller ON seller_actions(seller_id);\n"
  },
  {
    "name": "0018_fees_and_limits.sql",
    "sql": "-- Revenue: delivery as TrustGap's own service (courier cost kept apart from the price charged),\n-- a dispute fee paid by whoever is at fault, and a per-seller deal limit the admin can raise.\nALTER TABLE deals ADD COLUMN courier_cost INTEGER;\nALTER TABLE deals ADD COLUMN dispute_fee INTEGER NOT NULL DEFAULT 0;\nALTER TABLE sellers ADD COLUMN deal_limit INTEGER;\nALTER TABLE disputes ADD COLUMN fault TEXT;\nALTER TABLE disputes ADD COLUMN dispute_fee INTEGER NOT NULL DEFAULT 0;\n-- The part of the fee kept from the held money (the rest, if any, was added to the seller's debt).\nALTER TABLE disputes ADD COLUMN dispute_fee_taken INTEGER NOT NULL DEFAULT 0;\n"
  },
  {
    "name": "0019_courier_delivery_codes.sql",
    "sql": "-- Fez makes its own delivery code (delivery_OTP) and texts it to the recipient at dispatch; the rider\n-- can't complete delivery without it. TrustGap reads it from Fez's API and keeps it encrypted, to show\n-- the buyer (delivery) or seller (return) on their private page. TrustGap's own PIN stays for your\n-- own riders.\nALTER TABLE orders ADD COLUMN courier_code_enc TEXT;\nALTER TABLE returns ADD COLUMN courier_code_enc TEXT;\n"
  },
  {
    "name": "0020_customer_relations_admin.sql",
    "sql": "-- The Customer Relations Admin: one team member with near-admin access (staff.role = 'cr_admin').\n-- At most one active at a time.\nCREATE UNIQUE INDEX IF NOT EXISTS staff_one_cr_admin ON staff(role) WHERE role = 'cr_admin' AND disabled_at IS NULL;\n"
  },
  {
    "name": "0021_pickup_time.sql",
    "sql": "-- When the courier collected the parcel, so the delivery estimate can count from the real pickup.\nALTER TABLE orders ADD COLUMN picked_up_at TEXT;\n"
  },
  {
    "name": "0022_referrals.sql",
    "sql": "-- Referrals: each seller's invite code, who invited whom, and free deals (no TrustGap fee) earned.\nALTER TABLE sellers ADD COLUMN ref_code TEXT;\nCREATE UNIQUE INDEX IF NOT EXISTS sellers_ref_code ON sellers(ref_code);\nALTER TABLE sellers ADD COLUMN referred_by INTEGER;\nCREATE TABLE IF NOT EXISTS referrals (\n  id INTEGER PRIMARY KEY,\n  referrer_id INTEGER NOT NULL REFERENCES sellers(id),\n  referred_id INTEGER NOT NULL UNIQUE REFERENCES sellers(id),\n  status TEXT NOT NULL DEFAULT 'pending', -- pending, rewarded, blocked\n  note TEXT,\n  order_id INTEGER,\n  created_at TEXT NOT NULL,\n  rewarded_at TEXT\n);\nCREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_id, status);\nCREATE TABLE IF NOT EXISTS free_deals (\n  id INTEGER PRIMARY KEY,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  source TEXT NOT NULL, -- welcome (joined with an invite) or referral (their invite worked)\n  referral_id INTEGER,\n  used_on_deal_id INTEGER,\n  expires_at TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS free_deals_seller ON free_deals(seller_id, expires_at);\n-- The TrustGap fee a link gave away (early-access code or free deal), recorded when the order completes.\nALTER TABLE deals ADD COLUMN fee_waived INTEGER NOT NULL DEFAULT 0;\n"
  },
  {
    "name": "0023_check_stats.sql",
    "sql": "-- Deal safety check: how many people met each character this week (counts only, nothing typed).\nCREATE TABLE IF NOT EXISTS check_stats (\n  week TEXT NOT NULL,      -- Monday of the week, Lagos time (YYYY-MM-DD)\n  villain TEXT NOT NULL,\n  count INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (week, villain)\n);\n"
  },
  {
    "name": "0024_indexes.sql",
    "sql": "-- Indexes so the busiest queries stop reading whole tables as the data grows (D1 free plan: 5 million\n-- rows read a day). Each one matches a query the Worker runs often.\n-- The timer that expires open links (every 5 minutes) and the seller's open/expired links.\nCREATE INDEX IF NOT EXISTS deals_status_expiry ON deals(status, expires_at);\n-- Early-access code checks on every price preview (only links and orders that used a code).\nCREATE INDEX IF NOT EXISTS deals_promo ON deals(promo_code) WHERE promo_code IS NOT NULL;\nCREATE INDEX IF NOT EXISTS orders_promo ON orders(promo_code, buyer_phone) WHERE promo_code IS NOT NULL;\n-- An order's dispute, messages, tasks and its deal's orders.\nCREATE INDEX IF NOT EXISTS disputes_order ON disputes(order_id);\nCREATE INDEX IF NOT EXISTS outbox_order ON outbox(order_id);\nCREATE INDEX IF NOT EXISTS tasks_order ON tasks(order_id);\nCREATE INDEX IF NOT EXISTS orders_deal ON orders(deal_id);\n-- Timers: deliveries waiting to auto-release, unpaid checkouts, unshipped orders.\nCREATE INDEX IF NOT EXISTS orders_status_times ON orders(status, inspection_ends_at, ship_by);\n-- Payout and refund retries, and the ledger by kind.\nCREATE INDEX IF NOT EXISTS ledger_kind_status ON ledger(kind, status);\n-- Returns the courier is still carrying.\nCREATE INDEX IF NOT EXISTS returns_kind_status ON returns(kind, status);\n"
  },
  {
    "name": "0025_sms_direct.sql",
    "sql": "-- SMS sent straight to KudiSMS (emails still through Make.com): each channel is marked when it goes\n-- out, so a retry never sends the same SMS twice. provider_ref is KudiSMS's message id, cost its charge.\nALTER TABLE outbox ADD COLUMN sms_sent_at TEXT;\nALTER TABLE outbox ADD COLUMN email_sent_at TEXT;\nALTER TABLE outbox ADD COLUMN provider_ref TEXT;\nALTER TABLE outbox ADD COLUMN cost TEXT;\n"
  },
  {
    "name": "0026_transfer_accounts.sql",
    "sql": "-- Pay by bank transfer: a temporary account number for each payment attempt (Flutterwave dynamic\n-- virtual accounts). Every account keeps its own reference, so money sent to an older number is\n-- still matched to its order.\nALTER TABLE orders ADD COLUMN pay_method TEXT;        -- 'transfer' or 'card' (the buyer's latest choice)\nALTER TABLE orders ADD COLUMN payment_review TEXT;    -- JSON list of payments that need a person (wrong amount, paid twice)\n\nCREATE TABLE IF NOT EXISTS transfer_accounts (\n  id INTEGER PRIMARY KEY,\n  order_id INTEGER NOT NULL REFERENCES orders(id),\n  tx_ref TEXT NOT NULL UNIQUE,\n  bank_name TEXT,\n  account_number TEXT,\n  account_name TEXT,\n  amount INTEGER NOT NULL,\n  provider_ref TEXT,\n  status TEXT NOT NULL DEFAULT 'open',                -- open | paid | review\n  expires_at TEXT NOT NULL,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS transfer_accounts_order ON transfer_accounts(order_id, id);\nCREATE INDEX IF NOT EXISTS transfer_accounts_expiry ON transfer_accounts(status, expires_at);\n"
  },
  {
    "name": "0027_announcements.sql",
    "sql": "-- Announcements to sellers, buyers and team members: banners on their pages, SMS and email.\nCREATE TABLE IF NOT EXISTS announcements (\n  id INTEGER PRIMARY KEY,\n  kind TEXT NOT NULL,              -- 'service' (everyone) or 'marketing' (opted-in only)\n  audiences TEXT NOT NULL,         -- JSON list: sellers, buyers, team\n  channels TEXT NOT NULL,          -- JSON list: banner, sms, email\n  title TEXT NOT NULL,\n  body TEXT NOT NULL,\n  sms TEXT,\n  link_url TEXT,\n  created_by TEXT NOT NULL,\n  created_at TEXT NOT NULL,\n  ends_at TEXT,                    -- when the banner stops showing\n  stopped_at TEXT,\n  recipients INTEGER NOT NULL DEFAULT 0\n);\nCREATE INDEX IF NOT EXISTS announcements_live ON announcements(ends_at);\n\nALTER TABLE outbox ADD COLUMN announcement_id INTEGER;\nALTER TABLE outbox ADD COLUMN email_body TEXT;    -- when the email says more than the SMS\nALTER TABLE outbox ADD COLUMN sms_route TEXT;   -- 'bulk' for marketing texts (KudiSMS promotional route)\nCREATE INDEX IF NOT EXISTS outbox_announcement ON outbox(announcement_id, status);\n"
  },
  {
    "name": "0028_seller_inbox.sql",
    "sql": "-- The seller's notifications (the bell on their pages): personal messages such as the welcome, plus\n-- announcements for sellers. Read up to `notifications_seen_at`.\nCREATE TABLE IF NOT EXISTS notifications (\n  id INTEGER PRIMARY KEY,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  kind TEXT NOT NULL,                 -- 'welcome', \u2026\n  title TEXT NOT NULL,\n  body TEXT NOT NULL,\n  link_url TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS notifications_seller ON notifications(seller_id, id);\nALTER TABLE sellers ADD COLUMN notifications_seen_at TEXT;\n"
  },
  {
    "name": "0029_newsletter_and_html_email.sql",
    "sql": `-- HTML emails (the founder's welcome emails) and the newsletter (sign-up on the "Is it safe?" pages).
ALTER TABLE outbox ADD COLUMN email_html TEXT;

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,            -- buyer | seller | both
  source TEXT,                   -- check | quiz
  lang TEXT,
  consent_at TEXT NOT NULL,      -- when they ticked "I agree to receive TrustGap news and tips"
  unsubscribed_at TEXT,
  welcomed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_email ON newsletter_subscribers(email);
`
  },
  {
    "name": "0030_escrowpay.sql",
    "sql": "-- EscrowPay (bank-held funds at Rubies MFB): verified parties, one escrow transaction per order,\n-- signed webhook events, and sellers who trade as a registered business.\nALTER TABLE sellers ADD COLUMN seller_type TEXT NOT NULL DEFAULT 'individual';  -- individual | business\nALTER TABLE sellers ADD COLUMN cac_number TEXT;\nALTER TABLE sellers ADD COLUMN cac_company_type TEXT;                           -- rc | bn | it | lp | llp\nALTER TABLE sellers ADD COLUMN verified_business_name TEXT;\nALTER TABLE sellers ADD COLUMN escrow_party_id TEXT;                            -- PAR_\u2026 at EscrowPay\nALTER TABLE sellers ADD COLUMN escrow_payout_account_id TEXT;                   -- PAC_\u2026 at EscrowPay\nALTER TABLE sellers ADD COLUMN escrow_payout_account_for TEXT;                  -- the account number it was made for\n\nALTER TABLE orders ADD COLUMN escrow_txn_id TEXT;                               -- TXN_\u2026 at EscrowPay\nALTER TABLE orders ADD COLUMN buyer_party_id TEXT;\nCREATE INDEX IF NOT EXISTS orders_escrow_txn ON orders(escrow_txn_id);\n\n-- Buyers verified once (NIN or BVN with date of birth), remembered by phone number. No raw NIN/BVN.\nCREATE TABLE IF NOT EXISTS escrow_buyers (\n  phone TEXT PRIMARY KEY,\n  party_id TEXT NOT NULL,\n  verified_name TEXT,\n  id_type TEXT,\n  created_at TEXT NOT NULL\n);\n\n-- Every signed webhook EscrowPay sends, once (EscrowPay-Event-Id), with how it was handled.\nCREATE TABLE IF NOT EXISTS escrowpay_events (\n  id TEXT PRIMARY KEY,\n  type TEXT NOT NULL,\n  object_id TEXT,\n  delivery_id TEXT,\n  received_at TEXT NOT NULL,\n  processed_at TEXT,\n  error TEXT\n);\n"
  },
  {
    "name": "0031_deal_templates.sql",
    "sql": "-- Link templates: a seller's saved item, price, pickup, who-pays and timing choices, with their own\n-- copy of the photos. Each use creates a new link (its own token and reference); editing a template\n-- changes only links made after the edit. Never any buyer details.\nCREATE TABLE IF NOT EXISTS deal_templates (\n  id INTEGER PRIMARY KEY,\n  seller_id INTEGER NOT NULL REFERENCES sellers(id),\n  name TEXT NOT NULL,\n  fields TEXT NOT NULL,            -- JSON: the form values a new link starts from\n  photo_count INTEGER NOT NULL DEFAULT 0,\n  used_count INTEGER NOT NULL DEFAULT 0,\n  last_used_at TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL,\n  deleted_at TEXT\n);\nCREATE INDEX IF NOT EXISTS deal_templates_seller ON deal_templates(seller_id, deleted_at);\n\nCREATE TABLE IF NOT EXISTS template_photos (\n  template_id INTEGER NOT NULL REFERENCES deal_templates(id),\n  position INTEGER NOT NULL,\n  mime TEXT NOT NULL,\n  data BLOB NOT NULL,\n  sha256 TEXT,\n  bytes INTEGER,\n  phash TEXT,\n  created_at TEXT NOT NULL,\n  PRIMARY KEY (template_id, position)\n);\n\n-- Where a link came from: a template, or a copy of another link (for the seller's own records).\nALTER TABLE deals ADD COLUMN template_id INTEGER;\nALTER TABLE deals ADD COLUMN copied_from_deal_id INTEGER;\n"
  },
  {
    "name": "0032_resend.sql",
    "sql": "-- Emails sent through Resend: Resend's id for each one (Admin \u2192 Messages).\nALTER TABLE outbox ADD COLUMN email_ref TEXT;\n"
  },
  {
    "name": "0033_crm.sql",
    "sql": "-- Admin CRM. A contact is one person across TrustGap (seller, buyer, newsletter subscriber), keyed by\n-- their phone number (+234\u2026), or their email when there's no phone. The contacts themselves come from\n-- the existing tables; these hold what staff add: notes and emails sent (activity), tags, follow-ups.\nCREATE TABLE IF NOT EXISTS crm_activity (\n  id INTEGER PRIMARY KEY,\n  contact_key TEXT NOT NULL,\n  kind TEXT NOT NULL,            -- note | email | follow_up | campaign | stage\n  body TEXT NOT NULL,\n  author TEXT NOT NULL,\n  ref_id INTEGER,                -- outbox id (email), task id (follow-up), announcement id (campaign)\n  created_at TEXT NOT NULL\n);\nCREATE INDEX IF NOT EXISTS crm_activity_contact ON crm_activity(contact_key, id);\n\nCREATE TABLE IF NOT EXISTS crm_tags (\n  contact_key TEXT NOT NULL,\n  tag TEXT NOT NULL,\n  created_at TEXT NOT NULL,\n  PRIMARY KEY (contact_key, tag)\n);\n\n-- Follow-ups are team tasks linked to a contact.\nALTER TABLE tasks ADD COLUMN contact_key TEXT;\nCREATE INDEX IF NOT EXISTS tasks_contact ON tasks(contact_key, status);\n\n-- Group emails from the CRM go out as announcements (email only) to a filtered list.\nALTER TABLE announcements ADD COLUMN segment TEXT;\n"
  },
  {
    "name": "0034_escrowpay_payouts.sql",
    "sql": "-- EscrowPay: a release only moves money into TrustGap's EscrowPay wallet; the seller (or, while live\n-- refunds to the original transfer aren't available, the buyer) is then paid from the wallet with a\n-- payout. The release is made once per ledger row, so a retried payout never releases twice.\nALTER TABLE ledger ADD COLUMN escrow_release_id TEXT;\n\n-- An unpaid order's EscrowPay transaction is cancelled when the order times out. If the buyer comes\n-- back to pay, a new transaction is made (this count keeps its Idempotency-Key new).\nALTER TABLE orders ADD COLUMN escrow_txn_attempt INTEGER NOT NULL DEFAULT 0;\n\n-- A seller settling what they owe from their dashboard, by bank transfer to an account number for\n-- that payment only (an EscrowPay transaction whose whole amount goes to TrustGap's wallet).\nALTER TABLE debt_payments ADD COLUMN escrow_txn_id TEXT;\nALTER TABLE debt_payments ADD COLUMN charge INTEGER;\nALTER TABLE debt_payments ADD COLUMN bank_name TEXT;\nALTER TABLE debt_payments ADD COLUMN account_number TEXT;\nALTER TABLE debt_payments ADD COLUMN account_name TEXT;\nALTER TABLE debt_payments ADD COLUMN expires_at TEXT;\nALTER TABLE debt_payments ADD COLUMN test_url TEXT;\nCREATE INDEX IF NOT EXISTS debt_payments_escrow ON debt_payments(escrow_txn_id);\n"
  }
];

// src/lib/migrate.js
function splitStatements(sql) {
  return sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
}
__name(splitStatements, "splitStatements");
async function appliedMigrations(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)").run();
  const names = new Set((await db.prepare("SELECT name FROM _migrations").all()).results.map((r) => r.name));
  const wrangler = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'").first();
  if (wrangler) for (const r of (await db.prepare("SELECT name FROM d1_migrations").all()).results) names.add(r.name);
  return names;
}
__name(appliedMigrations, "appliedMigrations");
async function migrate(db) {
  let applied = await appliedMigrations(db);
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    const statements = splitStatements(m.sql).map((s) => db.prepare(s));
    statements.push(db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").bind(m.name, (/* @__PURE__ */ new Date()).toISOString()));
    try {
      await db.batch(statements);
    } catch (err) {
      applied = await appliedMigrations(db);
      if (!applied.has(m.name)) throw new Error(`Database setup (${m.name}) failed: ${err.message}`);
    }
  }
}
__name(migrate, "migrate");
var ready = /* @__PURE__ */ new WeakMap();
function ensureSchema(env) {
  if (!env.DB) return Promise.reject(new Error("No D1 binding called DB. Add it under Settings \u2192 Bindings."));
  let p2 = ready.get(env.DB);
  if (!p2) {
    p2 = migrate(env.DB).catch((err) => {
      ready.delete(env.DB);
      throw err;
    });
    ready.set(env.DB, p2);
  }
  return p2;
}
__name(ensureSchema, "ensureSchema");

// src/routes/public.js
init_http();

// src/lib/money.js
function nairaToKobo(input) {
  const s = String(input ?? "").replace(/[,\s₦]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
__name(nairaToKobo, "nairaToKobo");
function formatNaira(kobo) {
  const naira2 = kobo / 100;
  return "\u20A6" + naira2.toLocaleString("en-NG", {
    minimumFractionDigits: kobo % 100 ? 2 : 0,
    maximumFractionDigits: 2
  });
}
__name(formatNaira, "formatNaira");
function platformFee(itemPriceKobo, fee) {
  const tier = fee.tierKobo || Infinity;
  const above = Math.max(0, itemPriceKobo - tier);
  const raw = ((itemPriceKobo - above) * fee.percent + above * (fee.percentAbove ?? fee.percent)) / 100;
  const pf = Math.max(fee.minKobo, Math.round(raw));
  return fee.maxKobo ? Math.min(fee.maxKobo, pf) : pf;
}
__name(platformFee, "platformFee");
function deliveryPrice(courierKobo, margin) {
  if (!margin?.percent) return courierKobo;
  const m = Math.round(courierKobo * margin.percent / 100);
  return Math.ceil((courierKobo + (margin.capKobo ? Math.min(m, margin.capKobo) : m)) / 100) * 100;
}
__name(deliveryPrice, "deliveryPrice");
function disputeFee(itemPriceKobo, d) {
  if (!d?.maxKobo) return 0;
  return Math.min(d.maxKobo, Math.max(d.minKobo, Math.round(itemPriceKobo * d.percent / 100 / 100) * 100));
}
__name(disputeFee, "disputeFee");
var ceilNaira = /* @__PURE__ */ __name((kobo) => Math.ceil(kobo / 100) * 100, "ceilNaira");
function processingFee({ itemPrice, buyerDelivery, platform, buyerShare }, processing) {
  const r = processing.percent / 100;
  const roundingAllowance = buyerShare === 0.5 ? 200 : 0;
  const pr = (r * (itemPrice + buyerDelivery + buyerShare * platform + roundingAllowance) + processing.payoutFeeKobo) / (1 - r * buyerShare);
  return ceilNaira(processing.capKobo ? Math.min(pr, processing.capKobo + processing.payoutFeeKobo) : pr);
}
__name(processingFee, "processingFee");
var buyerPart = /* @__PURE__ */ __name((payer, amount) => payer === "buyer" ? amount : payer === "split" ? Math.ceil(amount / 200) * 100 : 0, "buyerPart");
function splitCharges({ itemPrice, deliveryFee, deliveryPayer, feePayer, platformFee: pf, processingFee: pr }) {
  const buyerDelivery = buyerPart(deliveryPayer, deliveryFee);
  const buyerPlatformShare = buyerPart(feePayer, pf);
  const buyerProcessingShare = buyerPart(feePayer, pr);
  const buyerFeeShare = buyerPlatformShare + buyerProcessingShare;
  return {
    itemPrice,
    deliveryFee,
    platformFee: pf,
    processingFee: pr,
    buyerPlatformShare,
    buyerProcessingShare,
    buyerFeeShare,
    sellerFeeShare: pf + pr - buyerFeeShare,
    buyerDelivery,
    sellerDelivery: deliveryFee - buyerDelivery,
    buyerTotal: itemPrice + buyerDelivery + buyerFeeShare,
    sellerPayout: itemPrice - (deliveryFee - buyerDelivery) - (pf + pr - buyerFeeShare)
  };
}
__name(splitCharges, "splitCharges");

// src/lib/states.js
var STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara"
];
var ALIASES = { abuja: "FCT", "federal capital territory": "FCT", "fct abuja": "FCT", "abuja fct": "FCT", nassarawa: "Nasarawa" };
function normaliseState(input) {
  const s = String(input ?? "").trim().toLowerCase().replace(/\s+state$/, "").replace(/\s+/g, " ");
  if (!s) return null;
  if (ALIASES[s]) return ALIASES[s];
  return STATES.find((st) => st.toLowerCase() === s) || null;
}
__name(normaliseState, "normaliseState");

// src/routes/public.js
init_crypto();

// src/lib/terms.js
init_crypto();
var TERMS_VERSION = "2026-10-pilot-1";
var TOS_VERSION = "2026-11-06";
var TOS_DOCUMENTS = {
  seller: ["legal/terms.html", "legal/seller-terms.html", "legal/privacy.html"],
  buyer: ["legal/terms.html", "legal/disputes.html", "legal/privacy.html"]
};
var yes = /* @__PURE__ */ __name((v) => v === true || v === "yes", "yes");
var acceptedTerms = /* @__PURE__ */ __name((input) => yes(input?.terms_accepted), "acceptedTerms");
var RULES2 = /* @__PURE__ */ __name((deal) => [
  "Your payment is held by TrustGap. The seller is not paid until the item is delivered and the inspection period ends.",
  "Check the item at the door. Only give the rider your 4-digit delivery PIN if it matches this description.",
  `After delivery you have ${deal.inspection_hours % 24 === 0 && deal.inspection_hours > 24 ? `${deal.inspection_hours / 24} days` : `${deal.inspection_hours} hours`} (set by the seller for this deal) to report a hidden problem. If you report nothing, the payment is expected to be released to the seller when that time ends. A report holds it for review.`,
  `If the seller does not hand the item to the courier within ${deal.delivery_days} day(s), you get a full refund.`,
  "Wrong, fake, damaged or not-as-described item: the item goes back to the seller and you get a full refund.",
  "If you refuse a correct item, the cost of delivery and return may be deducted from your refund. Every deduction is shown to you in writing.",
  "Disputes are decided by TrustGap staff using evidence from both sides and the courier. You can appeal once by replying to the decision.",
  ...deal.dispute_fee ? [`If TrustGap decides a dispute, whoever is found at fault (buyer or seller) pays a dispute fee of ${formatNaira(deal.dispute_fee)}. No fee is charged when the courier is at fault or no one is.`] : []
], "RULES");
async function snapshotTerms(deal, seller, photoHashes = [], promo = null, acknowledgedAt = null, tosAcceptedAt = null) {
  const terms = {
    version: TERMS_VERSION,
    deal_token: deal.token,
    seller: { business_name: seller.business_name, identity_verified: Boolean(seller.identity_verified_at) },
    item: {
      title: deal.item_title,
      description: deal.item_description,
      condition: deal.item_condition,
      quantity: deal.quantity,
      photos_sha256: photoHashes
    },
    money: {
      item_price: deal.item_price,
      delivery_fee: deal.delivery_fee,
      delivery_payer: deal.delivery_payer,
      dispute_fee: deal.dispute_fee || 0,
      platform_fee: deal.platform_fee,
      processing_fee: deal.processing_fee,
      fee_payer: deal.fee_payer,
      promo_code: promo?.code || deal.promo_code || null,
      promo_discount: promo?.discount || 0,
      buyer_total: deal.buyer_total - (promo?.discount || 0)
    },
    delivery: {
      address: deal.delivery_address,
      landmark: deal.delivery_landmark,
      state: deal.delivery_state,
      ships_from: deal.pickup_state,
      ship_within_days: deal.delivery_days,
      weight_kg: deal.weight_kg
    },
    inspection_hours: deal.inspection_hours,
    rules: RULES2(deal),
    // The change-of-mind notice the buyer accepted in a pop-up before continuing (exact wording).
    buyer_acknowledgement: acknowledgedAt && { text: fillConsent("buyer", deal.delivery_fee, deal.dispute_fee), at: acknowledgedAt },
    // The buyer ticked "I agree to the TrustGap Terms of Service" in step 1.
    terms_of_service: tosAcceptedAt && { version: TOS_VERSION, documents: TOS_DOCUMENTS.buyer, at: tosAcceptedAt }
  };
  const json2 = JSON.stringify(terms);
  return { json: json2, hash: await sha256Hex(json2) };
}
__name(snapshotTerms, "snapshotTerms");
var CONSENTS = {
  seller: {
    title: "One last check before you send the link",
    body: "Thank you for selling safely. Please make sure the item is in good condition, exactly as you agreed with the buyer. If the buyer reports a problem and TrustGap finds the item wasn\u2019t as described, the buyer is refunded and you pay for the delivery there and back: twice the delivery fee ({fee}), plus the dispute fee ({dispute}). An honest, careful description protects you too.",
    confirm: "Yes, the item is as agreed"
  },
  buyer: {
    title: "Before you pay: one important thing",
    body: "We want this deal to go well for you. If the item arrives wrong, damaged, fake or not as described, you get a full refund and we\u2019ll help you through it. But once you pay, the seller sends the item, so if you change your mind, or refuse an item that matches this description, the delivery there and back is paid from your refund: twice the delivery fee ({fee}), plus the dispute fee ({dispute}) if TrustGap has to decide it. If you\u2019re unsure about anything, ask the seller first. It\u2019s completely fine to wait.",
    confirm: "I understand. Continue"
  }
};
var fillConsentBody = /* @__PURE__ */ __name((body, deliveryFeeKobo, disputeFeeKobo = 0) => (disputeFeeKobo ? body.replace("{dispute}", formatNaira(disputeFeeKobo)) : body.replace(/, plus the dispute fee \(\{dispute\}\)( if TrustGap has to decide it)?/, "")).replace("{fee}", formatNaira(2 * deliveryFeeKobo)), "fillConsentBody");
var fillConsent = /* @__PURE__ */ __name((who, deliveryFeeKobo, disputeFeeKobo = 0) => `${CONSENTS[who].title} ${fillConsentBody(CONSENTS[who].body, deliveryFeeKobo, disputeFeeKobo)}`, "fillConsent");

// src/core/sellers.js
init_db();
init_crypto();

// src/lib/names.js
var tokens = /* @__PURE__ */ __name((name) => String(name || "").toUpperCase().replace(/[^A-Z\s-]/g, " ").split(/[\s-]+/).filter((t) => t.length > 1), "tokens");
function namesMatch(typedName, accountName) {
  const typed = tokens(typedName);
  const account = new Set(tokens(accountName));
  if (typed.length < 2 || account.size === 0) return false;
  const overlap = typed.filter((t) => account.has(t)).length;
  return overlap >= Math.min(2, account.size);
}
__name(namesMatch, "namesMatch");
var BUSINESS_WORDS = /* @__PURE__ */ new Set([
  "LTD",
  "LIMITED",
  "PLC",
  "NIG",
  "NIGERIA",
  "ENTERPRISE",
  "ENTERPRISES",
  "ENT",
  "VENTURE",
  "VENTURES",
  "COMPANY",
  "CO",
  "INC",
  "LLP",
  "LP",
  "GLOBAL",
  "INTL",
  "INTERNATIONAL",
  "AND",
  "THE",
  "SERVICES",
  "RC",
  "BN"
]);
var businessTokens = /* @__PURE__ */ __name((name) => tokens(String(name || "").replace(/&/g, " AND ")).filter((t) => !BUSINESS_WORDS.has(t)), "businessTokens");
function businessNamesMatch(registeredName, accountName) {
  const reg = businessTokens(registeredName);
  const acct = new Set(businessTokens(accountName));
  if (!reg.length || !acct.size) return false;
  const overlap = reg.filter((t) => acct.has(t)).length;
  return overlap >= Math.min(2, reg.length, acct.size);
}
__name(businessNamesMatch, "businessNamesMatch");

// src/core/sellers.js
init_common();

// src/core/inbox.js
init_db();
init_common();

// src/core/announcements.js
init_db();
init_crypto();
init_common();
var AUDIENCES = { sellers: "Sellers", buyers: "Buyers", subscribers: "Newsletter subscribers", team: "Team members" };
var CHANNELS = { banner: "Banner on their page", sms: "SMS", email: "Email" };
var PAID = "('awaiting_payment', 'cancelled')";
var SMS_PAGE = 160;
var firstName = /* @__PURE__ */ __name((full) => String(full || "").trim().split(/\s+/)[0] || "", "firstName");
function personalise(text, person = {}) {
  if (!text) return text;
  const first2 = person.first_name || "there";
  return String(text).replace(/\{\s*first_?name\s*\}/gi, first2).replace(/\{\s*business_?name\s*\}/gi, person.business_name || first2).replace(/\{\s*name\s*\}/gi, first2);
}
__name(personalise, "personalise");
var parseList = /* @__PURE__ */ __name((v, allowed) => [...new Set((Array.isArray(v) ? v : String(v || "").split(",")).map((x) => String(x).trim()).filter((x) => allowed[x]))], "parseList");
var smsPages = /* @__PURE__ */ __name((text) => Math.max(1, Math.ceil(text.length / (text.length > SMS_PAGE ? 153 : SMS_PAGE))), "smsPages");
var OPT_OUT_PREFIX = "unsub:";
async function optOutToken(ctx, who) {
  return `${who}.${(await hmac(ctx.config.appSecret, OPT_OUT_PREFIX + who)).slice(0, 10)}`;
}
__name(optOutToken, "optOutToken");
var optOutUrl = /* @__PURE__ */ __name(async (ctx, who) => `${ctx.config.apiUrl}/u/${await optOutToken(ctx, who)}`, "optOutUrl");
async function readOptOut(ctx, token) {
  const [who, sig] = String(token || "").split(".");
  if (!/^[sbl]\d+$/.test(who || "") || !sig) return null;
  return await optOutToken(ctx, who) === `${who}.${sig}` ? who : null;
}
__name(readOptOut, "readOptOut");
async function optOut(ctx, who) {
  const id = Number(who.slice(1));
  let phone = null, email = null, kind = "buyer";
  if (who[0] === "l") {
    const n = await first(ctx.env, "SELECT phone, email FROM newsletter_subscribers WHERE id = ?", id);
    ({ phone = null, email = null } = n || {});
    kind = "subscriber";
  } else if (who[0] === "s") {
    const s = await first(ctx.env, "SELECT phone, email FROM sellers WHERE id = ?", id);
    ({ phone = null, email = null } = s || {});
    kind = "seller";
  } else {
    const o = await first(ctx.env, "SELECT buyer_phone, buyer_email FROM orders WHERE id = ?", id);
    phone = o?.buyer_phone || null;
    email = o?.buyer_email || null;
  }
  const now = iso(ctx.now());
  const mail = email ? String(email).toLowerCase() : "";
  if (who[0] === "l") await run(ctx.env, "UPDATE newsletter_subscribers SET unsubscribed_at = ? WHERE id = ? AND unsubscribed_at IS NULL", now, id);
  if (who[0] === "s") await run(ctx.env, "UPDATE sellers SET marketing_opt_in_at = NULL WHERE id = ?", id);
  if (phone || mail) {
    await run(ctx.env, "UPDATE newsletter_subscribers SET unsubscribed_at = ? WHERE unsubscribed_at IS NULL AND (phone = ? OR LOWER(email) = ?)", now, phone || "", mail);
    await run(ctx.env, "UPDATE sellers SET marketing_opt_in_at = NULL WHERE phone = ? OR LOWER(email) = ?", phone || "", mail);
    await run(ctx.env, "UPDATE orders SET buyer_marketing_opt_in_at = NULL WHERE buyer_phone = ? OR LOWER(buyer_email) = ?", phone || "", mail);
  }
  return kind;
}
__name(optOut, "optOut");
async function people(ctx, { kind, audiences }) {
  const marketing = kind === "marketing";
  const out = [];
  if (audiences.includes("sellers")) {
    for (const s of await all(ctx.env, `SELECT id, phone, email, full_name, business_name FROM sellers WHERE phone_verified_at IS NOT NULL
        ${marketing ? "AND marketing_opt_in_at IS NOT NULL AND suspended_at IS NULL" : ""}`)) {
      out.push({ who: `s${s.id}`, audience: "sellers", phone: s.phone, email: s.email, first_name: firstName(s.full_name), business_name: s.business_name });
    }
  }
  if (audiences.includes("buyers")) {
    for (const o of await all(ctx.env, `SELECT id, buyer_phone, buyer_email, buyer_name, buyer_marketing_opt_in_at FROM orders
        WHERE id IN (SELECT MAX(id) FROM orders WHERE status NOT IN ${PAID} GROUP BY buyer_phone)`)) {
      if (marketing && !o.buyer_marketing_opt_in_at) continue;
      out.push({ who: `b${o.id}`, audience: "buyers", phone: o.buyer_phone, email: o.buyer_email, first_name: firstName(o.buyer_name) });
    }
  }
  if (audiences.includes("subscribers")) {
    for (const n of await all(ctx.env, "SELECT id, phone, email, name FROM newsletter_subscribers WHERE unsubscribed_at IS NULL")) {
      out.push({ who: `l${n.id}`, audience: "subscribers", phone: n.phone, email: n.email, first_name: firstName(n.name) });
    }
  }
  if (audiences.includes("team") && !marketing) {
    for (const t of await all(ctx.env, "SELECT id, phone, email, name FROM staff WHERE disabled_at IS NULL")) {
      out.push({ who: `t${t.id}`, audience: "team", phone: t.phone, email: t.email, first_name: firstName(t.name) });
    }
  }
  const seen = /* @__PURE__ */ new Set();
  return out.filter((p2) => {
    const key = p2.phone || p2.email;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
__name(people, "people");
function readInput(input) {
  const kind = input.kind === "marketing" ? "marketing" : "service";
  const audiences = parseList(input.audiences, AUDIENCES).filter((a) => !(kind === "marketing" && a === "team"));
  if (!audiences.length) throw new UserError(kind === "marketing" ? "Choose sellers and/or buyers (offers are never sent to the team)." : "Choose who it\u2019s for.");
  const channels = parseList(input.channels, CHANNELS);
  if (!channels.length) throw new UserError("Choose at least one way to send it.");
  const title = requireLength(input.title, "Title", 3, 80);
  const body = requireLength(input.body, "Message", 5, 1e3);
  const sms = channels.includes("sms") ? requireLength(input.sms || `${title}. ${body}`, "SMS text", 5, 450) : null;
  const link = str(input.link_url);
  if (link && !/^https:\/\/\S+$/.test(link)) throw new UserError("The link must start with https://");
  const days = Math.min(Math.max(Number(input.banner_days) || 14, 1), 90);
  return { kind, audiences, channels, title, body, sms, link: link || null, days };
}
__name(readInput, "readInput");
async function smsText(ctx, a, who, person = {}) {
  const text = `TrustGap: ${personalise(a.sms, person).replace(/^TrustGap:\s*/i, "")}`;
  return a.kind === "marketing" && /^[sb]/.test(who) || /^l/.test(who) ? `${text} Stop: ${await optOutUrl(ctx, who)}` : text;
}
__name(smsText, "smsText");
async function emailText(ctx, a, who, person = {}) {
  const lines = [personalise(a.body, person)];
  if (a.link) lines.push("", a.link);
  if (a.kind === "marketing" && /^[sb]/.test(who) || /^l/.test(who)) lines.push("", `Don\u2019t want these? Stop them here: ${await optOutUrl(ctx, who)}`);
  return lines.join("\n");
}
__name(emailText, "emailText");
async function previewAnnouncement(ctx, input) {
  const a = readInput(input);
  const list2 = await people(ctx, a);
  const byAudience = Object.fromEntries(a.audiences.map((x) => [x, list2.filter((p2) => p2.audience === x).length]));
  const smsTo = a.channels.includes("sms") ? list2.filter((p2) => p2.phone).length : 0;
  const emailTo = a.channels.includes("email") ? list2.filter((p2) => p2.email).length : 0;
  const sampleTo = list2.find((p2) => p2.phone) || {};
  const sample = a.sms ? await smsText(ctx, a, sampleTo.who || (a.kind === "marketing" ? "s1" : "t1"), sampleTo) : null;
  const pages = sample ? smsPages(sample) : 0;
  const balance2 = JSON.parse((await first(ctx.env, "SELECT value FROM meta WHERE key = 'kudisms_balance'"))?.value || "null");
  const cost = Math.round(smsTo * pages * ctx.config.smsPriceNaira);
  const perRun = ctx.config.announcePerRun;
  return {
    ...a,
    people: list2.length,
    by_audience: byAudience,
    sms_to: smsTo,
    email_to: emailTo,
    sms_sample: sample,
    sample_name: sampleTo.first_name || null,
    sms_pages: pages,
    sms_cost_naira: cost,
    sms_balance: balance2?.balance || null,
    low_credit: balance2 ? Number(String(balance2.balance).replace(/[^\d.]/g, "")) < cost : false,
    email_ready: Boolean(ctx.env.MAKE_WEBHOOK_URL || String(ctx.env.RESEND_API_KEY || "").trim()),
    minutes: smsTo || emailTo ? Math.ceil(Math.max(smsTo, emailTo) / perRun) * 5 : 0
  };
}
__name(previewAnnouncement, "previewAnnouncement");
async function sendAnnouncement(ctx, input, by) {
  const a = readInput(input);
  if (input.confirm !== true) throw new UserError("Confirm the send first.");
  const now = ctx.now();
  const list2 = await people(ctx, a);
  const id = await insert(ctx.env, "announcements", {
    kind: a.kind,
    audiences: JSON.stringify(a.audiences),
    channels: JSON.stringify(a.channels),
    title: a.title,
    body: a.body,
    sms: a.sms,
    link_url: a.link,
    created_by: by,
    created_at: iso(now),
    ends_at: a.channels.includes("banner") ? iso(new Date(now.getTime() + a.days * 864e5)) : iso(now),
    recipients: list2.length
  });
  const wantSms = a.channels.includes("sms"), wantEmail = a.channels.includes("email");
  const rows = [];
  for (const p2 of list2) {
    const phone = wantSms ? p2.phone : null, email = wantEmail ? p2.email : null;
    if (!phone && !email) continue;
    rows.push(insertStmt(ctx.env, "outbox", {
      event: `announcement_${a.kind}`,
      announcement_id: id,
      to_phone: phone,
      to_email: email,
      sms: phone ? await smsText(ctx, a, p2.who, p2) : await emailText(ctx, a, p2.who, p2),
      // The email body (Make uses `sms` as the email body when there's no phone); see providers/notify/make.js.
      email_subject: email ? personalise(a.title, p2) : null,
      email_body: email ? await emailText(ctx, a, p2.who, p2) : null,
      sms_route: a.kind === "marketing" ? "bulk" : null,
      status: "queued",
      created_at: iso(now)
    }));
  }
  for (let i = 0; i < rows.length; i += 50) await ctx.env.DB.batch(rows.slice(i, i + 50));
  ctx.waitUntil(sendQueued(ctx));
  return { id, queued: rows.length, people: list2.length };
}
__name(sendAnnouncement, "sendAnnouncement");
async function testAnnouncement(ctx, input, who) {
  const a = readInput(input);
  const phone = a.channels.includes("sms") ? str(input.test_phone) || who.staff?.phone || ctx.config.adminAlertPhone || null : null;
  const email = a.channels.includes("email") ? str(input.test_email) || who.staff?.email || null : null;
  if (!phone && !email) throw new UserError("Type a phone number or email for the test.");
  const { normalisePhone: normalisePhone2 } = await Promise.resolve().then(() => (init_common(), common_exports));
  const me = { first_name: firstName(who.staff?.name || ""), business_name: who.staff ? null : "Your business" };
  const id = await insert(ctx.env, "outbox", {
    event: "announcement_test",
    to_phone: phone ? normalisePhone2(phone) : null,
    to_email: email,
    sms: phone ? await smsText(ctx, a, a.kind === "marketing" ? "s0" : "t0", me) : await emailText(ctx, a, "s0", me),
    email_subject: email ? `[Test] ${personalise(a.title, me)}` : null,
    email_body: email ? await emailText(ctx, a, a.kind === "marketing" ? "s0" : "t0", me) : null,
    sms_route: a.kind === "marketing" ? "bulk" : null,
    status: "pending",
    created_at: iso(ctx.now())
  });
  await deliver(ctx, id);
  const row = await first(ctx.env, "SELECT status, last_error FROM outbox WHERE id = ?", id);
  return { status: row.status, error: row.last_error, phone, email };
}
__name(testAnnouncement, "testAnnouncement");
async function sendQueued(ctx, limit = ctx.config.announcePerRun) {
  const ids = (await all(ctx.env, "SELECT id FROM outbox WHERE status = 'queued' ORDER BY id LIMIT ?", limit)).map((r) => r.id);
  if (!ids.length) return 0;
  await run(ctx.env, `UPDATE outbox SET status = 'pending' WHERE status = 'queued' AND id IN (${ids.map(() => "?").join(",")})`, ...ids);
  for (const id of ids) {
    try {
      await deliver(ctx, id);
    } catch (err) {
      console.error("announcement send failed", id, err.message);
    }
  }
  return ids.length;
}
__name(sendQueued, "sendQueued");
async function stopAnnouncement(ctx, id) {
  const a = await first(ctx.env, "SELECT * FROM announcements WHERE id = ?", Number(id));
  if (!a) throw new UserError("Announcement not found.", 404);
  const now = iso(ctx.now());
  await run(ctx.env, "UPDATE announcements SET stopped_at = COALESCE(stopped_at, ?), ends_at = ? WHERE id = ?", now, now, a.id);
  const left = await run(ctx.env, "UPDATE outbox SET status = 'stopped' WHERE announcement_id = ? AND status = 'queued'", a.id);
  return { stopped: true, not_sent: left.meta.changes };
}
__name(stopAnnouncement, "stopAnnouncement");
var view = /* @__PURE__ */ __name((a, counts = {}) => ({
  id: a.id,
  kind: a.kind,
  audiences: JSON.parse(a.audiences),
  channels: JSON.parse(a.channels),
  title: a.title,
  body: a.body,
  sms: a.sms,
  link_url: a.link_url,
  created_by: a.created_by,
  created_at: a.created_at,
  ends_at: a.ends_at,
  stopped_at: a.stopped_at,
  recipients: a.recipients,
  counts
}), "view");
async function listAnnouncements(ctx) {
  const rows = await all(ctx.env, "SELECT * FROM announcements ORDER BY id DESC LIMIT 100");
  const counts = await all(ctx.env, "SELECT announcement_id id, status, COUNT(*) n FROM outbox WHERE announcement_id IS NOT NULL GROUP BY announcement_id, status");
  return rows.map((a) => view(a, Object.fromEntries(counts.filter((c) => c.id === a.id).map((c) => [c.status, c.n]))));
}
__name(listAnnouncements, "listAnnouncements");
async function bannersFor(ctx, audience, { optedIn = false, person = {} } = {}) {
  const rows = await all(ctx.env, `SELECT * FROM announcements WHERE ends_at > ? AND stopped_at IS NULL AND channels LIKE '%"banner"%'
      AND audiences LIKE ? ORDER BY id DESC LIMIT 3`, iso(ctx.now()), `%"${audience}"%`);
  return rows.filter((a) => a.kind === "service" || optedIn).map((a) => ({ id: a.id, kind: a.kind, title: personalise(a.title, person), body: personalise(a.body, person), link_url: a.link_url, created_at: a.created_at }));
}
__name(bannersFor, "bannersFor");

// src/core/inbox.js
async function sellerInbox(ctx, seller) {
  const now = iso(ctx.now());
  const seen = seller.notifications_seen_at || "";
  const me = { first_name: firstName(seller.full_name), business_name: seller.business_name };
  const personal = await all(ctx.env, "SELECT * FROM notifications WHERE seller_id = ? ORDER BY id DESC LIMIT 30", seller.id);
  const announced = await all(
    ctx.env,
    `SELECT * FROM announcements WHERE stopped_at IS NULL AND audiences LIKE '%"sellers"%'
      AND (created_at >= ? OR ends_at > ?) ${seller.marketing_opt_in_at ? "" : "AND kind = 'service'"} ORDER BY id DESC LIMIT 30`,
    seller.created_at || "",
    now
  );
  const items = [
    ...personal.map((n) => ({ key: `n${n.id}`, kind: n.kind === "welcome" ? "welcome" : "service", title: n.title, body: n.body, link_url: n.link_url, created_at: n.created_at, banner: true })),
    ...announced.map((a) => ({
      key: `a${a.id}`,
      kind: a.kind,
      title: personalise(a.title, me),
      body: personalise(a.body, me),
      link_url: a.link_url,
      created_at: a.created_at,
      banner: a.channels.includes('"banner"') && a.ends_at > now
    }))
  ].sort((x, y) => x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : 0).slice(0, 40).map((x) => ({ ...x, unread: x.created_at > seen }));
  return {
    items,
    unread: items.filter((x) => x.unread).length,
    banner: items.find((x) => x.unread && x.banner) || null
  };
}
__name(sellerInbox, "sellerInbox");
async function markSeen(ctx, seller, upTo) {
  const now = iso(ctx.now());
  const t = upTo && !Number.isNaN(new Date(upTo).getTime()) ? iso(new Date(upTo)) : now;
  const at = t > now ? now : t;
  await run(ctx.env, "UPDATE sellers SET notifications_seen_at = ? WHERE id = ? AND (notifications_seen_at IS NULL OR notifications_seen_at < ?)", at, seller.id, at);
  return { seen_at: at };
}
__name(markSeen, "markSeen");
async function welcomeSeller(ctx, sellerId, businessName, fullName = "") {
  const first2 = firstName(fullName);
  await insert(ctx.env, "notifications", {
    seller_id: sellerId,
    kind: "welcome",
    title: `Welcome to TrustGap, ${businessName}! \u{1F389}`,
    body: `${first2 ? `Hi ${first2}, we\u2019re glad you\u2019re here. ` : ""}Your buyers can now pay ${businessName} safely: their money is held until they have the item, and you\u2019re paid after delivery.
To get started: add the bank account you want to be paid into, verify your identity, then create your first payment link and share it on WhatsApp or Instagram.
Notifications from TrustGap will always be here, under the bell.`,
    link_url: `${ctx.config.siteUrl}/seller/settings.html`,
    created_at: iso(ctx.now())
  });
}
__name(welcomeSeller, "welcomeSeller");

// src/emails/founder.js
var NAVY2 = "#0B1B3D";
var INK2 = "#1F2A44";
var MUTED2 = "#4A5878";
var GOLD2 = "#F4B740";
var BG2 = "#F4F7FC";
var LINE2 = "#DCE3EF";
var esc2 = /* @__PURE__ */ __name((s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]), "esc");
var STORY = [
  "When I moved into my new apartment, I needed some kitchen items, so I went looking on Facebook Marketplace. One vendor had a full kitchen set with everything I needed, all for \u20A635,000. The price was what caught my eye.",
  "I messaged her, and we agreed on the deal. Then she said I had to pay first, plus delivery, before she would send anything. I almost sent the money. Then a thought stopped me: an item this cheap could not be real. So I walked away.",
  "Later, it hit me. Maybe she was a scammer. Or maybe she was honest, and I just had no way to know, and she had no way to show me. There was a gap in trust between us, and it stopped a deal that might have been good for both of us.",
  "That is why I built TrustGap. It isn\u2019t here to label anyone a scammer. It is here to close the trust gap that stops honest people from doing business online."
];
var button = /* @__PURE__ */ __name((href, label, primary = true) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0"><tr>
  <td style="border-radius:10px;background:${primary ? NAVY2 : "#FFFFFF"};${primary ? "" : `border:2px solid ${NAVY2};`}">
  <a href="${esc2(href)}" style="display:inline-block;padding:13px 22px;font:600 16px Arial,Helvetica,sans-serif;color:${primary ? "#FFFFFF" : NAVY2};text-decoration:none;border-radius:10px">${esc2(label)}</a></td></tr></table>`, "button");
var bullets = /* @__PURE__ */ __name((items) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">${items.map(([icon, title, text]) => `<tr>
  <td valign="top" style="width:34px;padding:8px 0;font-size:20px;line-height:24px">${icon}</td>
  <td valign="top" style="padding:8px 0;font:15px/23px Arial,Helvetica,sans-serif;color:${INK2}"><strong style="color:${NAVY2}">${esc2(title)}</strong><br>${esc2(text)}</td></tr>`).join("")}</table>`, "bullets");
var p = /* @__PURE__ */ __name((text, extra = "") => `<p style="margin:0 0 14px;font:16px/25px Arial,Helvetica,sans-serif;color:${INK2};${extra}">${text}</p>`, "p");
function layout(ctx, { preheader, heading, body, footer }) {
  const site = ctx.config.siteUrl;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc2(heading)}</title></head>
<body style="margin:0;padding:0;background:${BG2}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc2(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BG2}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid ${LINE2}">
  <tr><td style="background:${NAVY2};padding:20px 28px;font:700 24px Arial,Helvetica,sans-serif;color:#FFFFFF">Trust<span style="font-weight:400">Gap</span>
    <span style="float:right;font:600 12px Arial,Helvetica,sans-serif;color:${GOLD2};padding-top:8px">\u{1F512} Payment secured</span></td></tr>
  <tr><td style="padding:28px 28px 8px">
    <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
      <td style="padding-right:14px"><img src="${esc2(site)}/assets/images/founder.png" width="64" height="64" alt="Tubalcain M., founder of TrustGap" style="display:block;border-radius:50%;border:3px solid ${GOLD2}"></td>
      <td style="font:14px/20px Arial,Helvetica,sans-serif;color:${MUTED2}"><strong style="color:${NAVY2};font-size:15px">Tubalcain M.</strong><br>Founder, TrustGap</td></tr></table>
    <h1 style="margin:22px 0 14px;font:700 24px/31px Arial,Helvetica,sans-serif;color:${NAVY2}">${esc2(heading)}</h1>
    ${body}
  </td></tr>
  <tr><td style="padding:4px 28px 26px">
    ${p("With you,", "margin-bottom:4px")}
    <img src="${esc2(site)}/assets/images/founder.png" width="120" height="120" alt="" style="display:block;border-radius:12px;margin:10px 0">
    ${p(`<strong style="color:${NAVY2}">Tubalcain M.</strong><br><span style="color:${MUTED2};font-size:14px">Founder, TrustGap</span>`)}
  </td></tr>
  <tr><td style="background:${BG2};padding:18px 28px;font:12px/18px Arial,Helvetica,sans-serif;color:${MUTED2}">
    ${footer}<br>TrustGap: payment protection and delivery for WhatsApp, Instagram and Facebook deals in Nigeria.
    <a href="${esc2(site)}" style="color:${MUTED2}">${esc2(site.replace(/^https?:\/\//, ""))}</a></td></tr>
</table></td></tr></table></body></html>`;
}
__name(layout, "layout");
var storyHtml = /* @__PURE__ */ __name(() => STORY.map((s) => p(esc2(s))).join(""), "storyHtml");
function sellerWelcomeEmail(ctx, { firstName: firstName2, businessName }) {
  const site = ctx.config.siteUrl, first2 = firstName2 || "there";
  const subject = `Welcome to TrustGap, ${first2}: a note from our founder`;
  const benefits = [
    ["\u{1F91D}", "More buyers say yes", `Buyers don\u2019t have to \u201Cpay first and pray\u201D. Their money is held by TrustGap until they have the item, so they can buy from ${businessName || "you"} with confidence.`],
    ["\u{1F4B0}", "You\u2019re protected too", "Once a buyer pays, the money is secured for the order before you send anything. You\u2019re paid after delivery and the buyer\u2019s inspection."],
    ["\u{1F69A}", "We handle delivery", "Book a pickup from your dashboard. Our courier partner collects and delivers, and both of you can track it. No running around."],
    ["\u2696\uFE0F", "Clear rules if something goes wrong", "Both sides agree the rules before paying, and problems are handled fairly, with evidence from both sides."]
  ];
  const body = `${p(`Hi ${esc2(first2)},`)}
    ${p(`Welcome to TrustGap${businessName ? `, and welcome to <strong>${esc2(businessName)}</strong>` : ""}. Before you create your first payment link, I want to tell you why TrustGap exists.`)}
    ${storyHtml()}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY2}">What TrustGap does for you</h2>
    ${bullets(benefits)}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY2}">Your first steps</h2>
    ${p("1. Add the bank account you want to be paid into.<br>2. Verify your identity with your NIN.<br>3. Create your first payment link and share it on WhatsApp or Instagram.")}
    ${button(`${site}/seller/dashboard.html`, "Go to my dashboard")}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY2}">Our vision</h2>
    ${p("A Nigeria where buying from someone you met on WhatsApp, Instagram or Facebook feels as safe as buying from a shop down the road, and where honest sellers grow because buyers can finally trust them.")}
    ${p("If you ever need help, just reply to this email. My team and I read every message.")}`;
  const html2 = layout(ctx, {
    preheader: "Why I built TrustGap, and how it helps you sell with confidence.",
    heading: `Welcome, ${first2} \u{1F44B}`,
    body,
    footer: "You\u2019re getting this because you created a TrustGap seller account."
  });
  const text = [
    `Hi ${first2},`,
    "",
    `Welcome to TrustGap${businessName ? `, and welcome to ${businessName}` : ""}. Before you create your first payment link, I want to tell you why TrustGap exists.`,
    "",
    ...STORY.flatMap((s) => [s, ""]),
    "What TrustGap does for you:",
    ...benefits.map(([, t, d]) => `- ${t}: ${d}`),
    "",
    "Your first steps: add your payout bank account, verify your identity, then create your first payment link.",
    `${site}/seller/dashboard.html`,
    "",
    "If you ever need help, just reply to this email.",
    "",
    "With you,",
    "Tubalcain M.",
    "Founder, TrustGap"
  ].join("\n");
  return { subject, html: html2, text };
}
__name(sellerWelcomeEmail, "sellerWelcomeEmail");
function newsletterWelcomeEmail(ctx, { firstName: firstName2, role, optOutUrl: optOutUrl2 }) {
  const site = ctx.config.siteUrl, first2 = firstName2 || "there";
  const subject = `You\u2019re in, ${first2}! Welcome to the TrustGap newsletter`;
  const forSeller = role === "seller" || role === "both", forBuyer = role === "buyer" || role === "both";
  const ctas = [
    ...forSeller ? [{ title: "Selling online?", text: "Create a free seller account and send payment links your buyers trust. You\u2019re paid after delivery, and we handle the delivery.", href: `${site}/seller/signup.html`, label: "Sell with payment secured" }] : [],
    ...forBuyer ? [{ title: "Buying online?", text: "Before you pay a seller you met online, ask them for a TrustGap payment link. Your money is held until you have the item and have checked it.", href: `${site}/buyers.html`, label: "How to pay safely" }] : []
  ];
  const body = `${p(`Hi ${esc2(first2)},`)}
    ${p("Thank you for joining. Every few weeks we\u2019ll send you the new scam tricks going around, simple ways to buy and sell safely on WhatsApp, Instagram and Facebook, and news from TrustGap.")}
    ${p("First, a quick story about why TrustGap exists.")}
    ${storyHtml()}
    ${ctas.map((c) => `<div style="margin:18px 0;padding:16px 18px;border:1px solid ${LINE2};border-radius:12px;background:${BG2}">
      ${p(`<strong style="color:${NAVY2};font-size:17px">${esc2(c.title)}</strong><br>${esc2(c.text)}`, "margin-bottom:10px")}${button(c.href, c.label)}</div>`).join("")}
    ${p(`Not sure about a deal right now? <a href="${esc2(site)}/check.html" style="color:#2350B0">Check it in one minute</a> before you pay, or <a href="${esc2(site)}/quiz.html" style="color:#2350B0">play Spot the Scam</a> and see how far you can go.`)}`;
  const html2 = layout(ctx, {
    preheader: "Scam alerts, safe-trading tips and why I built TrustGap.",
    heading: `Welcome, ${first2} \u{1F389}`,
    body,
    footer: `You\u2019re getting this because you joined the TrustGap newsletter. <a href="${esc2(optOutUrl2)}" style="color:${MUTED2}">Stop these emails</a>.`
  });
  const text = [
    `Hi ${first2},`,
    "",
    "Thank you for joining the TrustGap newsletter: scam alerts, safe-trading tips and TrustGap news.",
    "",
    ...STORY.flatMap((s) => [s, ""]),
    ...ctas.flatMap((c) => [`${c.title} ${c.text}`, c.href, ""]),
    `Check a deal before you pay: ${site}/check.html`,
    "",
    "With you,",
    "Tubalcain M.",
    "Founder, TrustGap",
    "",
    `Stop these emails: ${optOutUrl2}`
  ].join("\n");
  return { subject, html: html2, text };
}
__name(newsletterWelcomeEmail, "newsletterWelcomeEmail");

// src/core/sellers.js
async function sendCode(ctx, phone, email = null, { deliver: deliver2 = true } = {}) {
  const { otp } = ctx.config;
  const since = iso(new Date(ctx.now().getTime() - otp.windowMinutes * 6e4));
  const recent = await first(ctx.env, "SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?", phone, since);
  if (recent.n >= otp.maxPerWindow) {
    throw new UserError(`Too many codes requested. Wait ${otp.windowMinutes} minutes and try again.`, 429);
  }
  if (deliver2 && !await hit(ctx, `otp-day:${iso(ctx.now()).slice(0, 10)}`, ctx.config.otpDailyLimit, 86400)) {
    console.error("Daily SMS budget for login codes reached (OTP_DAILY_LIMIT)");
    throw new UserError("We can\u2019t send codes right now. Please try again later.", 503);
  }
  const code = randomDigits(6);
  await insert(ctx.env, "otps", {
    phone,
    code_hash: await hmac(ctx.config.appSecret, `otp:${phone}:${code}`),
    expires_at: iso(new Date(ctx.now().getTime() + otp.ttlMinutes * 6e4)),
    created_at: iso(ctx.now())
  });
  if (!deliver2) return {};
  await ctx.notify.send({
    event: "login_code",
    phone,
    email,
    sms: `Your TrustGap code is ${code}. It expires in ${otp.ttlMinutes} minutes. Never share it with anyone.`,
    emailSubject: "Your TrustGap login code"
  });
  return ctx.config.testMode ? { dev_code: code } : {};
}
__name(sendCode, "sendCode");
async function signup(ctx, input) {
  const fullName = requireLength(input.full_name, "Full name", 3, 100);
  if (fullName.split(/\s+/).length < 2) throw new UserError("Enter your full name (first and last name), as on your bank account.");
  const businessName = requireLength(input.business_name, "Business name", 2, 80);
  const phone = normalisePhone(input.phone);
  const email = validEmail(input.email);
  const existing = await first(ctx.env, "SELECT * FROM sellers WHERE phone = ?", phone);
  if (existing?.phone_verified_at) return { phone, ...await sendCode(ctx, phone, existing.email) };
  if (!acceptedTerms(input)) throw new UserError("Tick the box to accept the TrustGap Terms of Service and Seller Terms. You can\u2019t create an account without accepting them.");
  const terms = { terms_accepted_at: iso(ctx.now()), terms_version: TOS_VERSION };
  const marketing = input.marketing_opt_in === true || input.marketing_opt_in === "yes" ? iso(ctx.now()) : null;
  const sellerType = sellerTypeOf(input.seller_type);
  if (existing) {
    await update(ctx.env, "sellers", existing.id, { full_name: fullName, business_name: businessName, email, seller_type: sellerType, marketing_opt_in_at: marketing, ...terms });
  } else {
    const id = await insert(ctx.env, "sellers", { full_name: fullName, business_name: businessName, phone, email, seller_type: sellerType, marketing_opt_in_at: marketing, ...terms, created_at: iso(ctx.now()) });
    await welcomeSeller(ctx, id, businessName, fullName);
    await recordReferral(ctx, id, input.ref);
  }
  return { phone, ...await sendCode(ctx, phone, email) };
}
__name(signup, "signup");
async function requestLogin(ctx, input) {
  const phone = normalisePhone(input.phone);
  const seller = await first(ctx.env, "SELECT * FROM sellers WHERE phone = ?", phone);
  if (!seller) return { phone, ...await sendCode(ctx, phone, null, { deliver: false }) };
  return { phone, ...await sendCode(ctx, phone, seller.email) };
}
__name(requestLogin, "requestLogin");
async function consumeCode(ctx, phone, code) {
  const { otp } = ctx.config;
  const row = await first(
    ctx.env,
    "SELECT * FROM otps WHERE phone = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1",
    phone,
    iso(ctx.now())
  );
  if (!row) throw new UserError("That code has expired. Request a new one.");
  if (row.attempts >= otp.maxAttempts) throw new UserError("Too many wrong codes. Request a new one.");
  if (!safeEqual(row.code_hash, await hmac(ctx.config.appSecret, `otp:${phone}:${code}`))) {
    await run(ctx.env, "UPDATE otps SET attempts = attempts + 1 WHERE id = ?", row.id);
    throw new UserError(`Wrong code. ${otp.maxAttempts - row.attempts - 1} attempt(s) left.`);
  }
  const claimed = await run(ctx.env, "UPDATE otps SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", iso(ctx.now()), row.id);
  if (claimed.meta.changes !== 1) throw new UserError("That code was already used. Request a new one.");
}
__name(consumeCode, "consumeCode");
async function verifyCode(ctx, input) {
  const phone = normalisePhone(input.phone);
  await consumeCode(ctx, phone, str(input.code));
  const seller = await first(ctx.env, "SELECT * FROM sellers WHERE phone = ?", phone);
  if (!seller) throw new UserError("That code is wrong or has expired. Request a new one.");
  if (!seller.phone_verified_at) {
    await update(ctx.env, "sellers", seller.id, { phone_verified_at: iso(ctx.now()) });
    if (seller.email) {
      const mail = sellerWelcomeEmail(ctx, { firstName: firstName(seller.full_name), businessName: seller.business_name });
      await ctx.notify.send({ event: "seller_welcome_email", email: seller.email, sms: mail.text, emailSubject: mail.subject, emailHtml: mail.html });
    }
  }
  return { token: await createSession(ctx, { sellerId: seller.id }) };
}
__name(verifyCode, "verifyCode");
async function createSession(ctx, { sellerId = null, isAdmin = false, staffId = null }) {
  const token = randomToken(32);
  const hours = isAdmin || staffId ? 12 : ctx.config.sessionDays * 24;
  await insert(ctx.env, "sessions", {
    token_hash: await sha256Hex(token),
    seller_id: sellerId,
    is_admin: isAdmin,
    ...staffId ? { staff_id: staffId } : {},
    expires_at: iso(new Date(ctx.now().getTime() + hours * 36e5)),
    created_at: iso(ctx.now())
  });
  return token;
}
__name(createSession, "createSession");
async function authenticate(ctx, request) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer\s+(\S+)$/);
  if (!m) return null;
  return first(ctx.env, "SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?", await sha256Hex(m[1]), iso(ctx.now()));
}
__name(authenticate, "authenticate");
async function logout(ctx, session2) {
  if (session2) await run(ctx.env, "DELETE FROM sessions WHERE token_hash = ?", session2.token_hash);
}
__name(logout, "logout");
async function adminLogin(ctx, input) {
  const { env } = ctx;
  const windowStart = iso(new Date(ctx.now().getTime() - 15 * 6e4));
  const fails = JSON.parse((await first(env, "SELECT value FROM meta WHERE key = 'admin_fails'"))?.value || "[]").filter((t) => t > windowStart);
  if (fails.length >= 10) throw new UserError("Too many attempts. Try again in 15 minutes.", 429);
  const fail = /* @__PURE__ */ __name(async (message) => {
    fails.push(iso(ctx.now()));
    await run(env, "INSERT INTO meta (key, value) VALUES ('admin_fails', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(fails));
    throw new UserError(message, 401);
  }, "fail");
  if (!ctx.config?.adminPassword || !safeEqual(str(input.password), ctx.config.adminPassword)) await fail("Wrong password.");
  const phone = ctx.config.adminAlertPhone ? normalisePhone(ctx.config.adminAlertPhone) : null;
  if (!phone) return { token: await createSession(ctx, { isAdmin: true }) };
  if (str(input.recovery_code)) {
    const recovery = String(env.ADMIN_RECOVERY_CODE || "").trim();
    if (!recovery || recovery.length < 12 || !safeEqual(str(input.recovery_code), recovery)) await fail("That recovery code is wrong.");
    await ctx.notify.send({
      event: "admin_recovery_used",
      phone,
      sms: "TrustGap: someone just logged in to admin with the recovery code. If this wasn\u2019t you, change ADMIN_PASSWORD and ADMIN_RECOVERY_CODE in Cloudflare now."
    });
    return { token: await createSession(ctx, { isAdmin: true }) };
  }
  const key = `admin:${phone}`;
  if (!str(input.code)) {
    const since = iso(new Date(ctx.now().getTime() - 15 * 6e4));
    if ((await first(env, "SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?", key, since)).n >= 3) {
      throw new UserError("Too many codes requested. Wait 15 minutes, or use your recovery code.", 429);
    }
    const code = randomDigits(6);
    await insert(env, "otps", {
      phone: key,
      code_hash: await hmac(ctx.config.appSecret, `otp:${key}:${code}`),
      expires_at: iso(new Date(ctx.now().getTime() + ctx.config.otp.ttlMinutes * 6e4)),
      created_at: iso(ctx.now())
    });
    await ctx.notify.send({
      event: "admin_login_code",
      phone,
      sms: `Your TrustGap admin login code is ${code}. It expires in ${ctx.config.otp.ttlMinutes} minutes. If you didn\u2019t just log in, change your admin password now.`
    });
    return { needs_code: true, phone_hint: `\u2022\u2022\u2022\u2022${phone.slice(-4)}`, ...ctx.config.testMode ? { dev_code: code } : {} };
  }
  try {
    await consumeCode(ctx, key, str(input.code));
  } catch (err) {
    await fail(err.message);
  }
  return { token: await createSession(ctx, { isAdmin: true }) };
}
__name(adminLogin, "adminLogin");
var COMPANY_TYPES = { rc: "Limited company (RC)", bn: "Business name (BN)", it: "Incorporated trustees (IT)", lp: "Limited partnership (LP)", llp: "Limited liability partnership (LLP)" };
var sellerTypeOf = /* @__PURE__ */ __name((v) => str(v).toLowerCase() === "business" ? "business" : "individual", "sellerTypeOf");
function sellerView(s, config) {
  return {
    id: s.id,
    full_name: s.full_name,
    business_name: s.business_name,
    phone: s.phone,
    email: s.email,
    pickup_address: s.pickup_address,
    pickup_state: s.pickup_state,
    payout: s.payout_verified_at ? { bank_name: s.payout_bank_name, account_number: s.payout_account_number, account_name: s.payout_account_name } : null,
    identity_verified: config ? identityOk(config, s) : Boolean(s.identity_verified_at),
    identity_verified_at: s.identity_verified_at,
    identity_needs_renewal: Boolean(config && s.identity_verified_at && !identityOk(config, s)),
    id_type: s.id_type,
    seller_type: s.seller_type || "individual",
    verified_business_name: s.verified_business_name || null,
    company_type: s.cac_company_type || null,
    id_attempts_left: Math.max(0, 3 - (s.id_attempts || 0)),
    amount_owed: s.amount_owed,
    marketing_opt_in: Boolean(s.marketing_opt_in_at),
    suspended: Boolean(s.suspended_at),
    suspend_reason: s.suspended_at ? s.suspend_reason : null,
    suspended_at: s.suspended_at
  };
}
__name(sellerView, "sellerView");
async function setPayoutAccount(ctx, seller, input) {
  const bankCode = str(input.bank_code);
  const accountNumber = str(input.account_number);
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError("Account number must be 10 digits.");
  const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw new UserError("Choose your bank.");
  let accountName;
  try {
    ({ accountName } = await ctx.payments.resolveAccount({ bankCode, accountNumber }));
  } catch (err) {
    throw new UserError(err.locked ? err.message : `Payout account: ${err.message}`, err.locked ? 503 : 400);
  }
  if (sandboxName(ctx, accountName)) {
  } else if (seller.seller_type === "business") {
    if (!seller.verified_business_name) {
      throw new UserError("Verify your business with its CAC number first. Then add the business\u2019s bank account.");
    }
    if (!businessNamesMatch(seller.verified_business_name, accountName)) {
      throw new UserError(
        `That account belongs to "${accountName}", which does not match your registered business "${seller.verified_business_name}". Payouts can only go to an account in the business\u2019s name.`
      );
    }
  } else if (!namesMatch(seller.full_name, accountName)) {
    throw new UserError(
      `That account belongs to "${accountName}", which does not match your registered name "${seller.full_name}". Payouts can only go to an account in your own name.`
    );
  }
  await update(ctx.env, "sellers", seller.id, {
    payout_bank_code: bankCode,
    payout_bank_name: bank.name,
    payout_account_number: accountNumber,
    payout_account_name: accountName,
    payout_verified_at: iso(ctx.now())
  });
  return sellerView(await getSeller(ctx, seller.id), ctx.config);
}
__name(setPayoutAccount, "setPayoutAccount");
async function verifyIdentity(ctx, seller, input) {
  if (identityOk(ctx.config, seller)) throw new UserError("Your identity is already verified.");
  const max = ctx.config.maxIdentityAttempts;
  if (seller.id_attempts >= max) {
    throw new UserError(`You have used all ${max} verification attempts. Contact TrustGap support to finish verification.`, 429);
  }
  const sellerType = sellerTypeOf(input.seller_type ?? seller.seller_type);
  const used = /* @__PURE__ */ __name(async () => {
    await run(ctx.env, "UPDATE sellers SET id_attempts = id_attempts + 1 WHERE id = ?", seller.id);
    const left = max - seller.id_attempts - 1;
    return left > 0 ? ` You have ${left} attempt${left > 1 ? "s" : ""} left.` : " That was your last attempt. Please contact TrustGap support.";
  }, "used");
  const check = /* @__PURE__ */ __name(async (query, label) => {
    try {
      return await ctx.identity.verify({ ...query, email: seller.email, phone: seller.phone });
    } catch (err) {
      if (err.retryable) throw new UserError(`${label} unavailable: ${err.message}`, 503);
      throw new UserError(`${label} failed: ${err.message}.${await used()}`);
    }
  }, "check");
  if (sellerType === "business") {
    if (ctx.identity.name === "monnify") throw new UserError("Business verification isn\u2019t available yet. Verify as an individual with your NIN, or contact TrustGap support.", 503);
    const cac = str(input.cac_number).toUpperCase().replace(/^(RC|BN|IT|LP|LLP)[\s-]*/, "").replace(/\s/g, "");
    if (!/^\d{4,9}$/.test(cac)) throw new UserError("Enter the CAC registration number (the digits after RC or BN).");
    const companyType = str(input.company_type).toLowerCase();
    if (!COMPANY_TYPES[companyType]) throw new UserError("Choose the type of registration (RC, BN, IT, LP or LLP).");
    const biz = await check({ idType: "business", idNumber: cac, companyType, name: seller.business_name }, "Business check");
    const businessName = String(biz.companyName || biz.fullName || "").trim().toUpperCase();
    if (!businessName) throw new UserError(`The CAC record has no business name. Please contact TrustGap support.${await used()}`);
    if (biz.companyStatus && !/active/i.test(biz.companyStatus) || /inactive/i.test(biz.companyStatus || "")) {
      throw new UserError(`The CAC record shows this business as "${biz.companyStatus}". Only active businesses can sell on TrustGap.${await used()}`);
    }
    const keepPayout2 = seller.payout_verified_at && businessNamesMatch(businessName, seller.payout_account_name);
    await update(ctx.env, "sellers", seller.id, {
      seller_type: "business",
      cac_number: cac.slice(-4).padStart(cac.length, "\u2022"),
      cac_company_type: companyType,
      verified_business_name: businessName,
      id_type: "cac",
      id_last4: cac.slice(-4),
      id_verified_name: businessName,
      id_provider_ref: biz.providerRef || null,
      escrow_party_id: biz.partyId || null,
      escrow_payout_account_id: null,
      escrow_payout_account_for: null,
      identity_verified_at: iso(ctx.now()),
      ...keepPayout2 ? {} : { payout_verified_at: null }
    });
    return sellerView(await getSeller(ctx, seller.id), ctx.config);
  }
  const nin = str(input.nin ?? input.id_number).replace(/\s/g, "");
  if (!/^\d{11}$/.test(nin)) throw new UserError("Your NIN is 11 digits.");
  const dob = str(input.dob);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new UserError("Enter your date of birth.");
  const person = await check({ idType: "nin", idNumber: nin, dob, name: seller.full_name }, "Identity check");
  const officialName = person.fullName || [person.firstName, person.middleName, person.lastName].filter(Boolean).join(" ");
  if (!sandboxName(ctx, officialName) && !namesMatch(seller.full_name, officialName)) {
    throw new UserError(`This NIN is registered to a different name. It must match your account name "${seller.full_name}".${await used()}`);
  }
  if (person.dob && person.dob !== dob) {
    throw new UserError(`The date of birth does not match the NIN record.${await used()}`);
  }
  const keepPayout = seller.payout_verified_at && namesMatch(seller.full_name, seller.payout_account_name);
  await update(ctx.env, "sellers", seller.id, {
    seller_type: "individual",
    id_type: "nin",
    id_last4: nin.slice(-4),
    id_verified_name: officialName.toUpperCase(),
    id_provider_ref: person.providerRef || null,
    escrow_party_id: person.partyId || null,
    escrow_payout_account_id: null,
    escrow_payout_account_for: null,
    verified_business_name: null,
    identity_verified_at: iso(ctx.now()),
    ...keepPayout ? {} : { payout_verified_at: null }
  });
  return sellerView(await getSeller(ctx, seller.id), ctx.config);
}
__name(verifyIdentity, "verifyIdentity");

// src/core/debts.js
init_db();
init_crypto();
init_common();
var isDebtRef = /* @__PURE__ */ __name((txRef) => String(txRef || "").startsWith("TGD-"), "isDebtRef");
async function startDebtPayment(ctx, seller) {
  if (!(seller.amount_owed > 0)) throw new UserError("You don\u2019t owe anything.");
  if (ctx.payments.createDebtPayment) return debtTransfer(ctx, seller);
  if (!ctx.config.cardPayments) {
    throw new UserError(`To settle ${formatNaira(seller.amount_owed)} now, contact TrustGap support for the account to pay into. Otherwise it is taken from your next payout.`, 409);
  }
  const txRef = "TGD-" + randomToken(12);
  const id = await insert(ctx.env, "debt_payments", {
    seller_id: seller.id,
    amount: seller.amount_owed,
    tx_ref: txRef,
    status: "pending",
    created_at: iso(ctx.now())
  });
  const { url } = await ctx.payments.createCheckout({
    order: { tx_ref: txRef, amount: seller.amount_owed, ref: `DEBT-${id}`, buyer_email: seller.email, buyer_phone: seller.phone, buyer_name: seller.full_name },
    title: "Settle your TrustGap balance"
  });
  return { payment_url: url, amount: seller.amount_owed };
}
__name(startDebtPayment, "startDebtPayment");
async function debtTransfer(ctx, seller) {
  const now = ctx.now();
  const open = await first(ctx.env, `SELECT * FROM debt_payments WHERE seller_id = ? AND status = 'pending' AND escrow_txn_id IS NOT NULL
    AND amount = ? AND expires_at > ? ORDER BY id DESC LIMIT 1`, seller.id, seller.amount_owed, iso(new Date(now.getTime() + 5 * 6e4)));
  if (open) return { transfer: debtView(ctx, open) };
  const txRef = "TGD-" + randomToken(12);
  let p2;
  try {
    p2 = await ctx.payments.createDebtPayment({ seller, txRef, owed: seller.amount_owed });
  } catch (err) {
    console.error("debt payment account failed", seller.id, err.message);
    if (err.seller) throw new UserError(err.message, 409);
    throw new UserError(`We couldn\u2019t create an account number right now. Try again in a minute.${ctx.config.testMode ? ` (Test mode: ${err.message})` : ""}`, 503);
  }
  if (!p2.accountNumber) throw new UserError("We couldn\u2019t create an account number right now. Try again in a minute.", 503);
  const limit = new Date(now.getTime() + ctx.config.transferMinutes * 6e4);
  const expires = p2.expiresAt && p2.expiresAt < limit ? p2.expiresAt : limit;
  const id = await insert(ctx.env, "debt_payments", {
    seller_id: seller.id,
    amount: seller.amount_owed,
    tx_ref: txRef,
    status: "pending",
    created_at: iso(now),
    escrow_txn_id: p2.txnId,
    charge: p2.charge,
    bank_name: p2.bankName,
    account_number: p2.accountNumber,
    account_name: p2.accountName,
    expires_at: iso(expires),
    test_url: p2.hosted || null
  });
  return { transfer: debtView(ctx, await first(ctx.env, "SELECT * FROM debt_payments WHERE id = ?", id)) };
}
__name(debtTransfer, "debtTransfer");
function debtView(ctx, d) {
  return {
    tx_ref: d.tx_ref,
    owed: d.amount,
    amount: d.charge || d.amount,
    fee: (d.charge || d.amount) - d.amount,
    bank_name: d.bank_name,
    account_number: d.account_number,
    account_name: d.account_name,
    expires_at: d.expires_at,
    status: d.status,
    test_url: ctx.payments.isTest ? d.test_url || null : null
  };
}
__name(debtView, "debtView");
async function checkDebtPayment(ctx, seller, txRef) {
  const row = await first(ctx.env, "SELECT * FROM debt_payments WHERE tx_ref = ? AND seller_id = ?", String(txRef || ""), seller.id);
  if (!row) throw new UserError("Payment not found.", 404);
  const done = await confirmDebtPayment(ctx, row.tx_ref);
  return { status: done?.status || row.status, owed: (await getSeller(ctx, seller.id)).amount_owed };
}
__name(checkDebtPayment, "checkDebtPayment");
async function sweepDebtPayments(ctx) {
  if (!ctx.payments.checkDebtPayment) return 0;
  const since = iso(new Date(ctx.now().getTime() - 24 * 36e5));
  let checked = 0;
  for (const d of await all(ctx.env, "SELECT tx_ref FROM debt_payments WHERE status = 'pending' AND escrow_txn_id IS NOT NULL AND created_at > ? LIMIT 20", since)) {
    try {
      await confirmDebtPayment(ctx, d.tx_ref);
      checked++;
    } catch (err) {
      console.error("debt payment check failed", d.tx_ref, err.message);
    }
  }
  return checked;
}
__name(sweepDebtPayments, "sweepDebtPayments");
async function confirmDebtPayment(ctx, txRef) {
  const row = await first(ctx.env, "SELECT * FROM debt_payments WHERE tx_ref = ?", txRef);
  if (!row) return null;
  if (row.status !== "pending") return row;
  const v = row.escrow_txn_id ? await ctx.payments.checkDebtPayment(row) : await ctx.payments.verify(txRef);
  if (v.status === "failed") {
    await stmt(ctx.env, "UPDATE debt_payments SET status = 'failed' WHERE id = ? AND status = 'pending'", row.id).run();
    return { ...row, status: "failed" };
  }
  if (v.status !== "successful") return row;
  if (v.currency !== "NGN" || v.amount < row.amount) {
    await stmt(ctx.env, "UPDATE debt_payments SET status = 'amount_mismatch', provider_tx_id = ? WHERE id = ? AND status = 'pending'", v.providerTxId, row.id).run();
    console.error("debt payment amount mismatch", txRef, v.amount, row.amount);
    return { ...row, status: "amount_mismatch" };
  }
  const nonce = randomToken(12);
  const [won] = await ctx.env.DB.batch([
    stmt(
      ctx.env,
      "UPDATE debt_payments SET status = 'paid', paid_at = ?, provider_tx_id = ?, confirm_nonce = ? WHERE id = ? AND status = 'pending'",
      iso(ctx.now()),
      v.providerTxId,
      nonce,
      row.id
    ),
    stmt(ctx.env, `UPDATE sellers SET amount_owed = MAX(0, amount_owed - ?) WHERE id = ?
      AND EXISTS (SELECT 1 FROM debt_payments WHERE id = ? AND confirm_nonce = ?)`, row.amount, row.seller_id, row.id, nonce)
  ]);
  if (won.meta.changes === 1) {
    await insert(ctx.env, "ledger", ledgerRow(ctx, null, "debt_recovered", row.amount, "seller", "success"));
  }
  if (won.meta.changes === 1) {
    const seller = await getSeller(ctx, row.seller_id);
    await ctx.notify.send({
      event: "debt_paid",
      phone: seller.phone,
      email: seller.email,
      sms: `TrustGap: we received ${formatNaira(row.amount)}. ${seller.amount_owed > 0 ? `You still owe ${formatNaira(seller.amount_owed)}.` : "Your balance is cleared. You can create links again."}`
    });
  }
  return first(ctx.env, "SELECT * FROM debt_payments WHERE id = ?", row.id);
}
__name(confirmDebtPayment, "confirmDebtPayment");

// src/lib/eta.js
var LAGOS_OFFSET = 60 * 6e4;
var DAY = 24 * 60 * 6e4;
var lagosDay = /* @__PURE__ */ __name((d) => new Date(d.getTime() + LAGOS_OFFSET).getUTCDay(), "lagosDay");
function addWorkingDays(d, n) {
  let t = new Date(d);
  let left = n;
  while (left > 0) {
    t = new Date(t.getTime() + DAY);
    if (![0, 6].includes(lagosDay(t))) left--;
  }
  return t;
}
__name(addWorkingDays, "addWorkingDays");
var addHours2 = /* @__PURE__ */ __name((d, h) => new Date(d.getTime() + h * 60 * 6e4), "addHours");
function transit(config, sameState, from) {
  const t = config.eta;
  return sameState ? [addHours2(from, t.sameStateHours[0]), addHours2(from, t.sameStateHours[1])] : [addWorkingDays(from, t.otherStateWorkingDays[0]), addWorkingDays(from, t.otherStateWorkingDays[1])];
}
__name(transit, "transit");
function transitLabel(config, sameState) {
  const t = config.eta;
  if (sameState) {
    const [a2, b2] = t.sameStateHours.map((h) => h / 24);
    return `${a2}\u2013${b2} days after pickup within the state, up to ${t.sameStateRemoteHours / 24} for remote areas`;
  }
  const [a, b] = t.otherStateWorkingDays;
  return `${a}\u2013${b} working days after pickup to another state`;
}
__name(transitLabel, "transitLabel");
function deliveryEstimate(config, now, deal, order = null) {
  if (order && (order.delivered_at || !["paid", "shipping"].includes(order.status))) return null;
  const sameState = deal.pickup_state === (order?.delivery_state || deal.delivery_state);
  let basis;
  let early;
  let late;
  if (order?.picked_up_at) {
    basis = "pickup";
    [early, late] = transit(config, sameState, new Date(order.picked_up_at));
  } else if (order?.dispatched_at) {
    basis = "booked";
    const booked = new Date(order.dispatched_at);
    early = transit(config, sameState, booked)[0];
    late = transit(config, sameState, addWorkingDays(booked, 1))[1];
  } else if (order?.paid_at) {
    basis = "paid";
    early = transit(config, sameState, new Date(order.paid_at))[0];
    late = transit(config, sameState, new Date(order.ship_by))[1];
  } else {
    basis = "quote";
    early = transit(config, sameState, now)[0];
    late = transit(config, sameState, addHours2(now, (deal.delivery_days || 1) * 24))[1];
  }
  if (late < now) late = addHours2(now, 24);
  if (early < now) early = now;
  return {
    earliest: early.toISOString(),
    latest: late.toISOString(),
    basis,
    same_state: sameState,
    transit: transitLabel(config, sameState),
    busy: Boolean(config.eta.busyUntil && now <= config.eta.busyUntil)
  };
}
__name(deliveryEstimate, "deliveryEstimate");
var fmt = /* @__PURE__ */ __name((d) => new Date(d).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short" }), "fmt");
function estimateText(eta) {
  if (!eta) return "";
  const a = fmt(eta.earliest);
  const b = fmt(eta.latest);
  return a === b ? a : `${a} \u2013 ${b}`;
}
__name(estimateText, "estimateText");

// src/routes/public.js
init_common();

// src/core/deals.js
init_db();

// src/lib/photos.js
init_http();
var MAX_PHOTOS = 4;
var MAX_PHOTO_BYTES = 600 * 1024;
async function parsePhotos(input, max = MAX_PHOTOS) {
  const list2 = Array.isArray(input) ? input : input ? [input] : [];
  if (list2.length > max) throw new UserError(`Add up to ${max} photos.`);
  const photos = [];
  for (const entry of list2) {
    const item = entry && typeof entry === "object" ? entry.data : entry;
    const meta = entry && typeof entry === "object" ? entry : {};
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(item));
    if (!m) throw new UserError("Each photo must be a JPEG image. Try adding it again.");
    let bytes;
    try {
      bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    } catch {
      throw new UserError("A photo could not be read. Try adding it again.");
    }
    if (bytes.length > MAX_PHOTO_BYTES) throw new UserError("A photo is too large. Try a smaller one.");
    const clean = stripJpegMetadata(bytes);
    photos.push({
      mime: "image/jpeg",
      data: clean,
      bytes: clean.length,
      sha256: await sha256Bytes(clean),
      phash: /^[0-9a-f]{16}$/.test(String(meta.phash || "")) ? meta.phash : null,
      source: meta.source === "camera" ? "camera" : "upload",
      stampToken: meta.source === "camera" ? String(meta.stamp_token || "").slice(0, 300) : null,
      takenAt: meta.taken_at && !Number.isNaN(new Date(meta.taken_at).getTime()) ? new Date(meta.taken_at).toISOString() : null,
      cameraInfo: meta.camera_info === true
    });
  }
  return photos;
}
__name(parsePhotos, "parsePhotos");
function stripJpegMetadata(b) {
  if (b[0] !== 255 || b[1] !== 216) throw new UserError("Each photo must be a JPEG image. Try adding it again.");
  const out = [b.subarray(0, 2)];
  let i = 2;
  let imageData = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 255) throw new UserError("A photo is damaged. Try adding it again.");
    const marker = b[i + 1];
    if (marker === 218) {
      out.push(b.subarray(i));
      imageData = true;
      break;
    }
    const len = b[i + 2] << 8 | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw new UserError("A photo is damaged. Try adding it again.");
    if (marker !== 225 && marker !== 237 && marker !== 254) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (!imageData) throw new UserError("A photo is damaged. Try adding it again.");
  const size = out.reduce((n, p2) => n + p2.length, 0);
  const clean = new Uint8Array(size);
  let at = 0;
  for (const p2 of out) {
    clean.set(p2, at);
    at += p2.length;
  }
  return clean;
}
__name(stripJpegMetadata, "stripJpegMetadata");
async function sha256Bytes(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
}
__name(sha256Bytes, "sha256Bytes");
var EVIDENCE_LINK_HOURS = 2;
var photoUrls = /* @__PURE__ */ __name((ctx, deal, rows) => rows.map((p2) => `${ctx.config.apiUrl}/api/deals/${encodeURIComponent(deal.token)}/photos/${p2.position}?v=${p2.sha256.slice(0, 10)}`), "photoUrls");

// src/core/promo.js
init_db();
init_common();
var normaliseCode = /* @__PURE__ */ __name((v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, ""), "normaliseCode");
async function checkPromo(ctx, input) {
  const code = normaliseCode(input);
  if (!code) return null;
  const p2 = ctx.config.promo;
  if (!p2.code || code !== p2.code) throw new UserError("That code isn\u2019t valid. Check it and try again.");
  if (p2.endsAt && ctx.now() > p2.endsAt) throw new UserError("This early-access code has expired.");
  const used = await first(ctx.env, `SELECT
      (SELECT COUNT(*) FROM deals WHERE promo_code = ? AND status NOT IN ('expired', 'cancelled', 'replaced'))
    + (SELECT COUNT(*) FROM orders WHERE promo_code = ? AND status NOT IN ('awaiting_payment', 'cancelled')) AS n`, code, code);
  if (used.n >= p2.maxUses) throw new UserError("This early-access offer has been fully used.");
  return code;
}
__name(checkPromo, "checkPromo");
async function checkSellerPromo(ctx, seller, input, revising = null) {
  const code = await checkPromo(ctx, input);
  if (!code) return null;
  const used = await first(
    ctx.env,
    "SELECT id FROM deals WHERE seller_id = ? AND promo_code = ? AND status NOT IN ('expired', 'cancelled', 'replaced') AND id IS NOT ?",
    seller.id,
    code,
    revising
  );
  if (used) throw new UserError("You have already used your early-access code on another link.");
  return code;
}
__name(checkSellerPromo, "checkSellerPromo");
async function buyerUsedPromo(ctx, phone, code) {
  return Boolean(await first(
    ctx.env,
    "SELECT id FROM orders WHERE buyer_phone = ? AND promo_code = ? AND status NOT IN ('awaiting_payment', 'cancelled')",
    phone,
    code
  ));
}
__name(buyerUsedPromo, "buyerUsedPromo");

// src/core/deals.js
init_crypto();
init_common();

// src/core/templates.js
init_db();
init_common();
var MAX_TEMPLATES = 50;
var PAYERS = ["buyer", "seller", "split"];
var toDataUrl = /* @__PURE__ */ __name((row) => `data:${row.mime};base64,${btoa(Array.from(new Uint8Array(row.data), (b) => String.fromCharCode(b)).join(""))}`, "toDataUrl");
function templateFields(ctx, input) {
  const itemPrice = nairaToKobo(input.item_price);
  if (itemPrice == null || itemPrice < 500 * 100) throw new UserError("Price must be at least \u20A6500.");
  const itemCondition = str(input.item_condition);
  if (!CONDITIONS.includes(itemCondition)) throw new UserError("Choose the item condition.");
  const quantity = Number(input.quantity || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new UserError("Quantity must be 1 to 100.");
  const pickupState = normaliseState(input.pickup_state);
  if (!pickupState) throw new UserError("Enter the state you ship from (one of the 36 states or FCT).");
  const weightKg = Math.ceil(Number(input.weight_kg ?? 1));
  if (!Number.isFinite(weightKg) || weightKg < 1 || weightKg > 100) throw new UserError("Parcel weight must be 1 to 100 kg.");
  const deliveryDays = Number(input.delivery_days || 2);
  if (!Number.isInteger(deliveryDays) || deliveryDays < 1 || deliveryDays > 7) throw new UserError("Ship-within must be 1 to 7 days.");
  const inspectionHours = Number(input.inspection_hours || ctx.config.inspectionHours);
  if (!INSPECTION_OPTIONS.includes(inspectionHours)) throw new UserError("Choose how long the buyer has to check the item.");
  const expiresHours = Number(input.expires_hours || 24);
  if (!EXPIRY_OPTIONS.includes(expiresHours)) throw new UserError("Choose when the link expires.");
  const deliveryPayer = str(input.delivery_payer);
  const feePayer = str(input.fee_payer);
  if (!PAYERS.includes(deliveryPayer)) throw new UserError("Choose who pays for delivery.");
  if (!PAYERS.includes(feePayer)) throw new UserError("Choose who pays the TrustGap fee.");
  return {
    item_title: requireLength(input.item_title, "Item name", 3, 120),
    item_description: requireLength(input.item_description, "Description", 10, 1e3),
    item_condition: itemCondition,
    quantity,
    item_price: itemPrice / 100,
    // naira, as the form shows it
    pickup_address: requireLength(input.pickup_address, "Pickup address", 10, 300),
    pickup_state: pickupState,
    weight_kg: weightKg,
    fragile: input.fragile === true || input.fragile === "yes" || input.fragile === "on",
    delivery_days: deliveryDays,
    inspection_hours: inspectionHours,
    expires_hours: expiresHours,
    delivery_payer: deliveryPayer,
    fee_payer: feePayer
  };
}
__name(templateFields, "templateFields");
var view2 = /* @__PURE__ */ __name((t, photos) => {
  const fields = JSON.parse(t.fields);
  return {
    id: t.id,
    name: t.name,
    ...fields,
    photo_count: t.photo_count,
    used_count: t.used_count,
    last_used_at: t.last_used_at,
    created_at: t.created_at,
    updated_at: t.updated_at,
    ...photos ? { photos } : {}
  };
}, "view");
async function ownTemplate(ctx, seller, id) {
  const t = await first(ctx.env, "SELECT * FROM deal_templates WHERE id = ? AND seller_id = ? AND deleted_at IS NULL", Number(id), seller.id);
  if (!t) throw new UserError("Template not found.", 404);
  return t;
}
__name(ownTemplate, "ownTemplate");
async function listTemplates(ctx, seller) {
  const rows = await all(ctx.env, "SELECT * FROM deal_templates WHERE seller_id = ? AND deleted_at IS NULL ORDER BY COALESCE(last_used_at, updated_at) DESC", seller.id);
  const out = [];
  for (const t of rows) {
    const thumb = await first(ctx.env, "SELECT mime, data FROM template_photos WHERE template_id = ? ORDER BY position LIMIT 1", t.id);
    out.push({ ...view2(t), thumb: thumb ? toDataUrl(thumb) : null });
  }
  return out;
}
__name(listTemplates, "listTemplates");
async function getTemplate(ctx, seller, id) {
  const t = await ownTemplate(ctx, seller, id);
  const photos = (await all(ctx.env, "SELECT mime, data FROM template_photos WHERE template_id = ? ORDER BY position", t.id)).map(toDataUrl);
  return view2(t, photos);
}
__name(getTemplate, "getTemplate");
async function saveTemplate(ctx, seller, input, id = null) {
  const existing = id ? await ownTemplate(ctx, seller, id) : null;
  let source = input;
  let fromDeal = null;
  if (!existing && input.from_deal) {
    fromDeal = await first(ctx.env, "SELECT * FROM deals WHERE id = ? AND seller_id = ?", Number(input.from_deal), seller.id);
    if (!fromDeal) throw new UserError("Link not found.", 404);
    source = {
      ...fromDeal,
      item_price: fromDeal.item_price / 100,
      inspection_hours: fromDeal.inspection_hours,
      expires_hours: Math.max(...EXPIRY_OPTIONS.filter((h) => h <= Math.round((new Date(fromDeal.expires_at) - new Date(fromDeal.created_at)) / 36e5)), EXPIRY_OPTIONS[0])
    };
  }
  const fields = templateFields(ctx, source);
  const name = str(input.name).slice(0, 60) || fields.item_title.slice(0, 60);
  if (name.length < 2) throw new UserError("Give the template a short name.");
  const photos = await parsePhotos(input.photos);
  const now = iso(ctx.now());
  if (!existing) {
    const count = (await first(ctx.env, "SELECT COUNT(*) n FROM deal_templates WHERE seller_id = ? AND deleted_at IS NULL", seller.id)).n;
    if (count >= MAX_TEMPLATES) throw new UserError(`You can keep up to ${MAX_TEMPLATES} templates. Delete one you no longer use first.`);
  }
  const photoCount = photos.length || existing?.photo_count || (fromDeal ? (await first(ctx.env, "SELECT COUNT(*) n FROM deal_photos WHERE deal_id = ?", fromDeal.id)).n : 0);
  if (!photoCount) {
    throw new UserError(fromDeal ? "That link\u2019s photos are no longer kept (unpaid links lose them after a while). Add photos to save it as a template." : "Add at least one photo of the item.");
  }
  let templateId = existing?.id;
  if (existing) {
    await update(ctx.env, "deal_templates", existing.id, { name, fields: JSON.stringify(fields), photo_count: photoCount, updated_at: now });
  } else {
    templateId = await insert(ctx.env, "deal_templates", { seller_id: seller.id, name, fields: JSON.stringify(fields), photo_count: photoCount, created_at: now, updated_at: now });
  }
  if (photos.length) {
    await ctx.env.DB.batch([
      stmt(ctx.env, "DELETE FROM template_photos WHERE template_id = ?", templateId),
      ...photos.map((ph, i) => stmt(
        ctx.env,
        "INSERT INTO template_photos (template_id, position, mime, data, sha256, bytes, phash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        templateId,
        i + 1,
        ph.mime,
        ph.data,
        ph.sha256,
        ph.bytes,
        ph.phash,
        now
      ))
    ]);
  } else if (fromDeal) {
    await run(ctx.env, `INSERT INTO template_photos (template_id, position, mime, data, sha256, bytes, phash, created_at)
      SELECT ?, position, mime, data, sha256, bytes, phash, ? FROM deal_photos WHERE deal_id = ?`, templateId, now, fromDeal.id);
  }
  return getTemplate(ctx, seller, templateId);
}
__name(saveTemplate, "saveTemplate");
async function deleteTemplate(ctx, seller, id) {
  const t = await ownTemplate(ctx, seller, id);
  await ctx.env.DB.batch([
    stmt(ctx.env, "UPDATE deal_templates SET deleted_at = ? WHERE id = ?", iso(ctx.now()), t.id),
    stmt(ctx.env, "DELETE FROM template_photos WHERE template_id = ?", t.id)
  ]);
  return { ok: true };
}
__name(deleteTemplate, "deleteTemplate");
async function photoSource(ctx, seller, input) {
  if (input.template_id) {
    const t = await ownTemplate(ctx, seller, input.template_id);
    return { templateId: t.id, count: t.photo_count, from: "template_photos", where: "template_id", id: t.id };
  }
  if (input.copy_of) {
    const d = await first(ctx.env, "SELECT id FROM deals WHERE id = ? AND seller_id = ?", Number(input.copy_of), seller.id);
    if (!d) throw new UserError("The link you are copying was not found.", 404);
    const n = (await first(ctx.env, "SELECT COUNT(*) n FROM deal_photos WHERE deal_id = ?", d.id)).n;
    return { copiedFrom: d.id, count: n, from: "deal_photos", where: "deal_id", id: d.id };
  }
  return null;
}
__name(photoSource, "photoSource");

// src/core/deals.js
init_common();
var PAYERS2 = ["buyer", "seller", "split"];
function pricingInput(ctx, input, seller) {
  const itemPrice = nairaToKobo(input.item_price);
  if (itemPrice == null || itemPrice < 500 * 100) throw new UserError("Price must be at least \u20A6500.");
  const limit = dealLimit(ctx, seller);
  if (itemPrice > limit) {
    throw Object.assign(new UserError(`Deals above ${formatNaira(limit)} get a more secure link, set up with TrustGap support. Contact support with the item and the price, and we\u2019ll arrange it with you.`), { code: "needs_support", limit });
  }
  const pickupState = normaliseState(input.pickup_state);
  if (!pickupState) throw new UserError("Enter the state you ship from (one of the 36 states or FCT).");
  const deliveryState = normaliseState(input.delivery_state);
  if (!deliveryState) throw new UserError("Enter the buyer's state (one of the 36 states or FCT).");
  const weightKg = Math.ceil(Number(input.weight_kg ?? 1));
  if (!Number.isFinite(weightKg) || weightKg < 1 || weightKg > 100) throw new UserError("Parcel weight must be 1 to 100 kg.");
  const deliveryPayer = str(input.delivery_payer);
  const feePayer = str(input.fee_payer);
  if (!PAYERS2.includes(deliveryPayer)) throw new UserError("Choose who pays for delivery.");
  if (!PAYERS2.includes(feePayer)) throw new UserError("Choose who pays the TrustGap fee.");
  return { itemPrice, pickupState, deliveryState, weightKg, deliveryPayer, feePayer };
}
__name(pricingInput, "pricingInput");
var ESCROWPAY_ITEM_LIMIT = 9e8;
var dealLimit = /* @__PURE__ */ __name((ctx, seller) => {
  const limit = Math.max(ctx.config.maxDealKobo, seller?.deal_limit || 0);
  return ctx.payments?.name === "escrowpay" ? Math.min(limit, ESCROWPAY_ITEM_LIMIT) : limit;
}, "dealLimit");
var ourDeliveryPrice = /* @__PURE__ */ __name((ctx, courierKobo) => ctx.logistics.name === "manual" ? courierKobo : deliveryPrice(courierKobo, ctx.config.deliveryMargin), "ourDeliveryPrice");
async function priceDeal(ctx, p2, { promo = false } = {}) {
  let courierCost;
  try {
    ({ feeKobo: courierCost } = await ctx.logistics.quote({ pickupState: p2.pickupState, dropoffState: p2.deliveryState, weightKg: p2.weightKg }));
  } catch (err) {
    throw new UserError(`We couldn't get a delivery price right now (${err.message}). Please try again in a moment.`, 503);
  }
  const deliveryFee = ourDeliveryPrice(ctx, courierCost);
  const minPrice = ctx.config.minPriceDeliveryMultiple * deliveryFee;
  if (minPrice && p2.itemPrice < minPrice) {
    throw new UserError(`For delivery to ${p2.deliveryState} (${formatNaira(deliveryFee)}), the item price must be at least ${formatNaira(minPrice)}: ${ctx.config.minPriceDeliveryMultiple === 2 ? "twice" : `${ctx.config.minPriceDeliveryMultiple} times`} the delivery fee, so a return is always covered.`);
  }
  const pf = promo ? 0 : platformFee(p2.itemPrice, ctx.config.fee);
  const buyerShare = p2.feePayer === "buyer" ? 1 : p2.feePayer === "split" ? 0.5 : 0;
  const pr = processingFee(
    { itemPrice: p2.itemPrice, buyerDelivery: buyerPart(p2.deliveryPayer, deliveryFee), platform: pf, buyerShare },
    ctx.config.processing
  );
  const q = splitCharges({ itemPrice: p2.itemPrice, deliveryFee, deliveryPayer: p2.deliveryPayer, feePayer: p2.feePayer, platformFee: pf, processingFee: pr });
  if (q.sellerPayout <= 0) {
    throw new UserError(`Delivery to ${p2.deliveryState} plus fees is more than you would receive. Adjust the price or who pays.`);
  }
  return { q, courierCost };
}
__name(priceDeal, "priceDeal");
async function previewDeal(ctx, input, seller) {
  if (seller.suspended_at) throw new UserError("Your account is suspended, so you can\u2019t create links. Contact TrustGap support.");
  const p2 = pricingInput(ctx, input, seller);
  const revising = input.replaces ? Number(input.replaces) : null;
  const promo = await checkSellerPromo(ctx, seller, input.promo_code, revising);
  const free = promo ? null : await useFreeDeal(ctx, seller, input, revising);
  const { q } = await priceDeal(ctx, p2, { promo: Boolean(promo || free) });
  const saving = platformFee(p2.itemPrice, ctx.config.fee);
  return {
    pickup_state: p2.pickupState,
    delivery_state: p2.deliveryState,
    price: q,
    dispute_fee: disputeFee(p2.itemPrice, ctx.config.disputeFee),
    eta: deliveryEstimate(ctx.config, ctx.now(), { pickup_state: p2.pickupState, delivery_state: p2.deliveryState, delivery_days: Number(input.delivery_days) || 2 }),
    promo: promo ? { code: promo, saving } : free ? { code: FREE_DEAL_CODE, saving, free_deal: true, left: await freeDealsLeft(ctx, seller.id) } : null,
    free_deals: await freeDealsLeft(ctx, seller.id)
  };
}
__name(previewDeal, "previewDeal");
async function useFreeDeal(ctx, seller, input, revising) {
  if (input.use_free_deal === "no" || input.use_free_deal === false) return null;
  return availableFreeDeal(ctx, seller, revising);
}
__name(useFreeDeal, "useFreeDeal");
async function createDeal(ctx, seller, input) {
  if (seller.suspended_at) throw new UserError("Your account is suspended. Contact support.");
  if (!seller.payout_verified_at) throw new UserError("Add and verify your payout bank account before creating links.");
  if ((ctx.config.requireSellerId || ctx.config.identityProvider === "escrowpay") && !identityOk(ctx.config, seller)) {
    throw new UserError(seller.identity_verified_at ? "TrustGap\u2019s payment partner needs to verify you once more. Open Settings and verify your identity again before creating links." : `Verify your identity with your ${seller.seller_type === "business" ? "CAC number" : "NIN"} before creating links.`);
  }
  if (seller.amount_owed > 0) {
    throw new UserError(`You owe ${formatNaira(seller.amount_owed)} from a past dispute. Settle it before creating new links.`);
  }
  const itemTitle = requireLength(input.item_title, "Item name", 3, 120);
  const itemDescription = requireLength(input.item_description, "Description", 10, 1e3);
  const itemCondition = str(input.item_condition);
  if (!CONDITIONS.includes(itemCondition)) throw new UserError("Choose the item condition.");
  const quantity = Number(input.quantity || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new UserError("Quantity must be 1 to 100.");
  const pickupAddress = requireLength(input.pickup_address, "Pickup address", 10, 300);
  const deliveryAddress = requireLength(input.delivery_address, "Buyer's delivery address", 10, 300);
  const deliveryLandmark = str(input.delivery_landmark).slice(0, 200);
  const fragile = input.fragile === true || input.fragile === "yes" || input.fragile === "on";
  const deliveryDays = Number(input.delivery_days || 2);
  if (!Number.isInteger(deliveryDays) || deliveryDays < 1 || deliveryDays > 7) throw new UserError("Ship-within must be 1 to 7 days.");
  const inspectionHours = Number(input.inspection_hours || ctx.config.inspectionHours);
  if (!INSPECTION_OPTIONS.includes(inspectionHours)) throw new UserError("Choose how long the buyer has to check the item: 12 hours, 24 hours, 2 days or 3 days.");
  const expiresHours = Number(input.expires_hours || 24);
  if (!EXPIRY_OPTIONS.includes(expiresHours)) throw new UserError("Choose when the link expires.");
  const photos = await parsePhotos(input.photos);
  const old = input.replaces ? await first(ctx.env, "SELECT * FROM deals WHERE id = ? AND seller_id = ?", Number(input.replaces), seller.id) : null;
  const replaced = old && old.status === "open" ? old : null;
  const copyPhotosFrom = !photos.length && replaced?.photo_count ? replaced : null;
  const source = !replaced ? await photoSource(ctx, seller, input) : null;
  const sourcePhotos = !photos.length && !copyPhotosFrom && source?.count ? source : null;
  const photoCount = photos.length || copyPhotosFrom?.photo_count || sourcePhotos?.count || 0;
  if (!photoCount) throw new UserError("Add at least one photo of the item, so the buyer can see what they are paying for.");
  const p2 = pricingInput(ctx, input, seller);
  const promo = await checkSellerPromo(ctx, seller, input.promo_code, replaced?.id ?? null);
  const free = promo ? null : await useFreeDeal(ctx, seller, input, replaced?.id ?? null);
  const { q, courierCost } = await priceDeal(ctx, p2, { promo: Boolean(promo || free) });
  const dFee = disputeFee(p2.itemPrice, ctx.config.disputeFee);
  if (input.condition_confirmed !== true && input.condition_confirmed !== "yes") {
    throw new UserError("Confirm that the item is in good condition, exactly as agreed with the buyer.");
  }
  const now = ctx.now();
  const token = randomToken(12);
  const statements = [];
  let replacesId = null;
  if (replaced) {
    replacesId = replaced.id;
    statements.push(stmt(ctx.env, "UPDATE deals SET status = 'replaced' WHERE id = ? AND status = 'open'", replaced.id));
  }
  statements.push(
    insertStmt(ctx.env, "deals", {
      token,
      seller_id: seller.id,
      replaces_deal_id: replacesId,
      template_id: source?.templateId || null,
      copied_from_deal_id: source?.copiedFrom || null,
      item_title: itemTitle,
      item_description: itemDescription,
      item_condition: itemCondition,
      quantity,
      item_price: p2.itemPrice,
      pickup_address: pickupAddress,
      pickup_zone: p2.pickupState,
      // legacy column, kept filled
      pickup_state: p2.pickupState,
      weight_kg: p2.weightKg,
      fragile,
      delivery_address: deliveryAddress,
      delivery_landmark: deliveryLandmark || null,
      delivery_state: p2.deliveryState,
      delivery_zone: p2.deliveryState,
      // legacy column, kept filled
      delivery_fee: q.deliveryFee,
      courier_cost: courierCost,
      dispute_fee: dFee,
      delivery_payer: p2.deliveryPayer,
      fee_payer: p2.feePayer,
      platform_fee: q.platformFee,
      processing_fee: q.processingFee,
      buyer_total: q.buyerTotal,
      seller_payout: q.sellerPayout,
      delivery_days: deliveryDays,
      inspection_hours: inspectionHours,
      photo_count: photoCount,
      promo_code: promo || (free ? FREE_DEAL_CODE : null),
      fee_waived: promo || free ? platformFee(p2.itemPrice, ctx.config.fee) : 0,
      condition_confirmed_at: iso(now),
      condition_pledge: fillConsent("seller", q.deliveryFee, dFee),
      status: "open",
      expires_at: iso(addHours(now, expiresHours)),
      created_at: iso(now)
    }),
    updateStmt(ctx.env, "sellers", seller.id, { pickup_address: pickupAddress, pickup_state: p2.pickupState }),
    ...free ? [stmt(ctx.env, "UPDATE free_deals SET used_on_deal_id = (SELECT id FROM deals WHERE token = ?) WHERE id = ?", token, free.id)] : []
  );
  const newDealId = "(SELECT id FROM deals WHERE token = ?)";
  photos.forEach((ph, i) => statements.push(stmt(
    ctx.env,
    `INSERT INTO deal_photos (deal_id, position, mime, data, sha256, bytes, phash, created_at) VALUES (${newDealId}, ?, ?, ?, ?, ?, ?, ?)`,
    token,
    i + 1,
    ph.mime,
    ph.data,
    ph.sha256,
    ph.bytes,
    ph.phash,
    iso(now)
  )));
  if (copyPhotosFrom) {
    statements.push(stmt(
      ctx.env,
      `INSERT INTO deal_photos (deal_id, position, mime, data, sha256, bytes, phash, created_at)
       SELECT ${newDealId}, position, mime, data, sha256, bytes, phash, ? FROM deal_photos WHERE deal_id = ?`,
      token,
      iso(now),
      copyPhotosFrom.id
    ));
  }
  if (sourcePhotos) {
    statements.push(stmt(
      ctx.env,
      `INSERT INTO deal_photos (deal_id, position, mime, data, sha256, bytes, phash, created_at)
       SELECT ${newDealId}, position, mime, data, sha256, bytes, phash, ? FROM ${sourcePhotos.from} WHERE ${sourcePhotos.where} = ?`,
      token,
      iso(now),
      sourcePhotos.id
    ));
  }
  if (source?.templateId) {
    statements.push(stmt(ctx.env, "UPDATE deal_templates SET used_count = used_count + 1, last_used_at = ? WHERE id = ?", iso(now), source.templateId));
  }
  await ctx.env.DB.batch(statements);
  return first(ctx.env, "SELECT * FROM deals WHERE token = ?", token);
}
__name(createDeal, "createDeal");
async function refreshDeal(ctx, deal) {
  if (deal && deal.status === "open" && new Date(deal.expires_at) <= ctx.now()) {
    await stmt(ctx.env, "UPDATE deals SET status = 'expired' WHERE id = ? AND status = 'open'", deal.id).run();
    return { ...deal, status: "expired" };
  }
  return deal;
}
__name(refreshDeal, "refreshDeal");
async function cancelDeal(ctx, seller, dealId) {
  const res = await stmt(ctx.env, "UPDATE deals SET status = 'cancelled' WHERE id = ? AND seller_id = ? AND status = 'open'", dealId, seller.id).run();
  if (res.meta.changes !== 1) throw new UserError("Only an unpaid, open link can be cancelled.");
}
__name(cancelDeal, "cancelDeal");
function priceBreakdown(deal) {
  return splitCharges({
    itemPrice: deal.item_price,
    deliveryFee: deal.delivery_fee,
    deliveryPayer: deal.delivery_payer,
    feePayer: deal.fee_payer,
    platformFee: deal.platform_fee,
    processingFee: deal.processing_fee
  });
}
__name(priceBreakdown, "priceBreakdown");
var photoRows = /* @__PURE__ */ __name((ctx, deal) => all(ctx.env, "SELECT position, sha256 FROM deal_photos WHERE deal_id = ? ORDER BY position", deal.id), "photoRows");
var dealPhotos = /* @__PURE__ */ __name(async (ctx, deal) => photoUrls(ctx, deal, await photoRows(ctx, deal)), "dealPhotos");
var dealPhotoHashes = /* @__PURE__ */ __name(async (ctx, deal) => (await photoRows(ctx, deal)).map((p2) => p2.sha256), "dealPhotoHashes");
async function sellerHistoryFor(ctx, seller) {
  const n = /* @__PURE__ */ __name((sql) => first(ctx.env, sql, seller.id).then((r) => r.n), "n");
  return {
    joined_at: seller.created_at,
    links_created: await n("SELECT COUNT(*) n FROM deals WHERE seller_id = ?"),
    paid_orders: await n("SELECT COUNT(*) n FROM orders WHERE seller_id = ? AND paid_at IS NOT NULL AND status != 'duplicate_refunded'"),
    completed: await n("SELECT COUNT(*) n FROM orders WHERE seller_id = ? AND status = 'completed'"),
    disputes: await n("SELECT COUNT(*) n FROM disputes d JOIN orders o ON o.id = d.order_id WHERE o.seller_id = ?"),
    decided_against: await n("SELECT COUNT(*) n FROM disputes d JOIN orders o ON o.id = d.order_id WHERE o.seller_id = ? AND d.fault = 'seller'"),
    // A TrustGap Ambassador: brought in enough sellers who completed protected deals.
    ambassador: ctx.config.referrals.on && await n("SELECT COUNT(*) n FROM referrals WHERE referrer_id = ? AND status = 'rewarded'") >= ctx.config.referrals.ambassadorAt,
    // Their invite code, so buyers who also sell can join with it (first deals free).
    invite_code: ctx.config.referrals.on ? await refCode(ctx, seller) : null
  };
}
__name(sellerHistoryFor, "sellerHistoryFor");
async function publicDealView(ctx, deal) {
  const seller = await getSeller(ctx, deal.seller_id);
  const q = priceBreakdown(deal);
  return {
    token: deal.token,
    // A suspended seller's open links show as paused (no payments) rather than open.
    status: deal.status === "open" && seller.suspended_at ? "paused" : deal.status,
    seller: { business_name: seller.business_name, identity_verified: Boolean(seller.identity_verified_at), history: await sellerHistoryFor(ctx, seller) },
    item_title: deal.item_title,
    item_description: deal.item_description,
    item_condition: deal.item_condition,
    quantity: deal.quantity,
    photos: await dealPhotos(ctx, deal),
    ships_from: deal.pickup_state,
    delivery: { address: deal.delivery_address, landmark: deal.delivery_landmark, state: deal.delivery_state },
    delivery_payer: deal.delivery_payer,
    delivery_days: deal.delivery_days,
    inspection_hours: deal.inspection_hours,
    dispute_fee: deal.dispute_fee,
    eta: deliveryEstimate(ctx.config, ctx.now(), deal),
    expires_at: deal.expires_at,
    fee_payer: deal.fee_payer,
    promo_applied: Boolean(deal.promo_code),
    promo_kind: deal.promo_code === FREE_DEAL_CODE ? "free_deal" : deal.promo_code ? "early_access" : null,
    price: {
      item: q.itemPrice,
      delivery: q.buyerDelivery,
      delivery_full: q.deliveryFee,
      platform_fee: q.buyerPlatformShare,
      platform_fee_full: q.platformFee,
      processing_fee: q.buyerProcessingShare,
      total: q.buyerTotal
    }
  };
}
__name(publicDealView, "publicDealView");

// src/core/orders.js
init_db();
init_crypto();

// src/lib/evidence.js
init_crypto();
var STAMP_MINUTES = 30;
var OLD_PHOTO_MINUTES = 60;
var SAME_PICTURE_DISTANCE = 8;
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var lagosTime = /* @__PURE__ */ __name((d) => d.toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }), "lagosTime");
async function issueStamp(ctx, order) {
  const code = Array.from(randomToken(8)).map((c) => CODE_ALPHABET[c.charCodeAt(0) % CODE_ALPHABET.length]).join("").slice(0, 4);
  const now = ctx.now();
  const token = await signLink(ctx.config.appSecret, `stamp-${order.id}-${code}-${Math.floor(now.getTime() / 1e3)}`, new Date(now.getTime() + STAMP_MINUTES * 6e4));
  return { code, token, text: `TrustGap \xB7 ${order.ref} \xB7 ${lagosTime(now)} \xB7 ${code}`, valid_minutes: STAMP_MINUTES };
}
__name(issueStamp, "issueStamp");
var hamming = /* @__PURE__ */ __name((a, b) => {
  let n = 0;
  for (let i = 0; i < 16; i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}, "hamming");
async function checkEvidence(ctx, order, photos, { listing = [], earlier = [] } = {}) {
  const now = ctx.now();
  return Promise.all(photos.map(async (p2) => {
    const flags = [];
    let stampCode = null;
    let capturedAt = null;
    if (p2.source === "camera") {
      const data = p2.stampToken && await verifyLink(ctx.config.appSecret, p2.stampToken, now);
      const m = data && /^stamp-(\d+)-([A-Z0-9]{4})-(\d+)$/.exec(data);
      if (!m) flags.push("stamp_invalid");
      else if (Number(m[1]) !== order.id) flags.push("stamp_other_order");
      else {
        stampCode = m[2];
        capturedAt = new Date(Number(m[3]) * 1e3).toISOString();
      }
    } else {
      flags.push("not_camera");
      if (!p2.takenAt || !p2.cameraInfo) flags.push("no_camera_info");
      else if (now.getTime() - new Date(p2.takenAt).getTime() > OLD_PHOTO_MINUTES * 6e4) flags.push(`taken:${p2.takenAt}`);
    }
    if (p2.phash) {
      for (const l of listing) if (l.phash && hamming(p2.phash, l.phash) <= SAME_PICTURE_DISTANCE) flags.push(`matches_listing:${l.position}`);
      if (earlier.some((e) => e.phash && hamming(p2.phash, e.phash) <= SAME_PICTURE_DISTANCE)) flags.push("matches_earlier_evidence");
    }
    if (photos.filter((q) => q.sha256 === p2.sha256).length > 1) flags.push("duplicate_in_report");
    return { ...p2, stamp_code: stampCode, captured_at: capturedAt, flags };
  }));
}
__name(checkEvidence, "checkEvidence");
function describeFlags(flags, { lagos = lagosTime } = {}) {
  return (flags || []).map((f) => {
    if (f === "not_camera") return "Chosen from the phone, not taken with the TrustGap camera";
    if (f === "no_camera_info") return "No camera details: could be a screenshot, a forwarded or edited picture";
    if (f.startsWith("taken:")) return `The phone says it was taken ${lagos(new Date(f.slice(6)))}, well before the report`;
    if (f === "stamp_invalid") return "Camera stamp doesn\u2019t check out (expired or altered)";
    if (f === "stamp_other_order") return "Camera stamp is from a different order";
    if (f.startsWith("matches_listing:")) return `Looks like the seller\u2019s listing photo ${f.split(":")[1]}`;
    if (f === "matches_earlier_evidence") return "Looks like a photo already sent in this case";
    if (f === "duplicate_in_report") return "The same picture was sent twice";
    return f;
  });
}
__name(describeFlags, "describeFlags");

// src/core/statements.js
init_db();
init_common();

// src/core/returns.js
init_db();
init_crypto();
init_common();

// src/core/alerts.js
init_db();
init_common();
async function crAdmin(ctx) {
  return first(ctx.env, "SELECT * FROM staff WHERE role = 'cr_admin' AND disabled_at IS NULL");
}
__name(crAdmin, "crAdmin");
var adminPhone = /* @__PURE__ */ __name((ctx) => ctx.config.adminAlertPhone ? normalisePhone(ctx.config.adminAlertPhone) : null, "adminPhone");
var WHO = { buyer: "the buyer", seller: "the seller", rider: "the rider", courier: "the courier", admin: "staff" };
async function alertNewDispute(ctx, orderId) {
  const order = await getOrder(ctx, orderId);
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? ORDER BY id DESC", orderId);
  if (!order || !dispute) return;
  const lead = await crAdmin(ctx);
  const phones = [...new Set([adminPhone(ctx), lead?.phone].filter(Boolean))];
  const sms = `TrustGap alert: new dispute ${caseRef(order, dispute)}, "${DISPUTE_CATEGORIES[dispute.category] || dispute.category}", ${formatNaira(order.amount)} order, opened by ${WHO[dispute.opened_by] || dispute.opened_by}. Open: ${ctx.config.siteUrl}/admin/order.html?id=${order.id}`;
  for (const phone of phones) await ctx.notify.send({ orderId: order.id, event: "staff_alert_dispute", phone, sms });
}
__name(alertNewDispute, "alertNewDispute");
async function alertDecision(ctx, order, dispute, { by, summary }) {
  const phone = adminPhone(ctx);
  if (!phone || by === "admin") return;
  await ctx.notify.send({
    orderId: order.id,
    event: "staff_alert_decision",
    phone,
    sms: `TrustGap: ${String(by).replace(/^team:/, "")} decided case ${caseRef(order, dispute)}. ${summary}`.slice(0, 600)
  });
}
__name(alertDecision, "alertDecision");
async function alertPaymentReview(ctx, order, item) {
  const lead = await crAdmin(ctx);
  const phones = [...new Set([adminPhone(ctx), lead?.phone].filter(Boolean))];
  const what = item.reason === "paid_twice" ? `${formatNaira(item.got)} arrived for order ${order.ref}, which was already paid (refund it)` : `${formatNaira(item.got)} arrived for order ${order.ref}, but the deal is ${formatNaira(item.expected)}`;
  const sms = `TrustGap alert: payment to check. ${what}. Accept or refund: ${ctx.config.siteUrl}/admin/order.html?id=${order.id}`;
  for (const phone of phones) await ctx.notify.send({ orderId: order.id, event: "staff_alert_payment", phone, sms });
}
__name(alertPaymentReview, "alertPaymentReview");
async function alertPaymentDecision(ctx, order, { by, action }) {
  const phone = adminPhone(ctx);
  if (!phone || by === "admin") return;
  await ctx.notify.send({
    orderId: order.id,
    event: "staff_alert_decision",
    phone,
    sms: `TrustGap: ${String(by).replace(/^team:/, "")} ${action === "accept" ? "accepted" : "refunded"} a payment under review on order ${order.ref}.`
  });
}
__name(alertPaymentDecision, "alertPaymentDecision");

// src/core/returns.js
var RETURN_LABELS = {
  with_rider: "Rider is taking it back to the seller",
  booked: "Return booked: a rider will collect it from the buyer",
  picked_up: "Collected from the buyer",
  out_for_delivery: "On the way back to the seller",
  attempt_failed: "Collection attempt failed",
  received: "Seller has the item back",
  cancelled: "Return cancelled"
};
var OPEN = ["with_rider", "booked", "picked_up", "out_for_delivery", "attempt_failed"];
var RETURN_STEPS = {
  picked_up: ["booked", "attempt_failed"],
  out_for_delivery: ["booked", "picked_up", "attempt_failed"],
  attempt_failed: ["booked", "picked_up", "out_for_delivery"]
};
var activeReturn = /* @__PURE__ */ __name((ctx, orderId) => first(ctx.env, "SELECT * FROM returns WHERE order_id = ? AND status != 'cancelled' ORDER BY id DESC", orderId), "activeReturn");
var isOpenReturn = /* @__PURE__ */ __name((ret) => Boolean(ret && OPEN.includes(ret.status)), "isOpenReturn");
var revealReturnPin = /* @__PURE__ */ __name((ctx, ret) => decrypt(ret.pin_enc, ctx.config.appSecret), "revealReturnPin");
async function returnView(ctx, ret, { withPin = false } = {}) {
  if (!ret) return null;
  return {
    id: ret.id,
    kind: ret.kind,
    status: ret.status,
    label: ret.problem_at ? "Seller has it back but reported it isn\u2019t what was delivered" : RETURN_LABELS[ret.status] || ret.status,
    problem: Boolean(ret.problem_at),
    problem_note: ret.problem_note || null,
    open: isOpenReturn(ret),
    deadline_at: ret.deadline_at,
    received_at: ret.received_at,
    received_by: ret.received_by,
    // After a problem report the seller still needs the code: a Fez rider can only close the job with it.
    // Fez returns: Fez's own code for the seller (read from Fez at dispatch), never TrustGap's PIN.
    code_by_courier: courierGivesCode(ctx, ret.courier),
    ...withPin && (isOpenReturn(ret) || ret.problem_at) ? courierGivesCode(ctx, ret.courier) ? { courier_code: await revealCourierCode(ctx, ret) } : { pin: await revealReturnPin(ctx, ret) } : {}
  };
}
__name(returnView, "returnView");
async function newPin(ctx) {
  const pin = randomDigits(4);
  return { pin, enc: await encrypt(pin, ctx.config.appSecret) };
}
__name(newPin, "newPin");
var pinSms = /* @__PURE__ */ __name((order, pin) => `Your TrustGap return PIN for order ${order.ref} is ${pin}. Check the returned item first, then give the rider this PIN. If it isn't your item, don't accept it and contact TrustGap.`, "pinSms");
async function startDoorReturn(ctx, order, { received = false, by = "courier" } = {}) {
  if (await activeReturn(ctx, order.id)) return null;
  const { pin, enc: enc2 } = await newPin(ctx);
  const now = iso(ctx.now());
  await insert(ctx.env, "returns", {
    order_id: order.id,
    kind: "door",
    status: received ? "received" : "with_rider",
    pin_enc: enc2,
    courier: order.courier,
    delivery_ref: order.delivery_ref,
    received_at: received ? now : null,
    received_by: received ? by : null,
    created_at: now
  });
  await logEvent(ctx, order.id, by, received ? "return_received" : "return_started", received ? "returned by the courier" : "refused at the door");
  if (received) {
    await update(ctx.env, "orders", order.id, { delivery_status: "returned" });
  } else {
    const seller = await getSeller(ctx, order.seller_id);
    await ctx.notify.send({ orderId: order.id, event: "return_pin", phone: seller.phone, email: seller.email, sms: courierGivesCode(ctx, order.courier) ? `TrustGap: the buyer refused order ${order.ref} at the door and Fez Delivery is bringing it back to you. When it arrives, check it\u2019s your item, as you sent it, before you accept it. If it isn\u2019t, contact TrustGap.` : `TrustGap: the buyer refused order ${order.ref} at the door and the rider is bringing it back. ${pinSms(order, pin)}` });
  }
  return activeReturn(ctx, order.id);
}
__name(startDoorReturn, "startDoorReturn");
async function bookPickupReturn(ctx, order, { parcelWithBuyer = false, by = "admin" } = {}) {
  if (await activeReturn(ctx, order.id)) throw new UserError("A return already exists for this order.");
  if (!order.delivered_at && !parcelWithBuyer) throw new UserError("The item never reached the buyer, so there is nothing to collect.");
  const deal = await getDeal(ctx, order.deal_id);
  const seller = await getSeller(ctx, order.seller_id);
  if (fakePaymentRealCourier(ctx)) throw new UserError(FAKE_PAYMENT_REAL_COURIER);
  const { pin, enc: enc2 } = await newPin(ctx);
  const deadline = addHours(ctx.now(), ctx.config.returnPickupDays * 24);
  const id = await insert(ctx.env, "returns", {
    order_id: order.id,
    kind: "pickup",
    status: "booking",
    pin_enc: enc2,
    courier: ctx.logistics.name,
    deadline_at: iso(deadline),
    created_at: iso(ctx.now())
  });
  let booking;
  try {
    const riderToken = await signLink(ctx.config.appSecret, `return-${id}`, addHours(ctx.now(), ctx.config.riderLinkDays * 24));
    booking = await ctx.logistics.bookReturn({ order, deal, seller, pin, ref: `${order.ref}-R`, riderToken });
  } catch (err) {
    await run(ctx.env, "DELETE FROM returns WHERE id = ?", id);
    throw new UserError(`Could not book the return with the courier: ${err.message}`);
  }
  let cost = null;
  try {
    cost = (await ctx.logistics.quote({ pickupState: order.delivery_state, dropoffState: deal.pickup_state, weightKg: deal.weight_kg })).feeKobo;
  } catch {
  }
  await update(ctx.env, "returns", id, { status: "booked", delivery_ref: booking.deliveryRef, rider_url: booking.riderUrl || null, cost });
  if (cost) {
    await insert(ctx.env, "ledger", { order_id: order.id, kind: "return_cost", amount: cost, counterparty: ctx.logistics.name, status: "pending", created_at: iso(ctx.now()) });
  }
  await logEvent(ctx, order.id, by, "return_booked", { delivery_ref: booking.deliveryRef });
  await ctx.notify.send({
    orderId: order.id,
    event: "return_booked",
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: `TrustGap: a rider will collect "${deal.item_title}" from you to return it to the seller (order ${order.ref}). Please have it packed with everything that came with it by ${fmtDate(deadline)}. Your refund is sent once the seller receives it: ${trackUrl(ctx, order)}`
  });
  await ctx.notify.send({ orderId: order.id, event: "return_pin", phone: seller.phone, email: seller.email, sms: courierGivesCode(ctx, ctx.logistics.name) ? `TrustGap: the item from order ${order.ref} is being returned to you by Fez Delivery. Fez will text you a delivery code when the rider is on the way (it\u2019s also on your order page). Check the item first, then give the rider the code.` : `TrustGap: the item from order ${order.ref} is being returned to you. ${pinSms(order, pin)}` });
  return first(ctx.env, "SELECT * FROM returns WHERE id = ?", id);
}
__name(bookPickupReturn, "bookPickupReturn");
async function receiveReturn(ctx, ret, by) {
  const res = await run(
    ctx.env,
    `UPDATE returns SET status = 'received', received_at = ?, received_by = ? WHERE id = ? AND status IN (${OPEN.map(() => "?").join(", ")})`,
    iso(ctx.now()),
    by,
    ret.id,
    ...OPEN
  );
  if (res.meta.changes !== 1) return false;
  await run(ctx.env, "UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind = 'return_cost'", ret.order_id);
  if (ret.kind === "door") await update(ctx.env, "orders", ret.order_id, { delivery_status: "returned" });
  await logEvent(ctx, ret.order_id, by, "return_received");
  const order = await getOrder(ctx, ret.order_id);
  if (!await settleAfterReturn(ctx, order)) {
    await ctx.notify.send({ orderId: order.id, event: "return_received", phone: order.buyer_phone, sms: `TrustGap: the seller has received the returned item for order ${order.ref}. We'll send our decision shortly.` });
  }
  return true;
}
__name(receiveReturn, "receiveReturn");
async function verifyReturnPin(ctx, ret, pin, actor) {
  if (!isOpenReturn(ret)) throw new UserError("This return is already closed.");
  if (ret.pin_attempts >= ctx.config.pinMaxAttempts) throw new UserError("Too many wrong PINs. Contact TrustGap support to continue.");
  if (!safeEqual(str(pin), await revealReturnPin(ctx, ret))) {
    await run(ctx.env, "UPDATE returns SET pin_attempts = pin_attempts + 1 WHERE id = ?", ret.id);
    await logEvent(ctx, ret.order_id, actor, "wrong_return_pin");
    throw new UserError(`Wrong PIN. ${ctx.config.pinMaxAttempts - ret.pin_attempts - 1} attempt(s) left.`);
  }
  if (!await receiveReturn(ctx, ret, actor)) throw new UserError("This return was already updated.");
}
__name(verifyReturnPin, "verifyReturnPin");
async function applyReturnUpdate(ctx, ret, { status, note, actor }) {
  const from = RETURN_STEPS[status];
  if (!from) throw new UserError("Unknown return update.");
  const reason = str(note).slice(0, 500);
  if (status === "attempt_failed" && reason.length < 3) throw new UserError("Say what happened.");
  const res = await run(ctx.env, `UPDATE returns SET status = ? WHERE id = ? AND status IN (${from.map(() => "?").join(", ")})`, status, ret.id, ...from);
  if (res.meta.changes !== 1) throw new UserError(`Cannot mark "${RETURN_LABELS[status]}" while the return is "${RETURN_LABELS[ret.status] || ret.status}".`);
  await logEvent(ctx, ret.order_id, actor, "return_" + status, reason || null);
  if (status === "attempt_failed") {
    const order = await getOrder(ctx, ret.order_id);
    await ctx.notify.send({ orderId: order.id, event: "return_attempt_failed", phone: order.buyer_phone, sms: `TrustGap: the rider could not collect the return for order ${order.ref} (${reason}). Your refund waits until the item is back with the seller.` });
  }
}
__name(applyReturnUpdate, "applyReturnUpdate");
var STAGE_TO_STATUS = { picked_up: "picked_up", out_for_delivery: "out_for_delivery" };
async function syncReturnStatus(ctx, ret) {
  if (!isOpenReturn(ret) || ret.kind !== "pickup" || !ret.delivery_ref || ret.courier !== ctx.logistics.name) return null;
  const st = await ctx.logistics.getStatus(ret.delivery_ref);
  if (!st) return null;
  await saveCourierCode(ctx, "returns", ret, st.code);
  if (st.raw && st.raw !== ret.courier_status) {
    await update(ctx.env, "returns", ret.id, { courier_status: st.raw });
    await logEvent(ctx, ret.order_id, "courier", "return_courier_status", st.reason ? `${st.raw}: ${st.reason}` : st.raw);
  }
  if (st.stage === "delivered") await receiveReturn(ctx, ret, "courier");
  else if (STAGE_TO_STATUS[st.stage] && st.stage !== ret.status) await update(ctx.env, "returns", ret.id, { status: STAGE_TO_STATUS[st.stage] });
  return st;
}
__name(syncReturnStatus, "syncReturnStatus");
async function cancelReturn(ctx, ret, note) {
  if (!isOpenReturn(ret)) throw new UserError("Only an open return can be cancelled.");
  const reason = str(note);
  if (reason.length < 5) throw new UserError("Say why the return is cancelled.");
  await run(ctx.env, "UPDATE returns SET status = 'cancelled' WHERE id = ?", ret.id);
  await run(ctx.env, "UPDATE ledger SET status = 'cancelled' WHERE order_id = ? AND kind = 'return_cost' AND status = 'pending'", ret.order_id);
  await run(ctx.env, "UPDATE disputes SET status = 'open' WHERE order_id = ? AND status = 'awaiting_return'", ret.order_id);
  await logEvent(ctx, ret.order_id, "admin", "return_cancelled", reason);
  if (ret.kind === "pickup" && ret.delivery_ref && ctx.logistics.cancel) {
    try {
      await ctx.logistics.cancel(ret.delivery_ref, reason);
    } catch (err) {
      console.error("courier cancel failed", ret.delivery_ref, err.message);
    }
  }
}
__name(cancelReturn, "cancelReturn");
var MAX_RETURN_PROBLEM_PHOTOS = 3;
async function reportReturnProblem(ctx, ret, input) {
  if (!isOpenReturn(ret)) throw new UserError("This return is already closed. Contact TrustGap support.");
  const description = str(input.description).slice(0, 2e3);
  if (description.length < 10) throw new UserError("Describe what is wrong with the item that came back.");
  const order = await getOrder(ctx, ret.order_id);
  const photos = await checkedEvidence(ctx, order, await parsePhotos(input.photos, MAX_RETURN_PROBLEM_PHOTOS));
  if (!photos.length) throw new UserError("Add at least one photo showing what came back.");
  const now = iso(ctx.now());
  const before = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? AND status IN ('open', 'awaiting_return') ORDER BY id DESC", order.id);
  const context = before?.status === "awaiting_return" ? ` (Earlier decision, now set aside: refund ${(before.buyer_refund / 100).toLocaleString("en-NG")} naira.)` : "";
  const won = await transition(ctx, order.id, ["disputed"], { status: "disputed" }, (h) => [
    h.sql(
      `UPDATE returns SET status = 'received', received_at = ?, received_by = 'seller', problem_at = ?, problem_note = ? WHERE id = ? AND status IN (${OPEN.map(() => "?").join(", ")})`,
      now,
      now,
      description,
      ret.id,
      ...OPEN
    ),
    h.sql("UPDATE disputes SET status = 'superseded' WHERE order_id = ? AND status IN ('open', 'awaiting_return')", order.id),
    h.insert("disputes", { order_id: order.id, opened_by: "seller", category: "returned_item_problem", description: description + context, status: "open", created_at: now }),
    ...photos.map((p2, i) => evidencePhotoStmt(h, ctx, order.id, i + 1, p2)),
    h.sql("UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind = 'return_cost'", order.id),
    ...ret.kind === "door" ? [h.sql("UPDATE orders SET delivery_status = 'returned' WHERE id = ?", order.id)] : [],
    h.event("seller", "return_received_with_problem", { description, photos: photos.length })
  ]);
  if (!won) throw new UserError("This order changed while you were reporting. Refresh and try again.", 409);
  const seller = await getSeller(ctx, order.seller_id);
  await ctx.notify.send({
    orderId: order.id,
    event: "return_problem",
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: `TrustGap: the seller says the item returned for order ${order.ref} isn't what was delivered. Any refund is on hold while TrustGap reviews. Send any photos or video you have of the item before you handed it over: ${trackUrl(ctx, order)}`
  });
  await ctx.notify.send({
    orderId: order.id,
    event: "return_problem",
    phone: seller.phone,
    sms: `TrustGap: we've recorded the item for order ${order.ref} as back with you, with your report. You can now give the rider ${courierGivesCode(ctx, ret.courier) ? "the code" : "your return PIN"} so they can leave. TrustGap will review and decide.`
  });
  await alertNewDispute(ctx, order.id);
}
__name(reportReturnProblem, "reportReturnProblem");

// src/core/statements.js
var PARTIES = { buyer: "Buyer", seller: "Seller", rider: "Rider", courier: "Courier" };
var MAX_PER_PARTY = 5;
var openCase = /* @__PURE__ */ __name((ctx, orderId) => first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? AND status IN ('open', 'awaiting_return') ORDER BY id DESC", orderId), "openCase");
async function addStatement(ctx, order, { party, body, photos: photoInput, parcel = null }) {
  if (!PARTIES[party]) throw new UserError("Unknown party.");
  const dispute = await openCase(ctx, order.id);
  if (!dispute) throw new UserError("There is no open case on this order to add to.");
  const text = str(body).slice(0, 2e3);
  if (text.length < 3) throw new UserError("Say what happened.");
  if (parcel && !PARCEL_LOCATIONS[parcel]) throw new UserError("Choose where the parcel is.");
  const count = await first(ctx.env, "SELECT COUNT(*) n FROM dispute_statements WHERE dispute_id = ? AND party = ?", dispute.id, party);
  if (count.n >= MAX_PER_PARTY) throw new UserError("You\u2019ve already added your side several times. Contact TrustGap support for anything else.");
  const photos = await checkedEvidence(ctx, order, await parsePhotos(photoInput, MAX_DISPUTE_PHOTOS));
  const now = iso(ctx.now());
  const id = await insert(ctx.env, "dispute_statements", { dispute_id: dispute.id, party, body: text, parcel_location: parcel, created_at: now });
  for (const [i, p2] of photos.entries()) {
    await insert(ctx.env, "dispute_photos", {
      dispute_id: dispute.id,
      statement_id: id,
      position: 100 + i,
      mime: p2.mime,
      data: p2.data,
      sha256: p2.sha256,
      bytes: p2.bytes,
      source: p2.source,
      stamp_code: p2.stamp_code,
      captured_at: p2.captured_at,
      phash: p2.phash,
      flags: JSON.stringify(p2.flags || []),
      created_at: now
    });
  }
  await logEvent(ctx, order.id, party, "statement_added", { party, parcel, photos: photos.length });
  await followParcel(ctx, await getOrder(ctx, order.id), party, parcel);
  return { dispute_id: dispute.id, statement_id: id };
}
__name(addStatement, "addStatement");
async function followParcel(ctx, order, party, parcel) {
  if (!parcel || order.delivered_at || !order.dispatched_at) return;
  if (await activeReturn(ctx, order.id)) return;
  try {
    if (parcel === "rider" && ["rider", "courier"].includes(party)) {
      await run(ctx.env, "UPDATE orders SET delivery_status = 'refused' WHERE id = ?", order.id);
      await startDoorReturn(ctx, order, { by: party });
    } else if (parcel === "buyer") {
      await bookPickupReturn(ctx, order, { parcelWithBuyer: true, by: "buyer" });
    }
  } catch (err) {
    await logEvent(ctx, order.id, "system", "return_booking_failed", err.message);
  }
}
__name(followParcel, "followParcel");
async function caseView(ctx, dispute, { viewer = "staff" } = {}) {
  if (!dispute) return null;
  const rows = await all(ctx.env, "SELECT * FROM dispute_statements WHERE dispute_id = ? ORDER BY id", dispute.id);
  const opening = { id: null, party: dispute.opened_by, body: dispute.description, parcel_location: dispute.parcel_location, created_at: dispute.created_at, opening: true };
  const all_ = [opening, ...rows].filter((r) => PARTIES[r.party]);
  const visible = all_.filter((r) => viewer === "staff" || r.party === viewer || ["rider", "courier"].includes(r.party));
  const statements = await Promise.all(visible.map(async (r) => ({
    id: r.id,
    party: r.party,
    party_label: PARTIES[r.party],
    body: r.body,
    created_at: r.created_at,
    opening: Boolean(r.opening),
    parcel_location: r.parcel_location,
    parcel_label: r.parcel_location && PARCEL_LOCATIONS[r.parcel_location],
    photos: viewer === "staff" ? await evidenceDetails(ctx, dispute.id, { statementId: r.id }) : r.party === viewer ? await evidenceUrls(ctx, dispute.id, { statementId: r.id }) : []
  })));
  const claims = [
    ...dispute.parcel_location ? [{ party: dispute.opened_by, at: dispute.parcel_location }] : [],
    ...rows.filter((r) => r.parcel_location).map((r) => ({ party: r.party, at: r.parcel_location }))
  ];
  const latest = {};
  for (const c of claims) latest[c.party] = c.at;
  const places = new Set(Object.values(latest));
  return {
    statements,
    parties_heard: [.../* @__PURE__ */ new Set([dispute.opened_by, ...rows.map((r) => r.party)])],
    parcel_conflict: places.size > 1 ? Object.entries(latest).map(([p2, at]) => `${PARTIES[p2] || p2}: ${at === "rider" ? "the rider has it" : "the buyer has it"}`).join(" \xB7 ") : null
  };
}
__name(caseView, "caseView");

// src/core/orders.js
init_common();

// src/core/transfers.js
init_db();
init_crypto();
init_common();
var MAX_ACCOUNTS_PER_ORDER = 6;
var PAYABLE = ["awaiting_payment", "cancelled"];
var reviewList = /* @__PURE__ */ __name((order) => {
  try {
    return JSON.parse(order?.payment_review || "[]") || [];
  } catch {
    return [];
  }
}, "reviewList");
var reviewText = /* @__PURE__ */ __name((list2) => list2.length ? JSON.stringify(list2) : null, "reviewText");
var latestAccount = /* @__PURE__ */ __name((ctx, orderId) => first(ctx.env, "SELECT * FROM transfer_accounts WHERE order_id = ? ORDER BY id DESC LIMIT 1", orderId), "latestAccount");
function accountView(ctx, a) {
  if (!a) return null;
  return {
    bank_name: a.bank_name,
    account_number: a.account_number,
    account_name: a.account_name,
    amount: a.amount,
    expires_at: a.expires_at,
    expired: new Date(a.expires_at) <= ctx.now(),
    status: a.status,
    // Test mode only: the simulator's pretend bank app, to "send" the money.
    // With an EscrowPay test key: EscrowPay's hosted test checkout, where the sandbox payment is made.
    test_bank_url: ctx.payments.name === "mock" && ctx.config.testMode ? `${ctx.config.apiUrl}/mock/transfer/${encodeURIComponent(a.tx_ref)}` : ctx.payments.name === "escrowpay" && ctx.payments.isTest ? String(a.provider_ref || "").split("|")[2] || null : null
  };
}
__name(accountView, "accountView");
async function openTransferAccount(ctx, order, { actor = "buyer", notify = true } = {}) {
  if (!ctx.config.payByTransfer) throw new UserError("Bank transfer isn\u2019t available right now. Please pay with card.", 503);
  if (!PAYABLE.includes(order.status)) throw new UserError("This order has already been paid or closed.", 409);
  if (reviewList(order).length) {
    throw new UserError("A payment for this order is being checked by TrustGap. Please don\u2019t send any more money: we\u2019ll contact you within 24 hours.", 409);
  }
  const deal = await refreshDeal(ctx, await getDeal(ctx, order.deal_id));
  if (deal.status !== "open") throw new UserError("This order can no longer be paid. Ask the seller for a new link.", 410);
  const now = ctx.now();
  const latest = await latestAccount(ctx, order.id);
  if (latest && latest.status === "open" && new Date(latest.expires_at) > now && latest.amount === order.amount) {
    if (order.pay_method !== "transfer" || order.tx_ref !== latest.tx_ref) {
      await run(ctx.env, "UPDATE orders SET pay_method = 'transfer', tx_ref = ? WHERE id = ?", latest.tx_ref, order.id);
    }
    return latest;
  }
  const count = (await first(ctx.env, "SELECT COUNT(*) n FROM transfer_accounts WHERE order_id = ?", order.id)).n;
  if (count >= MAX_ACCOUNTS_PER_ORDER) {
    throw new UserError(`This order has had too many account numbers. ${ctx.config.cardPayments ? "Pay with card instead, or ask" : "Ask"} the seller for a new link.`, 429);
  }
  const txRef = "TGTX-" + randomToken(12);
  let acct;
  try {
    acct = await ctx.payments.createTransferAccount({ order, txRef });
  } catch (err) {
    console.error("transfer account failed", order.ref, err.message);
    await logEvent(ctx, order.id, actor, "transfer_account_failed", { error: String(err.message).slice(0, 300) }).catch(() => {
    });
    const why = ctx.config.testMode ? ` (Test mode: ${String(err.message).slice(0, 240)})` : "";
    if (err.seller) throw new UserError(`The seller needs to finish verifying their account before this order can be paid. Please contact the seller.${why}`, 409);
    throw new UserError(err.locked ? err.message : `We couldn\u2019t create an account number right now. Try again in a minute${ctx.config.cardPayments ? ", or pay with card" : ""}.${why}`, 503);
  }
  if (!acct?.accountNumber) throw new UserError(`We couldn\u2019t create an account number right now. Try again in a minute${ctx.config.cardPayments ? ", or pay with card" : ""}.`, 503);
  const limit = new Date(now.getTime() + ctx.config.transferMinutes * 6e4);
  const expires = acct.expiresAt && acct.expiresAt < limit ? acct.expiresAt : limit;
  await insert(ctx.env, "transfer_accounts", {
    order_id: order.id,
    tx_ref: txRef,
    bank_name: acct.bankName,
    account_number: acct.accountNumber,
    account_name: acct.accountName || ctx.config.transferAccountName,
    amount: order.amount,
    provider_ref: acct.providerRef,
    status: "open",
    expires_at: iso(expires),
    created_at: iso(now)
  });
  await run(ctx.env, `UPDATE orders SET tx_ref = ?, pay_method = 'transfer',
      status = CASE WHEN status = 'cancelled' THEN 'awaiting_payment' ELSE status END,
      closed_at = CASE WHEN status = 'cancelled' THEN NULL ELSE closed_at END
    WHERE id = ? AND status IN ('awaiting_payment', 'cancelled')`, txRef, order.id);
  await logEvent(ctx, order.id, actor, "transfer_account_created", { bank: acct.bankName, last4: acct.accountNumber.slice(-4), expires_at: iso(expires) });
  const fresh = await first(ctx.env, "SELECT * FROM transfer_accounts WHERE tx_ref = ?", txRef);
  if (notify) {
    await ctx.notify.send({
      orderId: order.id,
      event: "transfer_account",
      phone: order.buyer_phone,
      sms: `TrustGap: to pay for order ${order.ref}, transfer exactly ${formatNaira(order.amount)} to ${fresh.bank_name} ${fresh.account_number} (${fresh.account_name}) before ${fmtDate(expires)}. This number is for this order only. Track: ${trackUrl(ctx, order)}`
    });
  }
  return fresh;
}
__name(openTransferAccount, "openTransferAccount");
async function flagPaymentReview(ctx, order, v, txRef, actor, reason) {
  for (let tries = 0; tries < 3; tries++) {
    const current = tries ? await getOrder(ctx, order.id) : order;
    const list2 = reviewList(current);
    if (list2.some((r) => r.tx_ref === txRef)) return;
    const item = { tx_ref: txRef, reason, got: v.amount, expected: current.amount, currency: v.currency || "NGN", provider_tx_id: v.providerTxId || null, at: iso(ctx.now()) };
    const claim = await run(
      ctx.env,
      "UPDATE orders SET payment_review = ? WHERE id = ? AND COALESCE(payment_review, '') = ?",
      reviewText([...list2, item]),
      current.id,
      current.payment_review || ""
    );
    if (claim.meta.changes !== 1) continue;
    await run(ctx.env, "UPDATE transfer_accounts SET status = 'review' WHERE tx_ref = ?", txRef);
    await logEvent(ctx, current.id, actor, "payment_review", item);
    const where = `your ${current.refund_bank_name} account ending ${current.refund_account_last4}`;
    await ctx.notify.send({
      orderId: current.id,
      event: "payment_review_buyer",
      phone: current.buyer_phone,
      email: current.buyer_email,
      sms: reason === "paid_twice" ? `TrustGap: order ${current.ref} was already paid, so the extra ${formatNaira(v.amount)} you sent will be refunded to ${where}. TrustGap will confirm within 24 hours.` : `TrustGap: we received ${formatNaira(v.amount)} for order ${current.ref}, but this deal is ${formatNaira(current.amount)}, so the payment has not gone through. Please don\u2019t send any more money. TrustGap will contact you within 24 hours and refund ${where} if needed. Track: ${trackUrl(ctx, current)}`,
      emailSubject: `About your payment for order ${current.ref}`
    });
    await alertPaymentReview(ctx, current, item);
    return;
  }
}
__name(flagPaymentReview, "flagPaymentReview");
async function resolvePaymentReview(ctx, orderId, { tx_ref: txRef, action }, who) {
  const order = await getOrder(ctx, orderId);
  if (!order) throw new UserError("Order not found.", 404);
  const list2 = reviewList(order);
  const item = list2.find((r) => r.tx_ref === txRef);
  if (!item) throw new UserError("That payment has already been handled.", 409);
  const rest = list2.filter((r) => r !== item);
  if (action === "accept") {
    if (item.reason !== "amount" || item.currency !== "NGN" || item.got < order.amount) {
      throw new UserError("Only a payment that covers the full deal amount can be accepted. Refund this one instead.");
    }
    if (!PAYABLE.includes(order.status)) throw new UserError("This order is already paid. Refund this payment instead.", 409);
    const v = { status: "successful", amount: item.got, currency: "NGN", providerTxId: item.provider_tx_id };
    const paid = await markPaid(ctx, order, v, who, { txRef, extra: item.got - order.amount, review: reviewText(rest) });
    if (paid.status === "awaiting_payment" || paid.status === "cancelled") throw new UserError("The order changed while you were looking. Reload and try again.", 409);
    if (paid.status === "duplicate_refunded") await run(ctx.env, "UPDATE orders SET payment_review = ? WHERE id = ?", reviewText(rest), order.id);
    return { order: paid, action };
  }
  if (action !== "refund") throw new UserError("Choose accept or refund.");
  const claim = await run(ctx.env, "UPDATE orders SET payment_review = ? WHERE id = ? AND payment_review = ?", reviewText(rest), order.id, order.payment_review);
  if (claim.meta.changes !== 1) throw new UserError("That payment has already been handled.", 409);
  const settles = iso(settlesAt(ctx, ctx.now()));
  await insert(ctx.env, "ledger", ledgerRow(ctx, order.id, "collected", item.got, "buyer", "success"));
  await insert(ctx.env, "ledger", ledgerRow(ctx, order.id, "buyer_refund", item.got, "buyer", "pending", settles));
  await run(ctx.env, "UPDATE transfer_accounts SET status = 'refunded' WHERE tx_ref = ?", txRef);
  await logEvent(ctx, order.id, who, "payment_review_refunded", { tx_ref: txRef, amount: item.got });
  await sendPendingTransfers(ctx, order.id);
  await ctx.notify.send({
    orderId: order.id,
    event: "payment_review_refund",
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: `TrustGap: your payment of ${formatNaira(item.got)} for order ${order.ref} is being refunded in full to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.${PAYABLE.includes(order.status) ? ` To go ahead with the deal, pay exactly ${formatNaira(order.amount)} from your tracking page: ${trackUrl(ctx, order)}` : ""}`,
    emailSubject: `Refund for order ${order.ref}`
  });
  return { order: await getOrder(ctx, order.id), action };
}
__name(resolvePaymentReview, "resolvePaymentReview");
async function sweepTransferAccounts(ctx, confirm) {
  const now = ctx.now();
  const since = iso(new Date(now.getTime() - 3 * 36e5));
  let checked = 0;
  for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE status = 'open' AND expires_at <= ? AND expires_at > ? ORDER BY id LIMIT 20", iso(now), since)) {
    try {
      await confirm(ctx, a.tx_ref, "system");
      checked++;
    } catch (err) {
      console.error("transfer account check failed", a.tx_ref, err.message);
    }
  }
  return checked;
}
__name(sweepTransferAccounts, "sweepTransferAccounts");

// src/core/buyers.js
init_db();
init_common();
var BUYER_ID_TYPES = { nin: "NIN", bvn: "BVN" };
var TRIES_PER_DAY = 3;
async function verifiedBuyer(ctx, { name, phone, email, input }) {
  if (!ctx.config.buyerVerification) return null;
  const known = await first(ctx.env, "SELECT * FROM escrow_buyers WHERE phone = ?", phone);
  const idNumber = str(input.buyer_id_number).replace(/\s/g, "");
  if (known && !idNumber) {
    if (!sandboxName(ctx, known.verified_name) && !namesMatch(name, known.verified_name)) {
      throw new UserError(`This phone number was verified under a different name. Enter your name as on your ${BUYER_ID_TYPES[known.id_type] || "NIN or BVN"}, or use your own phone number.`);
    }
    return known.party_id;
  }
  const idType = str(input.buyer_id_type).toLowerCase();
  if (!BUYER_ID_TYPES[idType]) throw new UserError("Choose NIN or BVN to verify your identity. This is needed once, before your first payment.");
  if (!/^\d{11}$/.test(idNumber)) throw new UserError(`Your ${BUYER_ID_TYPES[idType]} is 11 digits.`);
  const dob = str(input.buyer_dob);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new UserError("Enter your date of birth, as on your " + BUYER_ID_TYPES[idType] + ".");
  if (!(input.buyer_id_consent === true || input.buyer_id_consent === "yes")) {
    throw new UserError(`Tick the box to agree to TrustGap\u2019s payment partner checking your ${BUYER_ID_TYPES[idType]}.`);
  }
  if (!await hit(ctx, `buyer-id:${phone}:${iso(ctx.now()).slice(0, 10)}`, TRIES_PER_DAY, 86400)) {
    throw new UserError("Too many identity checks for this phone number today. Please try again tomorrow, or contact TrustGap support.", 429);
  }
  let person;
  await recordIdCheck(ctx);
  try {
    person = await ctx.identity.verify({ idType, idNumber, dob, email, phone, name });
  } catch (err) {
    if (err.retryable) throw new UserError(`Identity check unavailable: ${err.message}`, 503);
    throw new UserError(`We couldn\u2019t verify that ${BUYER_ID_TYPES[idType]}: ${String(err.message).replace(/\.$/, "")}. Check the number and your date of birth.`);
  }
  const officialName = person.fullName || [person.firstName, person.middleName, person.lastName].filter(Boolean).join(" ");
  if (!sandboxName(ctx, officialName) && !namesMatch(name, officialName)) {
    throw new UserError(`This ${BUYER_ID_TYPES[idType]} is registered to a different name. Enter your full name as it is on your ${BUYER_ID_TYPES[idType]}.`);
  }
  if (person.dob && person.dob !== dob) throw new UserError(`The date of birth doesn\u2019t match the ${BUYER_ID_TYPES[idType]} record.`);
  if (!person.partyId) throw new UserError("Identity check unavailable: please try again in a few minutes.", 503);
  await run(
    ctx.env,
    `INSERT INTO escrow_buyers (phone, party_id, verified_name, id_type, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(phone) DO UPDATE SET party_id = excluded.party_id, verified_name = excluded.verified_name, id_type = excluded.id_type`,
    phone,
    person.partyId,
    officialName.toUpperCase(),
    idType,
    iso(ctx.now())
  );
  return person.partyId;
}
__name(verifiedBuyer, "verifiedBuyer");
async function recordIdCheck(ctx) {
  if (ctx.identity?.name !== "escrowpay" || ctx.payments?.isTest || !(ctx.config.idCheckFeeKobo > 0)) return;
  try {
    await run(
      ctx.env,
      "INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (NULL, ?, ?, ?, ?, ?)",
      "id_check",
      ctx.config.idCheckFeeKobo,
      "escrowpay",
      "success",
      iso(ctx.now())
    );
  } catch (err) {
    console.error("id check cost not recorded", err.message);
  }
}
__name(recordIdCheck, "recordIdCheck");
async function lockedBuyers(ctx) {
  const rows = await all(ctx.env, "SELECT key, count, reset_at FROM rate_limits WHERE key LIKE 'buyer-id:%' AND reset_at > ? ORDER BY reset_at DESC LIMIT 100", iso(ctx.now()));
  return rows.map((r) => ({ phone: r.key.split(":")[1], tries: r.count, locked: r.count >= TRIES_PER_DAY, until: r.reset_at }));
}
__name(lockedBuyers, "lockedBuyers");
async function resetBuyerChecks(ctx, phoneInput) {
  let phone;
  try {
    phone = normalisePhone(phoneInput);
  } catch {
    throw new UserError("Enter the buyer\u2019s phone number.");
  }
  const res = await run(ctx.env, "UPDATE rate_limits SET count = 0 WHERE key LIKE ?", `buyer-id:${phone}:%`);
  return { phone, reset: res.meta.changes > 0 };
}
__name(resetBuyerChecks, "resetBuyerChecks");

// src/core/orders.js
var fakePaymentRealCourier = /* @__PURE__ */ __name((ctx) => ctx.payments.name === "mock" && Boolean(ctx.logistics.live), "fakePaymentRealCourier");
var FAKE_PAYMENT_REAL_COURIER = "Payments are simulated (test mode) but Fez is live, so booking would send a real rider for an unpaid order. Use Fez sandbox for testing, or switch to real payments.";
async function startCheckout(ctx, deal, promoInput, { acknowledged = false, termsAccepted = false } = {}) {
  deal = await refreshDeal(ctx, deal);
  if (deal.status !== "open") throw new UserError("This link is no longer available.", 410);
  if ((await getSeller(ctx, deal.seller_id)).suspended_at) throw new UserError("This link isn\u2019t available right now. Contact the seller.", 410);
  const promo = await buyerPromo(ctx, deal, promoInput);
  const ackAt = acknowledged ? iso(ctx.now()) : null;
  const tosAt = termsAccepted ? iso(ctx.now()) : null;
  const { json: json2, hash } = await snapshotTerms(deal, await getSeller(ctx, deal.seller_id), await dealPhotoHashes(ctx, deal), promo, ackAt, tosAt);
  const id = randomToken(15);
  await insert(ctx.env, "checkouts", { id, deal_id: deal.id, terms_json: json2, terms_hash: hash, created_at: iso(ctx.now()) });
  return { checkout_id: id, terms_hash: hash, total: JSON.parse(json2).money.buyer_total, promo };
}
__name(startCheckout, "startCheckout");
async function buyerPromo(ctx, deal, input) {
  const code = await checkPromo(ctx, input);
  if (!code) return null;
  if (deal.promo_code) throw new UserError("This link already has no TrustGap fee. Keep your code for another deal.");
  const discount = buyerPart(deal.fee_payer, deal.platform_fee);
  if (!discount) throw new UserError("The seller pays the TrustGap fee on this deal, so your code has nothing to remove. Keep it for another deal.");
  return { code, discount };
}
__name(buyerPromo, "buyerPromo");
async function getCheckout(ctx, deal, checkoutId) {
  const c = await first(ctx.env, "SELECT * FROM checkouts WHERE id = ? AND deal_id = ?", str(checkoutId), deal.id);
  if (!c || new Date(c.created_at) < addHours(ctx.now(), -2)) {
    throw new UserError("Your review session expired. Go back to step 1 and confirm the deal again.", 409);
  }
  return c;
}
__name(getCheckout, "getCheckout");
async function placeOrder(ctx, { deal, input }) {
  if ((await getSeller(ctx, deal.seller_id)).suspended_at) throw new UserError("This link isn\u2019t available right now. Contact the seller.", 410);
  const checkout = await getCheckout(ctx, deal, input.checkout_id);
  const buyerName = requireLength(input.buyer_name, "Full name", 3, 100);
  if (buyerName.split(/\s+/).length < 2) throw new UserError("Enter your full name (first and last name).");
  const buyerPhone = normalisePhone(input.buyer_phone);
  const buyerEmail = validEmail(input.buyer_email);
  const dealSeller = await getSeller(ctx, deal.seller_id);
  if (buyerPhone === dealSeller.phone) throw new UserError("This is your own payment link. A buyer has to pay for it with their own phone number.");
  const bankCode = str(input.refund_bank_code);
  const accountNumber = str(input.refund_account_number);
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError("Refund account number must be 10 digits.");
  const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw new UserError("Choose the bank for refunds.");
  let accountName;
  try {
    ({ accountName } = await ctx.payments.resolveAccount({ bankCode, accountNumber }));
  } catch (err) {
    throw new UserError(err.locked ? err.message : `Refund account: ${err.message}`, err.locked ? 503 : 400);
  }
  if (!sandboxName(ctx, accountName) && !namesMatch(buyerName, accountName)) {
    throw new UserError(
      `The refund account belongs to "${accountName}". Refunds can only go to an account in your own name. Use your own account, or enter your name exactly as your bank has it.`
    );
  }
  const terms = JSON.parse(checkout.terms_json);
  if (!terms.buyer_acknowledgement) {
    throw new UserError("Go back to step 1 and confirm you\u2019ve read what happens if you change your mind.", 409);
  }
  if (!terms.terms_of_service) {
    throw new UserError("Go back to step 1 and tick the box to accept the TrustGap Terms of Service.", 409);
  }
  const money = terms.money;
  const discount = money.promo_discount || 0;
  const total = deal.buyer_total - discount;
  if (input.expected_total !== void 0 && Number(input.expected_total) !== total) {
    throw new UserError(`This deal now costs ${formatNaira(total)}. Please go back to step 1 and check it again.`, 409);
  }
  const promoCode = discount ? await checkPromo(ctx, money.promo_code) : deal.promo_code || null;
  if (discount && await buyerUsedPromo(ctx, buyerPhone, promoCode)) {
    throw new UserError("This phone number has already used the early-access code. Go back to step 1 and remove it to continue.", 409);
  }
  const fresh = await refreshDeal(ctx, await getDeal(ctx, deal.id));
  if (fresh.status !== "open") throw new UserError("This link is no longer available.", 410);
  const buyerPartyId = await verifiedBuyer(ctx, { name: buyerName, phone: buyerPhone, email: buyerEmail, input });
  if (buyerPartyId && buyerPartyId === dealSeller.escrow_party_id) throw new UserError("This is your own payment link: the identity you verified is the seller\u2019s. A buyer has to pay for it.");
  const id = await insert(ctx.env, "orders", {
    ref: humanRef("TG"),
    deal_id: deal.id,
    seller_id: deal.seller_id,
    buyer_token: randomToken(18),
    buyer_name: buyerName,
    buyer_phone: buyerPhone,
    buyer_email: buyerEmail,
    delivery_address: deal.delivery_address,
    delivery_landmark: deal.delivery_landmark,
    delivery_state: deal.delivery_state,
    delivery_fee: deal.delivery_fee,
    platform_fee: deal.platform_fee - discount,
    processing_fee: deal.processing_fee,
    seller_payout: deal.seller_payout,
    promo_code: promoCode,
    promo_discount: discount,
    buyer_ack_at: terms.buyer_acknowledgement.at,
    buyer_terms_accepted_at: terms.terms_of_service.at,
    buyer_marketing_opt_in_at: input.marketing_opt_in === true || input.marketing_opt_in === "yes" ? iso(ctx.now()) : null,
    refund_bank_code: bankCode,
    refund_bank_name: bank.name,
    refund_account_enc: await encrypt(accountNumber, ctx.config.appSecret),
    refund_account_last4: accountNumber.slice(-4),
    refund_account_name: accountName,
    terms_json: checkout.terms_json,
    terms_hash: checkout.terms_hash,
    terms_accepted_at: checkout.created_at,
    amount: total,
    status: "awaiting_payment",
    tx_ref: "TGTX-" + randomToken(12),
    buyer_party_id: buyerPartyId,
    created_at: iso(ctx.now())
  });
  await logEvent(ctx, id, "buyer", "terms_accepted", { terms_hash: checkout.terms_hash });
  const order = await getOrder(ctx, id);
  if (input.pay_method === "transfer" || !ctx.config.cardPayments) {
    await openTransferAccount(ctx, order);
    return { order: await getOrder(ctx, id), payment_url: `${trackUrl(ctx, order)}&pay=transfer` };
  }
  await update(ctx.env, "orders", id, { pay_method: "card" });
  const { url } = await ctx.payments.createCheckout({ order, title: deal.item_title, buyerOrder: true });
  return { order, payment_url: url };
}
__name(placeOrder, "placeOrder");
async function retryPayment(ctx, order) {
  const deal = await refreshDeal(ctx, await getDeal(ctx, order.deal_id));
  if (!["awaiting_payment", "cancelled"].includes(order.status) || deal.status !== "open") {
    throw new UserError("This order can no longer be paid. Ask the seller for a new link.", 410);
  }
  if (order.payment_review) {
    throw new UserError("A payment for this order is being checked by TrustGap. Please don\u2019t pay again: we\u2019ll contact you within 24 hours.", 409);
  }
  if (!ctx.config.cardPayments) throw new UserError("Card payments aren\u2019t available. Get an account number to pay by bank transfer.", 409);
  await update(ctx.env, "orders", order.id, { tx_ref: "TGTX-" + randomToken(12), status: "awaiting_payment", closed_at: null, pay_method: "card" });
  const fresh = await getOrder(ctx, order.id);
  const { url } = await ctx.payments.createCheckout({ order: fresh, title: deal.item_title, buyerOrder: true });
  return { payment_url: url };
}
__name(retryPayment, "retryPayment");
async function confirmPayment(ctx, txRef, actor = "system") {
  const ref = str(txRef);
  let order = await first(ctx.env, "SELECT * FROM orders WHERE tx_ref = ?", ref);
  const account = await first(ctx.env, "SELECT * FROM transfer_accounts WHERE tx_ref = ?", ref);
  if (!order && account) order = await getOrder(ctx, account.order_id);
  if (!order) return null;
  if (!["awaiting_payment", "cancelled"].includes(order.status)) {
    if (account?.status === "open") {
      const v2 = await ctx.payments.verify(ref);
      if (v2.status === "successful") await flagPaymentReview(ctx, order, v2, ref, actor, "paid_twice");
      return getOrder(ctx, order.id);
    }
    return order;
  }
  if (account && account.status !== "open") return order;
  const v = await ctx.payments.verify(ref);
  if (v.status !== "successful") {
    if (v.status === "failed" && order.status === "awaiting_payment") await logEvent(ctx, order.id, actor, "payment_failed");
    return getOrder(ctx, order.id);
  }
  const expected = account ? account.amount : order.amount;
  if (v.currency !== "NGN" || (account ? v.amount !== expected : v.amount < expected)) {
    await logEvent(ctx, order.id, actor, "payment_mismatch", { expected, got: v.amount, currency: v.currency });
    await flagPaymentReview(ctx, order, v, ref, actor, "amount");
    return getOrder(ctx, order.id);
  }
  return markPaid(ctx, order, v, actor, { txRef: ref });
}
__name(confirmPayment, "confirmPayment");
async function markPaid(ctx, order, v, actor, { txRef = null, extra = 0, review } = {}) {
  const deal = await getDeal(ctx, order.deal_id);
  const now = ctx.now();
  const alreadyPaid = await first(
    ctx.env,
    `SELECT id FROM orders WHERE deal_id = ? AND id != ? AND status IN ('paid','shipping','delivered','disputed','completed','refunded')`,
    deal.id,
    order.id
  );
  if (alreadyPaid) return refundDuplicate(ctx, order, v, actor);
  const pin = randomDigits(4);
  const shipBy = addHours(now, deal.delivery_days * 24);
  let won;
  try {
    won = await transition(
      ctx,
      order.id,
      ["awaiting_payment", "cancelled"],
      {
        status: "paid",
        provider_tx_id: v.providerTxId,
        paid_at: iso(now),
        closed_at: null,
        delivery_pin_enc: await encrypt(pin, ctx.config.appSecret),
        ship_by: iso(shipBy),
        ...review !== void 0 ? { payment_review: review } : {}
      },
      (h) => [
        h.sql("UPDATE deals SET status = 'paid' WHERE id = ?", deal.id),
        h.insert("ledger", ledgerRow(ctx, order.id, "collected", v.amount, "buyer", "success")),
        h.event(actor, "payment_received", { amount: v.amount }),
        ...txRef ? [h.sql("UPDATE transfer_accounts SET status = 'paid' WHERE tx_ref = ?", txRef)] : [],
        ...extra > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "buyer_refund", extra, "buyer", "pending", iso(settlesAt(ctx, now))))] : []
      ]
    );
  } catch (err) {
    if (/UNIQUE/i.test(String(err.message))) return refundDuplicate(ctx, order, v, actor);
    throw err;
  }
  if (!won) return getOrder(ctx, order.id);
  if (extra > 0) {
    await sendPendingTransfers(ctx, order.id);
    await ctx.notify.send({
      orderId: order.id,
      event: "overpayment_refund",
      phone: order.buyer_phone,
      sms: `TrustGap: you paid ${formatNaira(extra)} more than order ${order.ref} costs. The extra is being refunded to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.`
    });
  }
  const seller = await getSeller(ctx, deal.seller_id);
  await ctx.notify.send({
    orderId: order.id,
    event: "payment_received_seller",
    phone: seller.phone,
    email: seller.email,
    sms: `TrustGap: payment confirmed. ${order.buyer_name} paid ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) and it is secured. Next: pack the item and book pickup in your dashboard before ${fmtDate(shipBy)}. You are paid after delivery and inspection.`,
    emailSubject: `Payment secured: order ${order.ref}`
  });
  const paidEta = estimateText(deliveryEstimate(ctx.config, ctx.now(), deal, { ...order, status: "paid", paid_at: iso(ctx.now()), ship_by: iso(shipBy) }));
  await ctx.notify.send({
    orderId: order.id,
    event: "payment_received_buyer",
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: courierGivesCode(ctx) ? `TrustGap: payment secured. ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) is held safely; ${seller.business_name} has been notified and is not paid until you have the item. When it\u2019s dispatched, Fez Delivery will text you a delivery code: inspect the item first, then give the rider the code. Estimated delivery: ${paidEta}. Track: ${trackUrl(ctx, order)}` : `TrustGap: payment secured. ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) is held safely; ${seller.business_name} has been notified and is not paid until you have the item. Your delivery PIN is ${pin}: inspect the item first, then share it. Estimated delivery: ${paidEta}. Track: ${trackUrl(ctx, order)}`,
    emailSubject: `Your TrustGap order ${order.ref}`
  });
  return getOrder(ctx, order.id);
}
__name(markPaid, "markPaid");
async function refundDuplicate(ctx, order, v, actor) {
  const now = ctx.now();
  const settles = iso(settlesAt(ctx, now));
  const won = await transition(
    ctx,
    order.id,
    ["awaiting_payment", "cancelled"],
    { status: "duplicate_refunded", provider_tx_id: v.providerTxId, paid_at: iso(now), closed_at: iso(now) },
    (h) => [
      h.insert("ledger", ledgerRow(ctx, order.id, "collected", v.amount, "buyer", "success")),
      h.insert("ledger", ledgerRow(ctx, order.id, "buyer_refund", v.amount, "buyer", "pending", settles)),
      h.event(actor, "duplicate_payment_refunded")
    ]
  );
  if (won) {
    await sendPendingTransfers(ctx, order.id);
    await ctx.notify.send({
      orderId: order.id,
      event: "duplicate_refund",
      phone: order.buyer_phone,
      email: order.buyer_email,
      sms: `TrustGap: this deal had already been paid for, so your payment of ${formatNaira(v.amount)} is being refunded in full to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.`
    });
  }
  return getOrder(ctx, order.id);
}
__name(refundDuplicate, "refundDuplicate");
async function revealPin(ctx, order) {
  return order.delivery_pin_enc ? decrypt(order.delivery_pin_enc, ctx.config.appSecret) : null;
}
__name(revealPin, "revealPin");
var courierGivesCode = /* @__PURE__ */ __name((ctx, courier = null) => courier ? courier === "fez" : Boolean(ctx.logistics.givesCode), "courierGivesCode");
var revealCourierCode = /* @__PURE__ */ __name((ctx, row) => row?.courier_code_enc ? decrypt(row.courier_code_enc, ctx.config.appSecret) : null, "revealCourierCode");
async function saveCourierCode(ctx, table, row, code) {
  if (!code || await revealCourierCode(ctx, row) === code) return;
  await update(ctx.env, table, row.id, { courier_code_enc: await encrypt(code, ctx.config.appSecret) });
}
__name(saveCourierCode, "saveCourierCode");
async function bookPickup(ctx, seller, orderId, packingNote) {
  const order = await first(ctx.env, "SELECT * FROM orders WHERE id = ? AND seller_id = ?", orderId, seller.id);
  if (!order) throw new UserError("Order not found.", 404);
  const note = str(packingNote).slice(0, 500);
  if (note.length < 5) {
    throw new UserError("Add a short packing note (serial number, colour, what is in the box). It is your evidence if there is a dispute.");
  }
  if (fakePaymentRealCourier(ctx)) throw new UserError(FAKE_PAYMENT_REAL_COURIER);
  const deal = await getDeal(ctx, order.deal_id);
  const won = await transition(ctx, order.id, ["paid"], {
    status: "shipping",
    delivery_status: "booking",
    packing_note: note,
    dispatched_at: iso(ctx.now())
  });
  if (!won) throw new UserError("Pickup can only be booked for a paid order that has not shipped.");
  let booking;
  try {
    booking = await ctx.logistics.book({ order: { ...order, packing_note: note }, deal, seller, pin: await revealPin(ctx, order) });
  } catch (err) {
    await update(ctx.env, "orders", order.id, { status: "paid", delivery_status: "not_booked", dispatched_at: null });
    throw new UserError(`Could not book the courier: ${err.message}`);
  }
  const courierCost = Math.min(deal.courier_cost ?? order.delivery_fee, order.delivery_fee);
  const margin = order.delivery_fee - courierCost;
  const ledgerInsert = /* @__PURE__ */ __name((kind, amount, to) => stmt(
    ctx.env,
    "INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    order.id,
    kind,
    amount,
    to,
    "pending",
    iso(ctx.now())
  ), "ledgerInsert");
  await ctx.env.DB.batch([
    stmt(
      ctx.env,
      "UPDATE orders SET delivery_status = 'booked', delivery_ref = ?, rider_url = ?, courier = ? WHERE id = ?",
      booking.deliveryRef,
      booking.riderUrl || null,
      ctx.logistics.name,
      order.id
    ),
    ledgerInsert("delivery_cost", courierCost, ctx.logistics.name),
    ...margin > 0 ? [ledgerInsert("delivery_margin", margin, "trustgap")] : []
  ]);
  await logEvent(ctx, order.id, "seller", "pickup_booked", { delivery_ref: booking.deliveryRef, packing_note: note });
  await ctx.notify.send({
    orderId: order.id,
    event: "pickup_booked",
    phone: order.buyer_phone,
    sms: `TrustGap: the seller is preparing "${deal.item_title}" and a courier pickup is booked (order ${order.ref}). Nothing to do yet; we\u2019ll text you when it\u2019s on the way. Track: ${trackUrl(ctx, order)}`
  });
  return booking;
}
__name(bookPickup, "bookPickup");
var DELIVERY_STEPS = {
  picked_up: { from: ["booked"], label: "Picked up from seller" },
  out_for_delivery: { from: ["booked", "picked_up", "attempt_failed"], label: "Out for delivery" },
  attempt_failed: { from: ["picked_up", "out_for_delivery"], label: "Delivery attempt failed" },
  refused: { from: ["picked_up", "out_for_delivery", "attempt_failed"], label: "Refused by buyer at the door" },
  returned: { from: ["refused"], label: "Returned to seller" }
};
var DELIVERY_LABELS = {
  not_booked: "Not booked",
  booking: "Booking courier",
  booked: "Pickup booked",
  delivered: "Delivered",
  ...Object.fromEntries(Object.entries(DELIVERY_STEPS).map(([k, v]) => [k, v.label]))
};
async function applyDeliveryUpdate(ctx, order, { status, note, actor }) {
  const step = DELIVERY_STEPS[status];
  if (!step) throw new UserError("Unknown delivery update.");
  if (status === "returned") throw new UserError("Enter the seller\u2019s return PIN to confirm you handed the item back.");
  const reason = str(note).slice(0, 500);
  if (["attempt_failed", "refused"].includes(status) && reason.length < 3) throw new UserError("Say what happened.");
  const res = await stmt(
    ctx.env,
    `UPDATE orders SET delivery_status = ? WHERE id = ? AND delivery_status IN (${step.from.map(() => "?").join(", ")})`,
    status,
    order.id,
    ...step.from
  ).run();
  if (res.meta.changes !== 1) {
    throw new UserError(`Cannot mark "${step.label}" while the parcel is "${DELIVERY_LABELS[order.delivery_status] || order.delivery_status}".`);
  }
  if (["picked_up", "out_for_delivery"].includes(status)) await run(ctx.env, "UPDATE orders SET picked_up_at = COALESCE(picked_up_at, ?) WHERE id = ?", iso(ctx.now()), order.id);
  await logEvent(ctx, order.id, actor, "delivery_" + status, reason || null);
  if (status === "refused") {
    await openDispute(ctx, await getOrder(ctx, order.id), { by: actor, category: "refused_at_door", description: reason });
    await startDoorReturn(ctx, await getOrder(ctx, order.id), { by: actor });
  } else {
    await deliveryNotice(ctx, order, status, reason);
  }
}
__name(applyDeliveryUpdate, "applyDeliveryUpdate");
async function deliveryNotice(ctx, order, stage, reason = "") {
  const seller = await getSeller(ctx, order.seller_id);
  const send = /* @__PURE__ */ __name((to, sms) => ctx.notify.send({ orderId: order.id, event: `delivery_${stage}${to === "seller" ? "_seller" : ""}`, phone: to === "seller" ? seller.phone : order.buyer_phone, sms }), "send");
  if (stage === "picked_up") {
    const eta = deliveryEstimate(ctx.config, ctx.now(), await getDeal(ctx, order.deal_id), await getOrder(ctx, order.id));
    await send("buyer", `TrustGap: your item for order ${order.ref} has been picked up from the seller.${eta ? ` Expected delivery: ${estimateText(eta)}.` : ""} Keep your phone on; we\u2019ll text you when it\u2019s out for delivery.`);
    await send("seller", `TrustGap: the courier has collected order ${order.ref}. Your part is nearly done; we\u2019ll tell you when it\u2019s delivered.`);
  } else if (stage === "out_for_delivery") {
    await send("buyer", courierGivesCode(ctx, order.courier) ? `TrustGap: order ${order.ref} is on its way to you today. Fez Delivery has texted you a delivery code (it\u2019s also on your TrustGap tracking page). Inspect the item first, then give the rider the code. If it isn\u2019t right, keep the code and report it: ${trackUrl(ctx, order)}` : `TrustGap: order ${order.ref} is on its way to you today. When it arrives, inspect it before giving the rider your PIN. If it isn\u2019t right, keep your PIN and report it.`);
  } else if (stage === "attempt_failed") {
    await send("buyer", `TrustGap: the rider couldn\u2019t deliver order ${order.ref} (${reason}). They will try again; please keep your phone on.`);
  }
}
__name(deliveryNotice, "deliveryNotice");
async function verifyDeliveryPin(ctx, order, pin, actor) {
  if (order.status !== "shipping") throw new UserError("This order is not out for delivery.");
  if (order.pin_attempts >= ctx.config.pinMaxAttempts) throw new UserError("Too many wrong PINs. Contact TrustGap support to continue.");
  if (!safeEqual(str(pin), await revealPin(ctx, order))) {
    await run(ctx.env, "UPDATE orders SET pin_attempts = pin_attempts + 1 WHERE id = ?", order.id);
    await logEvent(ctx, order.id, actor, "wrong_pin");
    throw new UserError(`Wrong PIN. ${ctx.config.pinMaxAttempts - order.pin_attempts - 1} attempt(s) left.`);
  }
  if (!await markDelivered(ctx, order, actor, "delivered_with_pin")) throw new UserError("This order was already updated.");
}
__name(verifyDeliveryPin, "verifyDeliveryPin");
var hoursText = /* @__PURE__ */ __name((h) => h % 24 === 0 && h > 24 ? `${h / 24}-day` : `${h}-hour`, "hoursText");
async function markDelivered(ctx, order, actor, eventType) {
  const deal = await getDeal(ctx, order.deal_id);
  const now = ctx.now();
  const ends = addHours(now, deal.inspection_hours);
  const won = await transition(
    ctx,
    order.id,
    ["shipping"],
    { status: "delivered", delivery_status: "delivered", delivered_at: iso(now), inspection_ends_at: iso(ends) },
    (h) => [
      h.sql("UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind IN ('delivery_cost', 'delivery_margin')", order.id),
      h.event(actor, eventType)
    ]
  );
  if (!won) return false;
  const seller = await getSeller(ctx, order.seller_id);
  await ctx.notify.send({
    orderId: order.id,
    event: "delivered_buyer",
    phone: order.buyer_phone,
    sms: `TrustGap: order ${order.ref} was delivered and your ${hoursText(deal.inspection_hours)} inspection window has started. Check everything now. Happy? Confirm on your tracking page. A problem? Report it before ${fmtDate(ends)} (Lagos time): ${trackUrl(ctx, order)}. If you report nothing, the payment is expected to be released to the seller then.`
  });
  await ctx.notify.send({
    orderId: order.id,
    event: "delivered_seller",
    phone: seller.phone,
    sms: `TrustGap: order ${order.ref} was delivered. You have completed your part of the deal. Expected release of your payment: when the buyer confirms, or ${fmtDate(ends)} (Lagos time), unless the buyer reports a problem, in which case it is held for review.`
  });
  return true;
}
__name(markDelivered, "markDelivered");
var STAGE_RANK = { booked: 1, picked_up: 2, out_for_delivery: 3 };
async function syncCourierStatus(ctx, order) {
  if (!order.delivery_ref || order.courier !== ctx.logistics.name) return null;
  const st = await ctx.logistics.getStatus(order.delivery_ref);
  if (!st) return null;
  const changed = Boolean(st.raw && st.raw !== order.courier_status);
  await saveCourierCode(ctx, "orders", order, st.code);
  if (changed) {
    await update(ctx.env, "orders", order.id, { courier_status: st.raw });
    await logEvent(ctx, order.id, "courier", "courier_status", st.reason ? `${st.raw}: ${st.reason}` : st.raw);
  }
  if (st.stage === "delivered") {
    if (order.status === "shipping") await markDelivered(ctx, order, "courier", "delivered_by_courier");
  } else if (STAGE_RANK[st.stage] && (STAGE_RANK[order.delivery_status] || 0) < STAGE_RANK[st.stage]) {
    await run(
      ctx.env,
      "UPDATE orders SET delivery_status = ?, picked_up_at = COALESCE(picked_up_at, ?) WHERE id = ? AND status = 'shipping'",
      st.stage,
      ["picked_up", "out_for_delivery"].includes(st.stage) ? iso(ctx.now()) : null,
      order.id
    );
    await deliveryNotice(ctx, order, st.stage);
  } else if (st.stage === "problem" && /reject|refus/i.test(st.raw || "") && order.status === "shipping") {
    await openDispute(ctx, order, { by: "courier", category: "refused_at_door", description: `Refused at the door (courier: ${st.raw}${st.reason ? `: ${st.reason}` : ""}).` });
    await run(ctx.env, "UPDATE orders SET delivery_status = 'refused' WHERE id = ?", order.id);
    await startDoorReturn(ctx, await getOrder(ctx, order.id), { by: "courier" });
  } else if (changed && st.stage === "problem" && /reject|refus/i.test(st.raw || "") && order.status === "disputed" && await openCase(ctx, order.id)) {
    await addStatement(ctx, order, { party: "courier", body: `Fez recorded: ${st.raw}${st.reason ? `: ${st.reason}` : ""}.`, parcel: "rider" });
  } else if (st.stage === "returned" && order.delivery_status !== "returned") {
    await update(ctx.env, "orders", order.id, { delivery_status: "returned" });
    if (order.status === "shipping") {
      await openDispute(ctx, await getOrder(ctx, order.id), {
        by: "courier",
        category: "returned_by_courier",
        description: `The courier returned the parcel${st.reason ? `: ${st.reason}` : ""}.`
      });
    }
    const ret = await activeReturn(ctx, order.id);
    if (!ret) await startDoorReturn(ctx, await getOrder(ctx, order.id), { received: true });
    else if (ret.kind === "door") await receiveReturn(ctx, ret, "courier");
  }
  return st;
}
__name(syncCourierStatus, "syncCourierStatus");
var PHOTO_REQUIRED = ["wrong_item", "damaged", "not_as_described", "counterfeit"];
var MAX_DISPUTE_PHOTOS = 2;
var PARCEL_LOCATIONS = { rider: "The rider took it back", buyer: "I still have it" };
async function openDispute(ctx, order, { by, category, description, photos: photoInput, parcel }) {
  if (!DISPUTE_CATEGORIES[category]) throw new UserError("Choose what went wrong.");
  const duringDelivery = by === "buyer" && order.status === "shipping" && category !== "not_delivered";
  if (duringDelivery && !PARCEL_LOCATIONS[parcel]) throw new UserError("Tell us where the parcel is now: did the rider take it back, or do you still have it?");
  const text = str(description).slice(0, 2e3);
  if (text.length < 3) throw new UserError("Describe the problem.");
  const photos = await checkedEvidence(ctx, order, await parsePhotos(photoInput, MAX_DISPUTE_PHOTOS));
  if (by === "buyer" && PHOTO_REQUIRED.includes(category) && !photos.length) {
    throw new UserError("Add at least one photo showing the problem with the item.");
  }
  if (!["paid", "shipping", "delivered"].includes(order.status)) throw new UserError("A problem can no longer be reported on this order.");
  if (by === "buyer" && order.status === "delivered" && new Date(order.inspection_ends_at) <= ctx.now()) {
    throw new UserError("The inspection period has ended.");
  }
  const won = await transition(ctx, order.id, [order.status], { status: "disputed" }, (h) => [
    h.insert("disputes", { order_id: order.id, opened_by: by, category, description: text, status: "open", parcel_location: duringDelivery ? parcel : category === "refused_at_door" ? "rider" : null, created_at: iso(ctx.now()) }),
    // Saved in the same step as the dispute, so a report never exists without its photos.
    ...photos.map((p2, i) => evidencePhotoStmt(h, ctx, order.id, i + 1, p2)),
    h.event(by, "dispute_opened", { category, description: text, photos: photos.length })
  ]);
  if (!won) throw new UserError("This order changed while you were reporting. Refresh and try again.", 409);
  const seller = await getSeller(ctx, order.seller_id);
  const dFee = (await getDeal(ctx, order.deal_id)).dispute_fee;
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? ORDER BY id DESC", order.id);
  const common = `Case ${caseRef(order, dispute)} (${DISPUTE_CATEGORIES[category]}) is now under review and the money stays held. We\u2019ll update you by ${fmtDate(caseUpdateBy(dispute))}.${dFee ? ` If TrustGap has to decide, whoever is at fault pays a dispute fee of ${formatNaira(dFee)}.` : ""}`;
  const sms = `TrustGap: a problem was reported on order ${order.ref}. ${common}`;
  await ctx.notify.send({
    orderId: order.id,
    event: "dispute_opened",
    phone: order.buyer_phone,
    sms: by === "buyer" ? `TrustGap: we have received your report on order ${order.ref}. ${common} Keep the item and packaging safe; we may ask for more evidence.` : sms
  });
  await ctx.notify.send({
    orderId: order.id,
    event: "dispute_opened",
    phone: seller.phone,
    sms: `${sms} Add your side and any photos from your order page; we read both sides before deciding.`
  });
  await alertNewDispute(ctx, order.id);
  if (duringDelivery) await startReturnAfterRefusal(ctx, await getOrder(ctx, order.id), parcel);
}
__name(openDispute, "openDispute");
async function startReturnAfterRefusal(ctx, order, parcel) {
  try {
    if (parcel === "rider") {
      await run(ctx.env, "UPDATE orders SET delivery_status = 'refused' WHERE id = ?", order.id);
      await startDoorReturn(ctx, order, { by: "buyer" });
    } else {
      await bookPickupReturn(ctx, order, { parcelWithBuyer: true, by: "buyer" });
    }
  } catch (err) {
    await logEvent(ctx, order.id, "system", "return_booking_failed", err.message);
  }
}
__name(startReturnAfterRefusal, "startReturnAfterRefusal");
async function checkedEvidence(ctx, order, photos) {
  if (!photos.length) return photos;
  const listing = await all(ctx.env, "SELECT position, phash FROM deal_photos WHERE deal_id = ? AND phash IS NOT NULL", order.deal_id);
  const earlier = await all(ctx.env, "SELECT p.phash FROM dispute_photos p JOIN disputes d ON d.id = p.dispute_id WHERE d.order_id = ? AND p.phash IS NOT NULL", order.id);
  return checkEvidence(ctx, order, photos, { listing, earlier });
}
__name(checkedEvidence, "checkedEvidence");
function evidencePhotoStmt(h, ctx, orderId, position, p2) {
  return h.sql(
    `INSERT INTO dispute_photos (dispute_id, position, mime, data, sha256, bytes, source, stamp_code, captured_at, phash, flags, created_at)
     SELECT (SELECT MAX(id) FROM disputes WHERE order_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE 1`,
    orderId,
    position,
    p2.mime,
    p2.data,
    p2.sha256,
    p2.bytes,
    p2.source,
    p2.stamp_code,
    p2.captured_at,
    p2.phash,
    JSON.stringify(p2.flags || []),
    iso(ctx.now())
  );
}
__name(evidencePhotoStmt, "evidencePhotoStmt");
async function evidenceDetails(ctx, disputeId, { statementId = null } = {}) {
  const rows = await all(ctx.env, "SELECT id, source, stamp_code, captured_at, flags FROM dispute_photos WHERE dispute_id = ? AND statement_id IS ? ORDER BY position", disputeId, statementId);
  const until = addHours(ctx.now(), EVIDENCE_LINK_HOURS);
  return Promise.all(rows.map(async (r) => ({
    url: `${ctx.config.apiUrl}/api/evidence/${await signLink(ctx.config.appSecret, `dp${r.id}`, until)}`,
    source: r.source || "upload",
    stamp_code: r.stamp_code,
    captured_at: r.captured_at,
    warnings: describeFlags(JSON.parse(r.flags || "[]"))
  })));
}
__name(evidenceDetails, "evidenceDetails");
async function evidenceUrls(ctx, disputeId, { statementId = null } = {}) {
  const rows = await all(ctx.env, "SELECT id FROM dispute_photos WHERE dispute_id = ? AND statement_id IS ? ORDER BY position", disputeId, statementId);
  const until = addHours(ctx.now(), EVIDENCE_LINK_HOURS);
  return Promise.all(rows.map(async (r) => `${ctx.config.apiUrl}/api/evidence/${await signLink(ctx.config.appSecret, `dp${r.id}`, until)}`));
}
__name(evidenceUrls, "evidenceUrls");
async function resolveDispute(ctx, disputeId, input, { by = "admin" } = {}) {
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE id = ?", disputeId);
  if (!dispute || dispute.status !== "open") throw new UserError("Dispute not found or already resolved.");
  const order = await getOrder(ctx, dispute.order_id);
  const buyerRefund = nairaToKobo(input.buyer_refund ?? "0");
  const sellerPayout = nairaToKobo(input.seller_payout ?? "0");
  const sellerCharge = nairaToKobo(input.seller_charge ?? "0");
  if ([buyerRefund, sellerPayout, sellerCharge].includes(null)) throw new UserError("Amounts must be numbers.");
  if (buyerRefund + sellerPayout > order.amount) {
    throw new UserError(`Refund plus payout cannot exceed the ${formatNaira(order.amount)} collected.`);
  }
  const note = requireLength(input.note, "Decision note", 10, 2e3);
  const fault = str(input.fault || "none");
  if (!FAULTS[fault]) throw new UserError("Choose who is at fault.");
  const decision = { buyerRefund, sellerPayout, sellerCharge, note, by, fault, ...applyDisputeFee((await getDeal(ctx, order.deal_id)).dispute_fee, fault, { buyerRefund, sellerPayout, sellerCharge }) };
  let ret = await activeReturn(ctx, order.id);
  const withBuyer = Boolean(order.delivered_at) || dispute.parcel_location === "buyer";
  if (sellerPayout > 0 && (ret && !ret.problem_at || buyerRefund > 0 && withBuyer && !ret)) {
    throw new UserError(ret ? "The item is back with the seller (or on its way), so the seller can\u2019t also be paid. Refund the buyer, with or without the delivery deductions." : "A refund means the item goes back to the seller, so the seller can\u2019t also be paid. Choose a refund or a payout, not both.");
  }
  if (buyerRefund > 0 && withBuyer && !ret) ret = await bookPickupReturn(ctx, order, { parcelWithBuyer: true });
  if (isOpenReturn(ret) && buyerRefund > 0) {
    const res = await run(
      ctx.env,
      "UPDATE disputes SET status = 'awaiting_return', resolution_note = ?, buyer_refund = ?, seller_payout = ?, seller_charge = ?, decided_by = ?, fault = ?, dispute_fee = ?, dispute_fee_taken = ? WHERE id = ? AND status = 'open'",
      note,
      decision.buyerRefund,
      decision.sellerPayout,
      decision.sellerCharge,
      by,
      fault,
      decision.disputeFee,
      decision.feeTaken,
      dispute.id
    );
    if (res.meta.changes !== 1) throw new UserError("This dispute was already decided.");
    await logEvent(ctx, order.id, by, "dispute_decided_after_return", { buyerRefund: decision.buyerRefund, sellerPayout: decision.sellerPayout, sellerCharge: decision.sellerCharge, fault, disputeFee: decision.disputeFee, note });
    const seller = await getSeller(ctx, order.seller_id);
    const sms = `TrustGap decision on ${order.ref}. ${decisionSummary(decision)} The refund is sent once the seller has the item back.`;
    await ctx.notify.send({ orderId: order.id, event: "dispute_decided", phone: order.buyer_phone, email: order.buyer_email, sms });
    await ctx.notify.send({ orderId: order.id, event: "dispute_decided", phone: seller.phone, email: seller.email, sms });
    await alertDecision(ctx, order, dispute, { by, summary: decisionSummary(decision) });
    return { waiting_for_return: true };
  }
  await settleDispute(ctx, order, dispute, decision);
  await alertDecision(ctx, order, dispute, { by, summary: decisionSummary(decision) });
  return { waiting_for_return: false };
}
__name(resolveDispute, "resolveDispute");
async function settleAfterReturn(ctx, order) {
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? AND status = 'awaiting_return' ORDER BY id DESC", order.id);
  if (!dispute) return false;
  await settleDispute(ctx, order, dispute, {
    buyerRefund: dispute.buyer_refund,
    sellerPayout: dispute.seller_payout,
    sellerCharge: dispute.seller_charge,
    note: dispute.resolution_note,
    by: dispute.decided_by || "admin",
    fault: dispute.fault || "none",
    disputeFee: dispute.dispute_fee || 0,
    feeTaken: dispute.dispute_fee_taken || 0
  });
  return true;
}
__name(settleAfterReturn, "settleAfterReturn");
var FAULTS = { buyer: "The buyer", seller: "The seller", courier: "The courier", none: "No one (or both)" };
function applyDisputeFee(fee, fault, { buyerRefund, sellerPayout, sellerCharge }) {
  if (!fee || !["buyer", "seller"].includes(fault)) return { disputeFee: 0, feeTaken: 0 };
  if (fault === "buyer") {
    const taken2 = Math.min(fee, buyerRefund);
    return { buyerRefund: buyerRefund - taken2, disputeFee: taken2, feeTaken: taken2 };
  }
  const taken = Math.min(fee, sellerPayout);
  return { sellerPayout: sellerPayout - taken, sellerCharge: sellerCharge + fee - taken, disputeFee: fee, feeTaken: taken };
}
__name(applyDisputeFee, "applyDisputeFee");
var decisionSummary = /* @__PURE__ */ __name(({ buyerRefund, sellerPayout, sellerCharge, note, fault, disputeFee: dFee }) => `Refund to buyer: ${formatNaira(buyerRefund)}. Paid to seller: ${formatNaira(sellerPayout)}.${sellerCharge > 0 ? ` Charged to seller: ${formatNaira(sellerCharge)}.` : ""}${dFee ? ` At fault: the ${fault}, who pays the ${formatNaira(dFee)} dispute fee (included above).` : ""} Reason: ${note}`, "decisionSummary");
async function settleDispute(ctx, order, dispute, { buyerRefund, sellerPayout, sellerCharge, note, by = "admin", fault = "none", disputeFee: dFee = 0, feeTaken = 0 }) {
  const now = iso(ctx.now());
  const retained = order.amount - buyerRefund - sellerPayout - feeTaken;
  const settles = iso(settlesAt(ctx, order.paid_at));
  const won = await transition(
    ctx,
    order.id,
    ["disputed"],
    { status: sellerPayout > 0 ? "completed" : "refunded", closed_at: now },
    (h) => [
      h.sql(
        "UPDATE disputes SET status = 'resolved', resolution_note = ?, buyer_refund = ?, seller_payout = ?, seller_charge = ?, resolved_at = ?, decided_by = ?, fault = ?, dispute_fee = ?, dispute_fee_taken = ? WHERE id = ? AND status IN ('open', 'awaiting_return')",
        note,
        buyerRefund,
        sellerPayout,
        sellerCharge,
        now,
        by,
        fault,
        dFee,
        feeTaken,
        dispute.id
      ),
      h.sql("UPDATE sellers SET amount_owed = amount_owed + ? WHERE id = ?", sellerCharge, order.seller_id),
      h.sql("UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind IN ('delivery_cost', 'delivery_margin')", order.id),
      ...buyerRefund > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "buyer_refund", buyerRefund, "buyer", "pending", settles))] : [],
      ...sellerPayout > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "seller_payout", sellerPayout, "seller", "pending", settles))] : [],
      ...retained > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "platform_retained", retained, "trustgap", "success"))] : [],
      // The dispute fee: kept from the held money now, or added to the seller's debt (status 'owed').
      ...feeTaken > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "dispute_fee", feeTaken, fault, "success"))] : [],
      ...dFee > feeTaken ? [h.insert("ledger", ledgerRow(ctx, order.id, "dispute_fee", dFee - feeTaken, fault, "owed"))] : [],
      h.event(by, "dispute_resolved", { buyerRefund, sellerPayout, sellerCharge, fault, disputeFee: dFee, note })
    ]
  );
  if (!won) throw new UserError("This order was already decided.");
  await sendPendingTransfers(ctx, order.id);
  const seller = await getSeller(ctx, order.seller_id);
  const summary = decisionSummary({ buyerRefund, sellerPayout, sellerCharge, note, fault, disputeFee: dFee });
  await ctx.notify.send({ orderId: order.id, event: "dispute_resolved", phone: order.buyer_phone, email: order.buyer_email, sms: `TrustGap decision on ${order.ref}. ${summary}` });
  await ctx.notify.send({ orderId: order.id, event: "dispute_resolved", phone: seller.phone, email: seller.email, sms: `TrustGap decision on ${order.ref}. ${summary}` });
}
__name(settleDispute, "settleDispute");
async function releaseToSeller(ctx, order, reason) {
  if (order.status !== "delivered") throw new UserError("Payment can only be released after delivery.");
  const seller = await getSeller(ctx, order.seller_id);
  const deal = await getDeal(ctx, order.deal_id);
  const waived = [
    ...deal.fee_waived > 0 ? [[deal.fee_waived, deal.promo_code === FREE_DEAL_CODE ? "referral" : "promo"]] : [],
    ...order.promo_discount > 0 ? [[order.promo_discount, "promo"]] : []
  ];
  const recovered = Math.min(seller.amount_owed, order.seller_payout);
  const payout = order.seller_payout - recovered;
  const settles = settlesAt(ctx, order.paid_at);
  const won = await transition(ctx, order.id, ["delivered"], { status: "completed", closed_at: iso(ctx.now()) }, (h) => [
    ...recovered > 0 ? [
      h.sql("UPDATE sellers SET amount_owed = amount_owed - ? WHERE id = ?", recovered, seller.id),
      h.insert("ledger", ledgerRow(ctx, order.id, "debt_recovered", recovered, "seller", "success"))
    ] : [],
    h.insert("ledger", ledgerRow(ctx, order.id, "platform_fee", order.platform_fee, "trustgap", "success")),
    h.insert("ledger", ledgerRow(ctx, order.id, "processing_fee", order.processing_fee, ctx.payments.name === "mock" ? "flutterwave" : ctx.payments.name, "success")),
    ...payout > 0 ? [h.insert("ledger", ledgerRow(ctx, order.id, "seller_payout", payout, "seller", "pending", iso(settles)))] : [],
    ...waived.map(([amount, why]) => h.insert("ledger", ledgerRow(ctx, order.id, "fee_waived", amount, why, "info"))),
    h.event(reason === "buyer_confirmed" ? "buyer" : "system", reason)
  ]);
  if (!won) return false;
  try {
    await rewardReferral(ctx, order);
  } catch (err) {
    console.error("referral reward failed", order.ref, err.message);
  }
  await sendPendingTransfers(ctx, order.id);
  await ctx.notify.send({
    orderId: order.id,
    event: "payout_released",
    phone: seller.phone,
    email: seller.email,
    sms: `TrustGap: ${formatNaira(payout)} for order ${order.ref} has been released to your ${seller.payout_bank_name} account${settles > ctx.now() ? ` and will be sent on ${fmtDate(settles)}, once the buyer's payment has settled` : ""}.${recovered ? ` (${formatNaira(recovered)} was deducted for what you owed.)` : ""} Same buyer again? Send a new link: we handle the delivery every time.`
  });
  await ctx.notify.send({
    orderId: order.id,
    event: "order_complete",
    phone: order.buyer_phone,
    // The repeat-deal nudge: once buyer and seller trust each other, the delivery is still a reason to come back.
    sms: `TrustGap: order ${order.ref} is complete and the seller has been paid. Thank you! Buying from this seller again? Ask for a TrustGap link: payment protected and delivery sorted, door to door. ${ctx.config.siteUrl}`
  });
  return true;
}
__name(releaseToSeller, "releaseToSeller");
var TRANSFER_KINDS = "('seller_payout', 'buyer_refund')";
async function sendPendingTransfers(ctx, orderId) {
  const rows = await all(
    ctx.env,
    `SELECT id FROM ledger WHERE order_id = ? AND status = 'pending' AND kind IN ${TRANSFER_KINDS} AND (not_before IS NULL OR not_before <= ?)`,
    orderId,
    iso(ctx.now())
  );
  for (const r of rows) await sendTransfer(ctx, r.id);
}
__name(sendPendingTransfers, "sendPendingTransfers");
async function sendTransfer(ctx, ledgerId, { manual = false } = {}) {
  const from = manual ? "('pending', 'unknown', 'failed', 'needs_attention')" : "('pending', 'unknown', 'failed')";
  const claim = await run(
    ctx.env,
    `UPDATE ledger SET
       attempt = CASE WHEN status IN ('failed', 'needs_attention') THEN attempt + 1 ELSE attempt END,
       transfer_ref = 'TGT-' || id || '-' || CASE WHEN status IN ('failed', 'needs_attention') THEN attempt + 1 ELSE attempt END,
       status = 'sending'
     WHERE id = ? AND status IN ${from} AND kind IN ${TRANSFER_KINDS} AND (not_before IS NULL OR not_before <= ?)`,
    ledgerId,
    iso(ctx.now())
  );
  const row = await first(ctx.env, "SELECT * FROM ledger WHERE id = ?", ledgerId);
  if (claim.meta.changes !== 1) return row;
  const order = await getOrder(ctx, row.order_id);
  let dest;
  if (row.kind === "seller_payout") {
    const s = await getSeller(ctx, order.seller_id);
    if (s.suspended_at) {
      await update(ctx.env, "ledger", row.id, { status: "held" });
      return { ...row, status: "held" };
    }
    dest = { bankCode: s.payout_bank_code, accountNumber: s.payout_account_number, accountName: s.payout_account_name };
  } else {
    dest = {
      bankCode: order.refund_bank_code,
      accountNumber: await decrypt(order.refund_account_enc, ctx.config.appSecret),
      accountName: order.refund_account_name
    };
  }
  try {
    const res = await ctx.payments.transfer({ ...dest, kind: row.kind, order, amount: row.amount, narration: `TrustGap ${order.ref}`, reference: row.transfer_ref, ledgerId: row.id });
    await update(ctx.env, "ledger", row.id, {
      status: res.status === "success" ? "success" : "submitted",
      provider_ref: res.providerRef || null,
      last_error: null
    });
  } catch (err) {
    await recordTransferFailure(ctx, row, err);
  }
  return first(ctx.env, "SELECT * FROM ledger WHERE id = ?", ledgerId);
}
__name(sendTransfer, "sendTransfer");
async function recordTransferFailure(ctx, row, err) {
  const message = String(err.message).slice(0, 300);
  if (err.duplicate) {
    await update(ctx.env, "ledger", row.id, { status: "submitted", last_error: null });
    return;
  }
  const status = !err.definite ? "unknown" : row.attempt >= ctx.config.maxTransferAttempts ? "needs_attention" : "failed";
  await update(ctx.env, "ledger", row.id, { status, last_error: message });
  await logEvent(ctx, row.order_id, "system", status === "needs_attention" ? "transfer_needs_attention" : "transfer_failed", {
    ledger_id: row.id,
    reference: row.transfer_ref,
    error: message
  });
  if (status === "needs_attention") {
    try {
      await alertTransferStuck(ctx, row, message);
    } catch (e) {
      console.error("transfer alert failed", row.id, e.message);
    }
  }
}
__name(recordTransferFailure, "recordTransferFailure");
async function alertTransferStuck(ctx, row, reason) {
  const order = await getOrder(ctx, row.order_id);
  const what = row.kind === "seller_payout" ? "seller payout" : "buyer refund";
  if (ctx.config.adminAlertPhone) {
    await ctx.notify.send({
      orderId: order.id,
      event: "staff_alert_transfer",
      phone: normalisePhone(ctx.config.adminAlertPhone),
      sms: `TrustGap alert: the ${what} of ${formatNaira(row.amount)} on order ${order.ref} failed ${row.attempt} times (${String(reason).slice(0, 120)}). Check it and retry from Admin \u2192 Ledger.`
    });
  }
  if (row.kind === "seller_payout") {
    const seller = await getSeller(ctx, order.seller_id);
    await ctx.notify.send({
      orderId: order.id,
      event: "payout_failed",
      phone: seller.phone,
      email: seller.email,
      sms: `TrustGap: we couldn't send ${formatNaira(row.amount)} for order ${order.ref} to your bank account. Please check your payout account in Settings. Your money is safe and we'll send it again once it's fixed.`
    });
  }
}
__name(alertTransferStuck, "alertTransferStuck");
async function settleTransfer(ctx, { reference, providerRef }) {
  const row = reference ? await first(ctx.env, "SELECT * FROM ledger WHERE transfer_ref = ?", reference) : await first(ctx.env, "SELECT * FROM ledger WHERE provider_ref = ?", providerRef);
  if (!row || !["submitted", "unknown"].includes(row.status)) return row;
  const result = await ctx.payments.verifyTransfer({ providerRef: providerRef || row.provider_ref, reference: row.transfer_ref });
  if (result.status === "success") {
    await update(ctx.env, "ledger", row.id, { status: "success", provider_ref: result.providerRef || row.provider_ref, last_error: null });
  } else if (result.status === "failed") {
    const err = Object.assign(new Error(result.reason || "Transfer failed at the bank"), { definite: true });
    await recordTransferFailure(ctx, row, err);
  }
  return first(ctx.env, "SELECT * FROM ledger WHERE id = ?", row.id);
}
__name(settleTransfer, "settleTransfer");

// src/core/leads.js
init_http();
var FORMS = ["survey", "early_access"];
var MAX_FIELDS = 90;
var MAX_VALUE = 2e3;
var MAX_TOTAL = 24e3;
async function forwardLead(ctx, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("Nothing to save.");
  if (!FORMS.includes(body.form)) throw new UserError("Unknown form.");
  if (String(body.website || "").trim()) return { ok: true };
  const entries = Object.entries(body).filter(([k]) => k !== "website");
  if (entries.length > MAX_FIELDS) throw new UserError("Too many answers in one response.");
  const fields = {};
  let total = 0;
  for (const [k, v] of entries) {
    if (!/^[a-z0-9_]{1,40}$/i.test(k)) throw new UserError("An answer has an invalid name.");
    const text = (Array.isArray(v) ? v.join(" | ") : String(v ?? "")).slice(0, MAX_VALUE);
    total += text.length;
    fields[k] = text;
  }
  if (total > MAX_TOTAL) throw new UserError("This response is too long.");
  const id = String(fields.submission_id || "").slice(0, 80);
  if (id && !await hit(ctx, `lead:${id}`, 1, 86400)) return { ok: true, duplicate: true };
  for (const contact of [fields.phone, fields.email].filter(Boolean)) {
    if (!await hit(ctx, `lead-contact:${contact.toLowerCase()}`, 3, 86400)) return { ok: true };
  }
  const url = String(ctx.env.LEADS_WEBHOOK_URL || "").trim();
  if (!url) throw new UserError("Sorry, this form isn\u2019t connected yet, so your answers couldn\u2019t be saved. Please try again later.", 503);
  fields.received_at = ctx.now().toISOString();
  let res;
  try {
    res = await fetch(url, { method: "POST", body: new URLSearchParams(fields) });
  } catch {
    res = null;
  }
  if (!res?.ok) throw new UserError("We couldn\u2019t save your answers just now. Please try again in a minute.", 502);
  return { ok: true };
}
__name(forwardLead, "forwardLead");

// src/core/newsletter.js
init_db();
init_common();
var ROLES = ["buyer", "seller", "both"];
async function subscribe(ctx, input) {
  if (input.consent !== true) throw new UserError("Tick the box to agree to receive TrustGap news and tips.");
  const name = requireLength(input.name, "Your name", 2, 80);
  const phone = normalisePhone(input.phone);
  const email = validEmail(input.email);
  const role = ROLES.includes(input.role) ? input.role : "buyer";
  const now = iso(ctx.now());
  const existing = await first(ctx.env, "SELECT * FROM newsletter_subscribers WHERE email = ?", email);
  let id;
  if (existing) {
    await run(
      ctx.env,
      "UPDATE newsletter_subscribers SET name = ?, phone = ?, role = ?, consent_at = ?, unsubscribed_at = NULL WHERE id = ?",
      name,
      phone,
      role,
      now,
      existing.id
    );
    id = existing.id;
  } else {
    id = await insert(ctx.env, "newsletter_subscribers", {
      name,
      phone,
      email,
      role,
      source: str(input.source).slice(0, 20) || null,
      lang: input.lang === "en" ? "en" : "pcm",
      consent_at: now,
      created_at: now
    });
  }
  if (!existing?.welcomed_at) {
    const mail = newsletterWelcomeEmail(ctx, { firstName: firstName(name), role, optOutUrl: await optOutUrl(ctx, `l${id}`) });
    await ctx.notify.send({ event: "newsletter_welcome", email, sms: mail.text, emailSubject: mail.subject, emailHtml: mail.html });
    await run(ctx.env, "UPDATE newsletter_subscribers SET welcomed_at = ? WHERE id = ?", now, id);
  }
  return { subscribed: true };
}
__name(subscribe, "subscribe");

// src/core/escrowpay.js
init_db();
init_common();
var FUNDING = /* @__PURE__ */ new Set(["transaction.funded", "transaction.partially_funded", "transaction.overpaid", "payment_account.funded", "charge.succeeded"]);
var MONEY_OUT = /^(release|refund|payout)\.(completed|failed|succeeded|reversed|requires_action)$/;
var NEEDS_A_PERSON = /* @__PURE__ */ new Set(["administrative_hold.applied", "reconciliation.issue_detected"]);
async function escrowPayWebhook(ctx, request, raw) {
  if (ctx.payments.name !== "escrowpay") return new Response("not in use", { status: 404 });
  if (!await verifyEscrowPaySignature(ctx.env, request.headers.get("EscrowPay-Signature"), raw, ctx.now().getTime())) {
    return new Response("unauthorized", { status: 401 });
  }
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("bad body", { status: 400 });
  }
  const id = String(request.headers.get("EscrowPay-Event-Id") || event.id || "").slice(0, 120);
  const type = String(event.type || "");
  if (!id || !type) return new Response("bad body", { status: 400 });
  await run(ctx.env, `INSERT INTO escrowpay_events (id, type, object_id, delivery_id, received_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING`, id, type, event.object_id || null, request.headers.get("EscrowPay-Delivery-Id") || null, iso(ctx.now()));
  const seen = await first(ctx.env, "SELECT processed_at FROM escrowpay_events WHERE id = ?", id);
  if (seen?.processed_at) return new Response("ok (already handled)");
  try {
    await handle(ctx, type, event);
    await run(ctx.env, "UPDATE escrowpay_events SET processed_at = ?, error = NULL WHERE id = ?", iso(ctx.now()), id);
    return new Response("ok");
  } catch (err) {
    console.error("EscrowPay webhook failed", type, id, err);
    await run(ctx.env, "UPDATE escrowpay_events SET error = ? WHERE id = ?", String(err.message).slice(0, 300), id);
    return new Response("retry", { status: 500 });
  }
}
__name(escrowPayWebhook, "escrowPayWebhook");
async function handle(ctx, type, event) {
  const data = event.data || {};
  const object = pick(data, "object") || data;
  if (FUNDING.has(type)) {
    const txnId = pick(object, "transaction_id", "transaction.id") || (String(event.object_id || "").startsWith("TXN") ? event.object_id : null) || pick(object, "id");
    const order = txnId && await first(ctx.env, "SELECT * FROM orders WHERE escrow_txn_id = ?", String(txnId));
    if (!order) {
      const debt = txnId && await first(ctx.env, "SELECT tx_ref FROM debt_payments WHERE escrow_txn_id = ?", String(txnId));
      if (debt) await confirmDebtPayment(ctx, debt.tx_ref);
      return;
    }
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' ORDER BY id", order.id)) {
      await confirmPayment(ctx, a.tx_ref, "webhook");
    }
    return;
  }
  const out = type.match(MONEY_OUT);
  if (out) {
    const objectId = String(event.object_id || pick(object, "id") || "");
    const key = String(pick(object, "idempotency_key", "reference", "external_reference") || "");
    if (objectId) await settleTransfer(ctx, { providerRef: `${out[1]}:${objectId}` });
    if (key.startsWith("TGT-")) await settleTransfer(ctx, { reference: key });
    if (out[2] !== "reversed") return;
  }
  if (NEEDS_A_PERSON.has(type) || /\.reversed$/.test(type)) {
    const txnId = pick(object, "transaction_id", "transaction.id") || event.object_id;
    const order = txnId && await first(ctx.env, "SELECT * FROM orders WHERE escrow_txn_id = ?", String(txnId));
    if (order) await logEvent(ctx, order.id, "escrowpay", type.replace(".", "_"), { reason: pick(object, "reason", "description") || null });
    const phone = ctx.config.adminAlertPhone ? normalisePhone(ctx.config.adminAlertPhone) : null;
    if (phone) {
      await ctx.notify.send({
        orderId: order?.id || null,
        event: "staff_alert_escrowpay",
        phone,
        sms: `TrustGap alert: EscrowPay reported "${type}"${order ? ` on order ${order.ref}` : ""}. Check it in the EscrowPay dashboard${order ? ` and ${ctx.config.siteUrl}/admin/order.html?id=${order.id}` : ""}.`
      });
    }
  }
}
__name(handle, "handle");

// src/routes/public.js
var escapeHtml = /* @__PURE__ */ __name((s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]), "escapeHtml");
async function loadDeal(ctx, token) {
  const deal = await first(ctx.env, "SELECT * FROM deals WHERE token = ?", token);
  if (!deal) throw notFound("Link not found. Check the link with the seller.");
  return refreshDeal(ctx, deal);
}
__name(loadDeal, "loadDeal");
async function loadOrderByBuyerToken(ctx, token) {
  const order = await first(ctx.env, "SELECT * FROM orders WHERE buyer_token = ?", token);
  if (!order) throw notFound("Order not found.");
  return order;
}
__name(loadOrderByBuyerToken, "loadOrderByBuyerToken");
function publicRoutes(r) {
  r.get("/api/health", async ({ ctx, request }) => {
    const h = await healthReport(ctx);
    if (ctx.env.TEST_MODE !== "false" || await adminRequest(ctx, request)) return h;
    return { ok: h.ok, ...h.ok ? {} : { message: "Something needs attention. Log in to the admin pages and open Orders to see what." } };
  });
  r.get("/api/referral/:code", async ({ ctx, params }) => {
    const s = ctx.config.referrals.on ? await findReferrer(ctx, params.code) : null;
    return s ? { valid: true, business_name: s.business_name, welcome_deals: ctx.config.referrals.welcomeDeals } : { valid: false };
  });
  r.post("/api/check/met", ({ ctx, body }) => recordMet(ctx, body.villain));
  r.post("/api/newsletter", async ({ ctx, request, body }) => {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!await hit(ctx, `newsletter:${ip}`, 5, 3600)) throw new UserError("Too many tries. Please wait a little and try again.", 429);
    return subscribe(ctx, body);
  });
  r.get("/api/check/top", ({ ctx }) => topMet(ctx));
  r.get("/api/config", async ({ ctx }) => ({
    test_mode: ctx.config.testMode,
    // Which test bank accounts to suggest, only while testing (no provider names otherwise).
    test_accounts: ctx.config.testMode && ctx.payments.name === "mock" ? "simulator" : ctx.payments.name === "flutterwave" && ctx.payments.isTest ? "flutterwave" : ctx.payments.name === "escrowpay" && ctx.payments.isTest ? "escrowpay" : null,
    fee: ctx.config.fee,
    processing: ctx.config.processing,
    max_deal: ctx.config.maxDealKobo,
    min_price_delivery_multiple: ctx.config.minPriceDeliveryMultiple,
    inspection_hours: ctx.config.inspectionHours,
    inspection_options: INSPECTION_OPTIONS,
    states: STATES,
    conditions: CONDITIONS,
    expiry_options: EXPIRY_OPTIONS,
    dispute_categories: BUYER_DISPUTE_CATEGORIES,
    dispute_photo_required: PHOTO_REQUIRED,
    max_dispute_photos: MAX_DISPUTE_PHOTOS,
    consents: CONSENTS,
    require_seller_id: ctx.config.requireSellerId,
    pay_by_transfer: ctx.config.payByTransfer,
    card_payments: ctx.config.cardPayments,
    // Checkout step 2 asks for a NIN or BVN with date of birth, once per phone number.
    buyer_verification: ctx.config.buyerVerification,
    seller_types: ["individual", "business"],
    company_types: COMPANY_TYPES,
    transfer_minutes: ctx.config.transferMinutes
  }));
  r.get("/api/banks", async ({ ctx }) => ({ banks: await ctx.payments.listBanks() }));
  r.post("/api/leads", ({ ctx, body }) => forwardLead(ctx, body));
  r.get("/api/deals/:token", async ({ ctx, params }) => {
    const deal = await loadDeal(ctx, params.token);
    return { deal: await publicDealView(ctx, deal), rules: RULES2(deal) };
  });
  r.get("/api/evidence/:token", async ({ ctx, params }) => {
    const id = (await verifyLink(ctx.config.appSecret, params.token, ctx.now()))?.match(/^dp(\d+)$/)?.[1];
    const photo = id && await first(ctx.env, "SELECT mime, data FROM dispute_photos WHERE id = ?", Number(id));
    if (!photo) throw notFound("This photo link has expired. Reload the page to see it again.");
    return new Response(new Uint8Array(photo.data), {
      headers: { "Content-Type": photo.mime, "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "default-src 'none'" }
    });
  });
  r.get("/api/deals/:token/photos/:n", async ({ ctx, params }) => {
    const deal = await first(ctx.env, "SELECT id FROM deals WHERE token = ?", params.token);
    const photo = deal && await first(ctx.env, "SELECT mime, data FROM deal_photos WHERE deal_id = ? AND position = ?", deal.id, Number(params.n));
    if (!photo) throw notFound("Photo not found.");
    return new Response(new Uint8Array(photo.data), {
      headers: { "Content-Type": photo.mime, "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'" }
    });
  });
  r.post("/api/deals/:token/accept", async ({ ctx, params, body }) => startCheckout(ctx, await loadDeal(ctx, params.token), body.promo_code, { acknowledged: body.penalty_acknowledged === true, termsAccepted: body.terms_accepted === true }));
  r.post("/api/deals/:token/pay", async ({ ctx, params, body }) => {
    const deal = await loadDeal(ctx, params.token);
    if (deal.status !== "open") throw new UserError("This link is no longer available.", 410);
    const { order, payment_url } = await placeOrder(ctx, { deal, input: body });
    return { payment_url, track_token: order.buyer_token };
  });
  r.get("/api/payments/callback", async ({ ctx, url }) => {
    const txRef = url.searchParams.get("tx_ref") || "";
    if (isDebtRef(txRef)) {
      const debt = await confirmDebtPayment(ctx, txRef);
      return redirect(`${ctx.config.siteUrl}/seller/dashboard.html?debt=${debt?.status === "paid" ? "paid" : "not-paid"}`);
    }
    const order = await confirmPayment(ctx, txRef, "buyer");
    if (!order) return redirect(`${ctx.config.siteUrl}/?error=payment-not-found`);
    return redirect(`${ctx.config.siteUrl}/track.html?t=${order.buyer_token}`);
  });
  r.post("/webhooks/flutterwave", async ({ ctx, request, body }) => {
    const hint = await ctx.payments.parseWebhook(request, body);
    if (!hint) return new Response("unauthorized", { status: 401 });
    if (hint.kind === "transfer") await settleTransfer(ctx, hint);
    else if (isDebtRef(hint.txRef)) await confirmDebtPayment(ctx, hint.txRef);
    else await confirmPayment(ctx, hint.txRef, "webhook");
    return new Response("ok");
  });
  r.post("/webhooks/escrowpay", ({ ctx, request, raw }) => escrowPayWebhook(ctx, request, raw || ""));
  r.post("/webhooks/fez", async ({ ctx, request, body }) => {
    const hint = await ctx.logistics.parseWebhook(request, body);
    if (!hint) return new Response("ignored", { status: 200 });
    if (!hint.signatureValid) console.warn("Fez webhook signature did not verify; re-checking status with Fez anyway", hint.deliveryRef);
    const order = await first(ctx.env, "SELECT * FROM orders WHERE delivery_ref = ?", hint.deliveryRef);
    if (order) await syncCourierStatus(ctx, order);
    const ret = order ? null : await first(ctx.env, "SELECT * FROM returns WHERE kind = 'pickup' AND delivery_ref = ?", hint.deliveryRef);
    if (ret) await syncReturnStatus(ctx, ret);
    return new Response("ok");
  });
  r.get("/mock/pay/:txRef", async ({ ctx, params }) => {
    if (ctx.payments.name !== "mock" || !ctx.config.testMode) throw notFound();
    const tx = await first(ctx.env, "SELECT * FROM mock_transactions WHERE tx_ref = ?", params.txRef);
    if (!tx) throw notFound("Unknown test payment.");
    return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test checkout</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #dfe5e2;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:10px 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
button.alt{background:#fff;color:#0B1B3D;box-shadow:inset 0 0 0 1.5px #0B1B3D}.tag{display:inline-block;background:#fff4dd;color:#9a5b00;border-radius:99px;padding:2px 10px;font-size:13px;font-weight:600}</style></head>
<body><div class="card"><span class="tag">Simulated payment page</span><h1>Pay ${escapeHtml(formatNaira(tx.amount))}</h1>
<p>In live mode this is Flutterwave's checkout (card, bank transfer, USSD).</p>
<form method="post"><button name="result" value="successful">Simulate successful payment</button>
<button class="alt" name="result" value="failed">Simulate failed payment</button></form></div></body></html>`);
  });
  r.post("/mock/pay/:txRef", async ({ ctx, params, body }) => {
    if (ctx.payments.name !== "mock" || !ctx.config.testMode) throw notFound();
    await ctx.payments.setMockStatus(params.txRef, body.result === "successful" ? "successful" : "failed");
    return redirect(`${ctx.config.apiUrl}/api/payments/callback?tx_ref=${encodeURIComponent(params.txRef)}`);
  });
  r.get("/mock/transfer/:txRef", async ({ ctx, params }) => {
    if (ctx.payments.name !== "mock" || !ctx.config.testMode) throw notFound();
    const a = await first(ctx.env, "SELECT * FROM transfer_accounts WHERE tx_ref = ?", params.txRef);
    if (!a) throw notFound("Unknown test account.");
    const naira2 = a.amount / 100;
    return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test bank</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #dfe5e2;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:10px 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
button.alt{background:#fff;color:#0B1B3D;box-shadow:inset 0 0 0 1.5px #0B1B3D}.tag{display:inline-block;background:#fff4dd;color:#9a5b00;border-radius:99px;padding:2px 10px;font-size:13px;font-weight:600}</style></head>
<body><div class="card"><span class="tag">Simulated bank app</span><h1>Send to ${escapeHtml(a.account_number)}</h1>
<p>${escapeHtml(a.bank_name)} \xB7 ${escapeHtml(a.account_name)}</p>
<form method="post"><button name="amount" value="${naira2}">Send the right amount (${escapeHtml(formatNaira(a.amount))})</button>
<button class="alt" name="amount" value="${Math.max(100, naira2 - 1e3)}">Send \u20A61,000 too little</button>
<button class="alt" name="amount" value="${naira2 + 500}">Send \u20A6500 too much</button></form></div></body></html>`);
  });
  r.post("/mock/transfer/:txRef", async ({ ctx, params, body }) => {
    if (ctx.payments.name !== "mock" || !ctx.config.testMode) throw notFound();
    const a = await first(ctx.env, "SELECT * FROM transfer_accounts WHERE tx_ref = ?", params.txRef);
    if (!a) throw notFound("Unknown test account.");
    await ctx.payments.setMockTransfer(params.txRef, Math.round(Number(body.amount) * 100) || a.amount);
    const order = await confirmPayment(ctx, params.txRef, "webhook");
    return redirect(`${ctx.config.siteUrl}/track.html?t=${order.buyer_token}`);
  });
  const optOutPage = /* @__PURE__ */ __name((site, title, text, button2 = "") => html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)} \xB7 TrustGap</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #DCE3EF;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:16px 0 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
a{color:#2350B0}</style></head><body><div class="card"><h1>${escapeHtml(title)}</h1><p>${text}</p>${button2}
<p><a href="${escapeHtml(site)}">TrustGap</a></p></div></body></html>`), "optOutPage");
  r.get("/u/:token", async ({ ctx, params }) => {
    if (!await readOptOut(ctx, params.token)) return optOutPage(ctx.config.siteUrl, "Link not recognised", "This link isn\u2019t valid. Copy the whole link from the message.");
    return optOutPage(
      ctx.config.siteUrl,
      "Stop TrustGap news and offers?",
      "You\u2019ll still get messages about your own deals, payments and deliveries.",
      '<form method="post"><button>Yes, stop news and offers</button></form>'
    );
  });
  r.post("/u/:token", async ({ ctx, params }) => {
    const who = await readOptOut(ctx, params.token);
    if (!who) return optOutPage(ctx.config.siteUrl, "Link not recognised", "This link isn\u2019t valid. Copy the whole link from the message.");
    const kind = await optOut(ctx, who);
    return optOutPage(ctx.config.siteUrl, "Done", kind === "subscriber" ? "You\u2019ve left the TrustGap newsletter. You won\u2019t get our news or tips any more." : `You won\u2019t get TrustGap news or offers any more.${kind === "seller" ? " You can turn them back on in your seller Settings." : ""} Messages about your own deals still come.`);
  });
  r.get("/api/track/:token", async ({ ctx, params }) => {
    const o = await loadOrderByBuyerToken(ctx, params.token);
    const deal = await getDeal(ctx, o.deal_id);
    const seller = await getSeller(ctx, o.seller_id);
    const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? ORDER BY id DESC", o.id);
    const events = await all(ctx.env, "SELECT type, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id", o.id);
    const dealNow = await refreshDeal(ctx, deal);
    const canReport = ["paid", "shipping"].includes(o.status) || o.status === "delivered" && new Date(o.inspection_ends_at) > ctx.now();
    return {
      order: {
        ref: o.ref,
        status: o.status,
        amount: o.amount,
        item_title: deal.item_title,
        quantity: deal.quantity,
        item_condition: deal.item_condition,
        inspection_hours: deal.inspection_hours,
        eta: deliveryEstimate(ctx.config, ctx.now(), deal, o),
        photos: await dealPhotos(ctx, deal),
        seller_name: seller.business_name,
        // So a happy buyer who also sells can join with this seller's invite (their first deals free).
        seller_invite: ctx.config.referrals.on && o.status === "completed" ? await refCode(ctx, seller) : null,
        paid_at: o.paid_at,
        seller_phone: seller.phone,
        delivery_state: o.delivery_state,
        delivery_address: o.delivery_address,
        courier_status: o.courier_status,
        delivery_status: o.delivery_status,
        delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        // Your own riders: TrustGap's PIN. Fez: Fez texts its own code at dispatch; shown here once read.
        code_by_courier: courierGivesCode(ctx, o.courier),
        pin: ["paid", "shipping"].includes(o.status) && !courierGivesCode(ctx, o.courier) ? await revealPin(ctx, o) : null,
        courier_code: o.status === "shipping" && courierGivesCode(ctx, o.courier) ? await revealCourierCode(ctx, o) : null,
        ship_by: o.ship_by,
        delivered_at: o.delivered_at,
        dispatched: Boolean(o.dispatched_at),
        inspection_ends_at: o.inspection_ends_at,
        release: releaseView(o, { dispute, activeReturn: await activeReturn(ctx, o.id) }),
        refund_account: `${o.refund_bank_name} \u2022\u2022\u2022\u2022${o.refund_account_last4}`,
        price: {
          item: deal.item_price,
          delivery: buyerPart(deal.delivery_payer, o.delivery_fee),
          platform_fee: buyerPart(deal.fee_payer, o.platform_fee + o.promo_discount) - o.promo_discount,
          promo_discount: o.promo_discount,
          processing_fee: buyerPart(deal.fee_payer, o.processing_fee),
          total: o.amount
        },
        terms_hash: o.terms_hash,
        terms_accepted_at: o.terms_accepted_at,
        rules: JSON.parse(o.terms_json).rules,
        can_retry_payment: ["awaiting_payment", "cancelled"].includes(o.status) && dealNow.status === "open" && !o.payment_review,
        pay_method: o.pay_method,
        can_pay_by_transfer: ctx.config.payByTransfer,
        can_pay_by_card: ctx.config.cardPayments,
        transfer: ["awaiting_payment", "cancelled"].includes(o.status) && dealNow.status === "open" && !o.payment_review ? accountView(ctx, await latestAccount(ctx, o.id)) : null,
        // A payment that didn't fit, waiting for a person (amounts only).
        payment_review: reviewList(o).map((r2) => ({ reason: r2.reason, got: r2.got, expected: r2.expected, at: r2.at })),
        can_confirm: o.status === "delivered",
        can_report: canReport
      },
      return: await returnView(ctx, await activeReturn(ctx, o.id)),
      announcements: await bannersFor(ctx, "buyers", { optedIn: Boolean(o.buyer_marketing_opt_in_at), person: { first_name: firstName(o.buyer_name) } }),
      case: await caseView(ctx, await openCase(ctx, o.id), { viewer: "buyer" }),
      dispute: dispute && {
        // Only the buyer's own photos (a later report can be the seller's, about the returned item).
        photos: dispute.opened_by === "buyer" ? await evidenceUrls(ctx, dispute.id) : [],
        opened_by: dispute.opened_by,
        status: dispute.status,
        category: dispute.category,
        resolution_note: dispute.resolution_note,
        buyer_refund: dispute.buyer_refund,
        created_at: dispute.created_at,
        case_ref: caseRef(o, dispute),
        update_by: iso(caseUpdateBy(dispute))
      },
      events
    };
  });
  r.post("/api/track/:token/retry", async ({ ctx, params }) => retryPayment(ctx, await loadOrderByBuyerToken(ctx, params.token)));
  r.post("/api/track/:token/transfer-account", async ({ ctx, params }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    if (!await hit(ctx, `transfer-account:${order.id}`, 10, 3600)) throw new UserError("Too many requests. Wait a little and try again.", 429);
    return { transfer: accountView(ctx, await openTransferAccount(ctx, order)) };
  });
  r.post("/api/track/:token/check-payment", async ({ ctx, params }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    if (!await hit(ctx, `check-payment:${order.id}`, 20, 3600)) throw new UserError("Please wait a minute and try again.", 429);
    let status = order.status;
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' ORDER BY id DESC LIMIT 6", order.id)) {
      status = (await confirmPayment(ctx, a.tx_ref, "buyer"))?.status || status;
    }
    return { status };
  });
  r.post("/api/track/:token/accept", async ({ ctx, params }) => {
    await releaseToSeller(ctx, await loadOrderByBuyerToken(ctx, params.token), "buyer_confirmed");
    return { ok: true };
  });
  r.get("/api/track/:token/photo-stamp", async ({ ctx, params }) => ({ stamp: await issueStamp(ctx, await loadOrderByBuyerToken(ctx, params.token)) }));
  r.post("/api/track/:token/dispute", async ({ ctx, params, body }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    if (order.status === "disputed" && await openCase(ctx, order.id)) {
      await addStatement(ctx, order, { party: "buyer", body: body.description, photos: body.photos, parcel: body.parcel });
      return { ok: true, added_to_case: true };
    }
    if (!BUYER_DISPUTE_CATEGORIES[body.category]) throw new UserError("Choose what went wrong.");
    await openDispute(ctx, order, { by: "buyer", category: body.category, description: body.description, photos: body.photos, parcel: body.parcel });
    return { ok: true };
  });
  r.post("/api/track/:token/statement", async ({ ctx, params, body }) => {
    await addStatement(ctx, await loadOrderByBuyerToken(ctx, params.token), { party: "buyer", body: body.body, photos: body.photos, parcel: body.parcel });
    return { ok: true };
  });
}
__name(publicRoutes, "publicRoutes");
async function healthReport(ctx) {
  const expected = ["sellers", "sessions", "otps", "deals", "checkouts", "orders", "order_events", "disputes", "ledger", "outbox", "mock_transactions", "meta", "deal_photos", "dispute_photos"];
  if (!ctx.env.DB) return { ok: false, database: "No D1 binding called DB. Add it under Settings \u2192 Bindings." };
  try {
    await ensureSchema(ctx.env);
    const tables = (await all(ctx.env, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => t.name);
    const missing = expected.filter((t) => !tables.includes(t));
    if (missing.length) return { ok: false, database: `Tables missing: ${missing.join(", ")}. The Worker could not create them. Check Logs.` };
    const columns = (await all(ctx.env, "PRAGMA table_info(deals)")).map((c) => c.name);
    if (!columns.includes("processing_fee")) return { ok: false, database: "Database update 0002 not applied. Check Logs." };
    if (!columns.includes("photo_count")) return { ok: false, database: "Database update 0005 (item photos) not applied. Check Logs." };
    try {
      const c = createContext(ctx.env);
      if (c.payments.blocked) return { ok: false, database: "connected", settings: `Payments: ${c.payments.blocked}` };
    } catch (err) {
      return { ok: false, database: "connected", settings: err.message };
    }
    return { ok: true, database: "connected", settings: "ok" };
  } catch (err) {
    return { ok: false, database: `Database error: ${err.message}` };
  }
}
__name(healthReport, "healthReport");
async function adminRequest(ctx, request) {
  try {
    return Boolean((await authenticate(ctx, request))?.is_admin);
  } catch {
    return false;
  }
}
__name(adminRequest, "adminRequest");

// src/routes/seller.js
init_db();
init_http();
init_common();
async function requireSeller(ctx, request) {
  const session2 = await authenticate(ctx, request);
  if (!session2?.seller_id) throw new UserError("Please log in.", 401);
  const seller = await getSeller(ctx, session2.seller_id);
  if (!seller) throw new UserError("Please log in.", 401);
  return { session: session2, seller };
}
__name(requireSeller, "requireSeller");
var dealView = /* @__PURE__ */ __name((ctx, d) => ({
  id: d.id,
  status: d.status,
  link: payUrl(ctx, d),
  item_title: d.item_title,
  item_description: d.item_description,
  item_condition: d.item_condition,
  quantity: d.quantity,
  pickup_address: d.pickup_address,
  pickup_state: d.pickup_state,
  delivery_address: d.delivery_address,
  delivery_landmark: d.delivery_landmark,
  delivery_state: d.delivery_state,
  weight_kg: d.weight_kg,
  fragile: Boolean(d.fragile),
  delivery_payer: d.delivery_payer,
  fee_payer: d.fee_payer,
  delivery_days: d.delivery_days,
  inspection_hours: d.inspection_hours,
  expires_hours: Math.round((new Date(d.expires_at) - new Date(d.created_at)) / 36e5),
  template_id: d.template_id || null,
  expires_at: d.expires_at,
  created_at: d.created_at,
  price: priceBreakdown(d),
  promo_code: d.promo_code || null
}), "dealView");
function sellerRoutes(r) {
  r.post("/api/auth/signup", ({ ctx, body }) => signup(ctx, body));
  r.post("/api/auth/login", ({ ctx, body }) => requestLogin(ctx, body));
  r.post("/api/auth/verify", ({ ctx, body }) => verifyCode(ctx, body));
  r.post("/api/auth/logout", async ({ ctx, request }) => {
    await logout(ctx, await authenticate(ctx, request));
    return { ok: true };
  });
  r.get("/api/seller/notifications", async ({ ctx, request }) => sellerInbox(ctx, (await requireSeller(ctx, request)).seller));
  r.post("/api/seller/notifications/seen", async ({ ctx, request, body }) => markSeen(ctx, (await requireSeller(ctx, request)).seller, body.up_to));
  r.get("/api/seller/announcements", async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    return { announcements: await bannersFor(ctx, "sellers", { optedIn: Boolean(seller.marketing_opt_in_at), person: { first_name: firstName(seller.full_name), business_name: seller.business_name } }) };
  });
  r.get("/api/seller/me", async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    const outdated = ctx.payments.name === "escrowpay" && seller.payout_verified_at && !escrowPayBankCode(seller.payout_bank_code, await ctx.payments.listBanks());
    return { seller: { ...sellerView(seller, ctx.config), free_deals: await freeDealsLeft(ctx, seller.id), payout_bank_outdated: Boolean(outdated) } };
  });
  r.post("/api/seller/payout", async ({ ctx, request, body }) => ({
    seller: await setPayoutAccount(ctx, (await requireSeller(ctx, request)).seller, body)
  }));
  r.post("/api/seller/identity", async ({ ctx, request, body }) => ({
    seller: await verifyIdentity(ctx, (await requireSeller(ctx, request)).seller, body)
  }));
  r.get("/api/seller/dashboard", async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    const orders = await all(
      ctx.env,
      `SELECT o.id, o.ref, o.status, o.buyer_name, o.paid_at, o.amount, o.seller_payout, d.item_title
       FROM orders o JOIN deals d ON d.id = o.deal_id
       WHERE o.seller_id = ? AND o.status NOT IN ('awaiting_payment', 'cancelled', 'duplicate_refunded')
       ORDER BY o.id DESC LIMIT 50`,
      seller.id
    );
    const deals = [];
    for (const d of await all(ctx.env, "SELECT * FROM deals WHERE seller_id = ? AND status IN ('open','expired') ORDER BY id DESC LIMIT 20", seller.id)) {
      deals.push(dealView(ctx, await refreshDeal(ctx, d)));
    }
    return {
      seller: sellerView(seller, ctx.config),
      stats: {
        to_ship: orders.filter((o) => o.status === "paid").length,
        held: orders.filter((o) => HELD_STATUSES.includes(o.status)).reduce((a, o) => a + o.seller_payout, 0),
        completed: orders.filter((o) => o.status === "completed").length
      },
      orders,
      deals,
      referral: await referralView(ctx, seller)
    };
  });
  r.post("/api/seller/debt/pay", async ({ ctx, request }) => startDebtPayment(ctx, (await requireSeller(ctx, request)).seller));
  r.post("/api/seller/debt/check", async ({ ctx, request, body }) => checkDebtPayment(ctx, (await requireSeller(ctx, request)).seller, body.tx_ref));
  r.post("/api/seller/marketing", async ({ ctx, request, body }) => {
    const { seller } = await requireSeller(ctx, request);
    await update(ctx.env, "sellers", seller.id, { marketing_opt_in_at: body.opt_in === true ? iso(ctx.now()) : null });
    return { marketing_opt_in: body.opt_in === true };
  });
  r.post("/api/seller/quote", async ({ ctx, request, body }) => {
    return previewDeal(ctx, body, (await requireSeller(ctx, request)).seller);
  });
  r.post("/api/seller/deals", async ({ ctx, request, body }) => {
    const deal = await createDeal(ctx, (await requireSeller(ctx, request)).seller, body);
    return { deal: { ...dealView(ctx, deal), photos: await dealPhotos(ctx, deal) } };
  });
  r.get("/api/seller/deals/:id", async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const d = await first(ctx.env, "SELECT * FROM deals WHERE id = ? AND seller_id = ?", Number(params.id), seller.id);
    if (!d) throw notFound("Link not found.");
    const order = await first(ctx.env, "SELECT id FROM orders WHERE deal_id = ? AND status NOT IN ('awaiting_payment','cancelled','duplicate_refunded')", d.id);
    return { deal: { ...dealView(ctx, await refreshDeal(ctx, d)), photos: await dealPhotos(ctx, d) }, order_id: order?.id || null };
  });
  r.get("/api/seller/templates", async ({ ctx, request }) => ({ templates: await listTemplates(ctx, (await requireSeller(ctx, request)).seller) }));
  r.get("/api/seller/templates/:id", async ({ ctx, request, params }) => ({ template: await getTemplate(ctx, (await requireSeller(ctx, request)).seller, params.id) }));
  r.post("/api/seller/templates", async ({ ctx, request, body }) => ({ template: await saveTemplate(ctx, (await requireSeller(ctx, request)).seller, body) }));
  r.post("/api/seller/templates/:id", async ({ ctx, request, params, body }) => ({ template: await saveTemplate(ctx, (await requireSeller(ctx, request)).seller, body, params.id) }));
  r.post("/api/seller/templates/:id/delete", async ({ ctx, request, params }) => deleteTemplate(ctx, (await requireSeller(ctx, request)).seller, params.id));
  r.post("/api/seller/deals/:id/cancel", async ({ ctx, request, params }) => {
    await cancelDeal(ctx, (await requireSeller(ctx, request)).seller, Number(params.id));
    return { ok: true };
  });
  r.get("/api/seller/orders/:id", async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, "SELECT * FROM orders WHERE id = ? AND seller_id = ?", Number(params.id), seller.id);
    if (!o) throw notFound("Order not found.");
    const d = await first(ctx.env, "SELECT * FROM deals WHERE id = ?", o.deal_id);
    const row = await first(ctx.env, "SELECT id, status, category, description, resolution_note, seller_payout, created_at FROM disputes WHERE order_id = ? ORDER BY id DESC", o.id);
    const dispute = row && { ...row, case_ref: caseRef(o, row), update_by: iso(caseUpdateBy(row)) };
    return {
      order: {
        id: o.id,
        ref: o.ref,
        status: o.status,
        item_title: d.item_title,
        photos: await dealPhotos(ctx, d),
        seller_payout: o.seller_payout,
        delivery_fee: o.delivery_fee,
        delivery_payer: d.delivery_payer,
        courier: o.courier,
        courier_status: o.courier_status,
        buyer_name: o.buyer_name,
        delivery_state: o.delivery_state,
        delivery_status: o.delivery_status,
        delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        packing_note: o.packing_note,
        ship_by: o.ship_by,
        delivered_at: o.delivered_at,
        inspection_ends_at: o.inspection_ends_at,
        paid_at: o.paid_at,
        dispatched: Boolean(o.dispatched_at),
        inspection_hours: d.inspection_hours,
        eta: deliveryEstimate(ctx.config, ctx.now(), d, o),
        release: releaseView(o, { dispute, activeReturn: await activeReturn(ctx, o.id) })
      },
      dispute,
      // Includes the return PIN while the item is on its way back, to give the rider at hand-back.
      return: await returnView(ctx, await activeReturn(ctx, o.id), { withPin: true }),
      case: await caseView(ctx, await openCase(ctx, o.id), { viewer: "seller" }),
      events: await all(ctx.env, "SELECT type, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id", o.id)
    };
  });
  const sellerReturn = /* @__PURE__ */ __name(async (ctx, request, id) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, "SELECT * FROM orders WHERE id = ? AND seller_id = ?", Number(id), seller.id);
    if (!o) throw notFound("Order not found.");
    const ret = await activeReturn(ctx, o.id);
    if (!isOpenReturn(ret)) throw new UserError("There is no return waiting on this order.");
    return { order: o, ret };
  }, "sellerReturn");
  const sellerOrder = /* @__PURE__ */ __name(async (ctx, request, id) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, "SELECT * FROM orders WHERE id = ? AND seller_id = ?", Number(id), seller.id);
    if (!o) throw notFound("Order not found.");
    return o;
  }, "sellerOrder");
  r.get("/api/seller/orders/:id/photo-stamp", async ({ ctx, request, params }) => {
    const o = await sellerOrder(ctx, request, params.id);
    if (!isOpenReturn(await activeReturn(ctx, o.id)) && !await openCase(ctx, o.id)) throw new UserError("There is nothing to add photos to on this order.");
    return { stamp: await issueStamp(ctx, o) };
  });
  r.post("/api/seller/orders/:id/statement", async ({ ctx, request, params, body }) => {
    await addStatement(ctx, await sellerOrder(ctx, request, params.id), { party: "seller", body: body.body, photos: body.photos });
    return { ok: true };
  });
  r.post("/api/seller/orders/:id/return-problem", async ({ ctx, request, params, body }) => {
    await reportReturnProblem(ctx, (await sellerReturn(ctx, request, params.id)).ret, body);
    return { ok: true };
  });
  r.post("/api/seller/orders/:id/return-received", async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, "SELECT id FROM orders WHERE id = ? AND seller_id = ?", Number(params.id), seller.id);
    if (!o) throw notFound("Order not found.");
    const ret = await activeReturn(ctx, o.id);
    if (!isOpenReturn(ret)) throw new UserError("There is no return waiting on this order.");
    await receiveReturn(ctx, ret, "seller");
    return { ok: true };
  });
  r.post("/api/seller/orders/:id/book", async ({ ctx, request, params, body }) => {
    await bookPickup(ctx, (await requireSeller(ctx, request)).seller, Number(params.id), body.packing_note);
    return { ok: true };
  });
}
__name(sellerRoutes, "sellerRoutes");

// src/core/testdata.js
init_db();
init_common();
var CLEAR_CONFIRMATION = "CLEAR TEST DATA";
var TRANSACTIONS = [
  "DELETE FROM dispute_photos",
  "DELETE FROM dispute_statements",
  "DELETE FROM disputes",
  "DELETE FROM returns",
  "DELETE FROM order_events",
  "DELETE FROM ledger",
  "DELETE FROM transfer_accounts",
  "DELETE FROM task_notes WHERE task_id IN (SELECT id FROM tasks WHERE order_id IS NOT NULL)",
  "DELETE FROM tasks WHERE order_id IS NOT NULL",
  "DELETE FROM outbox WHERE order_id IS NOT NULL",
  "UPDATE referrals SET order_id = NULL",
  "UPDATE free_deals SET used_on_deal_id = NULL",
  "DELETE FROM orders",
  "DELETE FROM checkouts",
  "DELETE FROM deal_photos",
  "UPDATE deals SET replaces_deal_id = NULL, copied_from_deal_id = NULL",
  "DELETE FROM deals",
  "DELETE FROM debt_payments",
  "DELETE FROM mock_transactions",
  "DELETE FROM escrow_buyers",
  "DELETE FROM escrowpay_events",
  "DELETE FROM rate_limits WHERE key LIKE 'buyer-id:%'",
  "UPDATE sellers SET amount_owed = 0"
];
var SELLERS = [
  "DELETE FROM template_photos",
  "DELETE FROM deal_templates",
  "DELETE FROM notifications WHERE seller_id IS NOT NULL",
  "DELETE FROM seller_actions",
  "DELETE FROM free_deals",
  "DELETE FROM referrals",
  "DELETE FROM sessions WHERE seller_id IS NOT NULL",
  "DELETE FROM sellers"
];
async function testDataCounts(ctx) {
  const n = /* @__PURE__ */ __name(async (table) => (await all(ctx.env, `SELECT COUNT(*) n FROM ${table}`))[0].n, "n");
  return { orders: await n("orders"), deals: await n("deals"), ledger: await n("ledger"), sellers: await n("sellers") };
}
__name(testDataCounts, "testDataCounts");
async function clearTestData(ctx, { confirm, sellers = false } = {}) {
  if (!ctx.config.testMode) throw new UserError("Test data can only be cleared while TEST_MODE is on.", 403);
  if (ctx.payments.name !== "mock" && !ctx.payments.isTest) throw new UserError("A live payment key is in use, so nothing can be cleared.", 403);
  if (String(confirm || "").trim() !== CLEAR_CONFIRMATION) throw new UserError(`Type ${CLEAR_CONFIRMATION} to confirm.`);
  const before = await testDataCounts(ctx);
  const sql = [...TRANSACTIONS, ...sellers ? SELLERS : []];
  await ctx.env.DB.batch(sql.map((s) => ctx.env.DB.prepare(s)));
  return { cleared: before, sellers_removed: Boolean(sellers) };
}
__name(clearTestData, "clearTestData");

// src/core/crm.js
init_db();
init_common();

// src/core/team.js
init_db();
init_crypto();
init_common();
var ROLES2 = { customer_relations: "Customer relations", cr_admin: "Customer Relations Admin" };
var TASK_STATUSES = { todo: "To do", in_progress: "In progress", done: "Done" };
var PRIORITIES = { normal: "Normal", high: "High" };
var TASK_KINDS = { general: "General", decide_dispute: "Decide a dispute" };
var MIN_PASSWORD = 10;
var staffView = /* @__PURE__ */ __name((s) => ({
  id: s.id,
  name: s.name,
  email: s.email,
  phone: s.phone,
  role: s.role,
  role_label: ROLES2[s.role] || s.role,
  must_change_password: Boolean(s.must_change_password),
  disabled: Boolean(s.disabled_at),
  last_login_at: s.last_login_at,
  created_at: s.created_at
}), "staffView");
function newPassword(input, label = "Password") {
  const p2 = String(input ?? "");
  if (p2.length < MIN_PASSWORD) throw new UserError(`${label} must be at least ${MIN_PASSWORD} characters.`);
  if (p2.length > 200) throw new UserError(`${label} is too long.`);
  return p2;
}
__name(newPassword, "newPassword");
async function listStaff(ctx) {
  const rows = await all(ctx.env, "SELECT s.*, (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to = s.id) AS task_count FROM staff s ORDER BY s.disabled_at IS NOT NULL, s.name");
  return rows.map((s) => ({ ...staffView(s), task_count: s.task_count, can_delete: s.task_count === 0 }));
}
__name(listStaff, "listStaff");
async function createStaff(ctx, input, { by = "admin" } = {}) {
  const name = requireLength(input.name, "Name", 2, 100);
  const email = validEmail(input.email);
  const phone = str(input.phone) ? normalisePhone(input.phone) : null;
  const role = ROLES2[input.role] ? input.role : "customer_relations";
  if (role === "cr_admin") {
    if (by !== "admin") throw new UserError("Only the admin can add the Customer Relations Admin.", 403);
    if (!phone) throw new UserError("The Customer Relations Admin needs a phone number: login codes and dispute alerts go to it.");
    if (await first(ctx.env, "SELECT id FROM staff WHERE role = 'cr_admin' AND disabled_at IS NULL")) {
      throw new UserError("There is already a Customer Relations Admin. Turn their account off first.");
    }
  }
  const password = newPassword(input.password, "Temporary password");
  if (await first(ctx.env, "SELECT id FROM staff WHERE email = ?", email)) throw new UserError("A team member with this email already exists.");
  const id = await insert(ctx.env, "staff", {
    name,
    email,
    phone,
    role,
    password_hash: await hashPassword(password),
    must_change_password: 1,
    created_at: iso(ctx.now())
  });
  return staffView(await first(ctx.env, "SELECT * FROM staff WHERE id = ?", id));
}
__name(createStaff, "createStaff");
async function updateStaff(ctx, id, input, { by = "admin", byStaffId = null } = {}) {
  const s = await first(ctx.env, "SELECT * FROM staff WHERE id = ?", Number(id));
  if (!s) throw new UserError("Team member not found.", 404);
  if (by !== "admin" && (s.role === "cr_admin" || s.id === byStaffId)) throw new UserError("Only the admin can change this account.", 403);
  if (input.disabled === false && s.role === "cr_admin" && await first(ctx.env, "SELECT id FROM staff WHERE role = 'cr_admin' AND disabled_at IS NULL AND id != ?", s.id)) {
    throw new UserError("There is already an active Customer Relations Admin.");
  }
  const fields = {};
  if (input.role !== void 0 && input.role !== s.role) {
    if (by !== "admin") throw new UserError("Only the admin can change a role.", 403);
    if (!ROLES2[input.role]) throw new UserError("Unknown role.");
    const phone = input.phone !== void 0 ? normalisePhone(input.phone) : s.phone;
    if (input.role === "cr_admin") {
      if (!phone) throw new UserError("The Customer Relations Admin needs a phone number: login codes and dispute alerts go to it.");
      if (await first(ctx.env, "SELECT id FROM staff WHERE role = 'cr_admin' AND disabled_at IS NULL AND id != ?", s.id)) {
        throw new UserError("There is already a Customer Relations Admin. Turn their account off or change their role first.");
      }
    }
    Object.assign(fields, { role: input.role, phone });
  } else if (input.phone !== void 0) {
    if (by !== "admin") throw new UserError("Only the admin can change a phone number.", 403);
    fields.phone = str(input.phone) ? normalisePhone(input.phone) : null;
  }
  if (input.password !== void 0) Object.assign(fields, { password_hash: await hashPassword(newPassword(input.password, "Temporary password")), must_change_password: 1 });
  if (input.disabled === true) fields.disabled_at = iso(ctx.now());
  if (input.disabled === false) fields.disabled_at = null;
  if (!Object.keys(fields).length) throw new UserError("Nothing to change.");
  await update(ctx.env, "staff", s.id, fields);
  if (fields.password_hash || fields.disabled_at || fields.role) await run(ctx.env, "DELETE FROM sessions WHERE staff_id = ?", s.id);
  return staffView(await first(ctx.env, "SELECT * FROM staff WHERE id = ?", s.id));
}
__name(updateStaff, "updateStaff");
async function deleteStaff(ctx, id, { by = "admin", byStaffId = null } = {}) {
  const s = await first(ctx.env, "SELECT * FROM staff WHERE id = ?", Number(id));
  if (!s) throw new UserError("Team member not found.", 404);
  if (by !== "admin" && (s.role === "cr_admin" || s.id === byStaffId)) throw new UserError("Only the admin can delete this account.", 403);
  if (await first(ctx.env, "SELECT id FROM tasks WHERE assigned_to = ?", s.id)) {
    throw new UserError(`${s.name} has tasks on record, so the account can\u2019t be deleted. Turn it off instead.`);
  }
  await run(ctx.env, "DELETE FROM sessions WHERE staff_id = ?", s.id);
  await run(ctx.env, "DELETE FROM staff WHERE id = ?", s.id);
  return { deleted: true };
}
__name(deleteStaff, "deleteStaff");
async function staffLogin(ctx, input) {
  const email = str(input.email).toLowerCase();
  const key = `team_fails:${email}`;
  const windowStart = iso(new Date(ctx.now().getTime() - 15 * 6e4));
  const fails = JSON.parse((await first(ctx.env, "SELECT value FROM meta WHERE key = ?", key))?.value || "[]").filter((t) => t > windowStart);
  if (fails.length >= 8) throw new UserError("Too many attempts. Try again in 15 minutes.", 429);
  const s = await first(ctx.env, "SELECT * FROM staff WHERE lower(email) = ?", email);
  if (!s || s.disabled_at || !await checkPassword(input.password, s.password_hash)) {
    fails.push(iso(ctx.now()));
    await run(ctx.env, "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(fails));
    throw new UserError("Wrong email or password.", 401);
  }
  if (s.role === "cr_admin") {
    if (!str(input.code)) return { needs_code: true, phone_hint: s.phone ? `\u2022\u2022\u2022\u2022${s.phone.slice(-4)}` : "", ...await sendCode(ctx, s.phone, s.email) };
    await consumeCode(ctx, s.phone, str(input.code));
  }
  await update(ctx.env, "staff", s.id, { last_login_at: iso(ctx.now()) });
  return { token: await createSession(ctx, { staffId: s.id }), staff: staffView(s) };
}
__name(staffLogin, "staffLogin");
async function changeOwnPassword(ctx, staff, input) {
  if (!await checkPassword(input.current_password, staff.password_hash)) throw new UserError("Your current password is wrong.");
  const next = newPassword(input.new_password, "New password");
  if (next === input.current_password) throw new UserError("Choose a password you haven\u2019t used here before.");
  await update(ctx.env, "staff", staff.id, { password_hash: await hashPassword(next), must_change_password: 0 });
  return staffView(await first(ctx.env, "SELECT * FROM staff WHERE id = ?", staff.id));
}
__name(changeOwnPassword, "changeOwnPassword");
var meView = staffView;
async function taskRows(ctx, where, ...args) {
  const rows = await all(ctx.env, `SELECT t.*, s.name AS assignee_name, o.ref AS order_ref FROM tasks t
    LEFT JOIN staff s ON s.id = t.assigned_to LEFT JOIN orders o ON o.id = t.order_id
    WHERE ${where} ORDER BY t.status = 'done', t.priority = 'high' DESC, COALESCE(t.due_at, '9999') , t.id DESC LIMIT 300`, ...args);
  const notes = rows.length ? await all(ctx.env, `SELECT * FROM task_notes WHERE task_id IN (${rows.map(() => "?").join(", ")}) ORDER BY id`, ...rows.map((r) => r.id)) : [];
  return rows.map((t) => ({
    ...t,
    status_label: TASK_STATUSES[t.status] || t.status,
    kind_label: TASK_KINDS[t.kind] || t.kind,
    overdue: Boolean(t.due_at && t.status !== "done" && new Date(t.due_at) < ctx.now()),
    notes: notes.filter((n) => n.task_id === t.id)
  }));
}
__name(taskRows, "taskRows");
var allTasks = /* @__PURE__ */ __name((ctx) => taskRows(ctx, "1 = 1"), "allTasks");
var tasksFor = /* @__PURE__ */ __name((ctx, staffId) => taskRows(ctx, "t.assigned_to = ?", staffId), "tasksFor");
async function orderIdFromRef(ctx, ref) {
  const r = str(ref).toUpperCase();
  if (!r) return null;
  const o = await first(ctx.env, "SELECT id FROM orders WHERE ref = ?", r);
  if (!o) throw new UserError(`No order with reference ${r}.`);
  return o.id;
}
__name(orderIdFromRef, "orderIdFromRef");
function dueDate(input) {
  if (!str(input)) return null;
  const d = /* @__PURE__ */ new Date(`${str(input)}T18:00:00+01:00`);
  if (Number.isNaN(d.getTime())) throw new UserError("Choose a valid due date.");
  return iso(d);
}
__name(dueDate, "dueDate");
async function createTask(ctx, input) {
  const title = requireLength(input.title, "Task title", 3, 160);
  const details = str(input.details).slice(0, 4e3) || null;
  const assignee = await first(ctx.env, "SELECT * FROM staff WHERE id = ? AND disabled_at IS NULL", Number(input.assigned_to));
  if (!assignee) throw new UserError("Choose who the task is for.");
  const now = iso(ctx.now());
  const orderId = await orderIdFromRef(ctx, input.order_ref);
  const kind = TASK_KINDS[input.kind] ? input.kind : "general";
  if (kind === "decide_dispute") await requireOpenDispute(ctx, orderId, assignee);
  const id = await insert(ctx.env, "tasks", {
    title,
    details,
    kind,
    order_id: orderId,
    assigned_to: assignee.id,
    priority: PRIORITIES[input.priority] ? input.priority : "normal",
    status: "todo",
    due_at: dueDate(input.due_date),
    created_at: now,
    updated_at: now
  });
  await notifyAssignee(ctx, assignee, `TrustGap: new task for you: "${title}". Open the team portal: ${ctx.config.siteUrl}/team/index.html`);
  return (await taskRows(ctx, "t.id = ?", id))[0];
}
__name(createTask, "createTask");
async function requireOpenDispute(ctx, orderId, assignee = null) {
  if (!orderId) throw new UserError('A "Decide a dispute" task needs the order reference.');
  if (!await first(ctx.env, "SELECT id FROM disputes WHERE order_id = ? AND status = 'open'", orderId)) {
    throw new UserError("That order has no open dispute to decide.");
  }
  if (assignee && assignee.role !== "cr_admin") await withinTeamCap(ctx, orderId);
}
__name(requireOpenDispute, "requireOpenDispute");
async function withinTeamCap(ctx, orderId) {
  const o = await getOrder(ctx, orderId);
  if (o.amount > ctx.config.teamDisputeCapKobo) {
    throw new UserError(`This order is over \u20A6${(ctx.config.teamDisputeCapKobo / 100).toLocaleString("en-NG")}, so only the Customer Relations Admin or the admin can decide it.`, 403);
  }
}
__name(withinTeamCap, "withinTeamCap");
async function notifyAssignee(ctx, staff, sms) {
  if (!staff.phone && !staff.email) return;
  await ctx.notify.send({ event: "task_assigned", phone: staff.phone, email: staff.email, sms, emailSubject: "New TrustGap task" });
}
__name(notifyAssignee, "notifyAssignee");
async function updateTask(ctx, id, input) {
  const t = await first(ctx.env, "SELECT * FROM tasks WHERE id = ?", Number(id));
  if (!t) throw new UserError("Task not found.", 404);
  const fields = { updated_at: iso(ctx.now()) };
  if (input.title !== void 0) fields.title = requireLength(input.title, "Task title", 3, 160);
  if (input.details !== void 0) fields.details = str(input.details).slice(0, 4e3) || null;
  if (input.priority !== void 0 && PRIORITIES[input.priority]) fields.priority = input.priority;
  if (input.due_date !== void 0) fields.due_at = dueDate(input.due_date);
  if (input.order_ref !== void 0) fields.order_id = await orderIdFromRef(ctx, input.order_ref);
  if (input.kind !== void 0 && TASK_KINDS[input.kind]) fields.kind = input.kind;
  if ((fields.kind || t.kind) === "decide_dispute" && (fields.kind || fields.order_id !== void 0 || input.assigned_to !== void 0)) {
    const assignee = await first(ctx.env, "SELECT * FROM staff WHERE id = ?", input.assigned_to !== void 0 ? Number(input.assigned_to) : t.assigned_to);
    await requireOpenDispute(ctx, fields.order_id !== void 0 ? fields.order_id : t.order_id, assignee);
  }
  if (input.status !== void 0) Object.assign(fields, statusFields(ctx, input.status));
  let newAssignee = null;
  if (input.assigned_to !== void 0 && Number(input.assigned_to) !== t.assigned_to) {
    newAssignee = await first(ctx.env, "SELECT * FROM staff WHERE id = ? AND disabled_at IS NULL", Number(input.assigned_to));
    if (!newAssignee) throw new UserError("Choose who the task is for.");
    fields.assigned_to = newAssignee.id;
  }
  await update(ctx.env, "tasks", t.id, fields);
  if (newAssignee) await notifyAssignee(ctx, newAssignee, `TrustGap: a task was passed to you: "${fields.title || t.title}". ${ctx.config.siteUrl}/team/index.html`);
  return (await taskRows(ctx, "t.id = ?", t.id))[0];
}
__name(updateTask, "updateTask");
function statusFields(ctx, status) {
  if (!TASK_STATUSES[status]) throw new UserError("Unknown task status.");
  return { status, completed_at: status === "done" ? iso(ctx.now()) : null };
}
__name(statusFields, "statusFields");
async function setTaskStatus(ctx, staff, id, status) {
  const t = await first(ctx.env, "SELECT * FROM tasks WHERE id = ? AND assigned_to = ?", Number(id), staff.id);
  if (!t) throw new UserError("Task not found.", 404);
  await update(ctx.env, "tasks", t.id, { ...statusFields(ctx, status), updated_at: iso(ctx.now()) });
  await addNote(ctx, t.id, staff.name, `Marked "${TASK_STATUSES[status]}".`);
  return (await taskRows(ctx, "t.id = ?", t.id))[0];
}
__name(setTaskStatus, "setTaskStatus");
async function addNote(ctx, taskId, author, body) {
  const text = requireLength(body, "Note", 2, 2e3);
  await insert(ctx.env, "task_notes", { task_id: taskId, author, body: text, created_at: iso(ctx.now()) });
  await run(ctx.env, "UPDATE tasks SET updated_at = ? WHERE id = ?", iso(ctx.now()), taskId);
}
__name(addNote, "addNote");
async function staffNote(ctx, staff, id, body) {
  const t = await first(ctx.env, "SELECT id FROM tasks WHERE id = ? AND assigned_to = ?", Number(id), staff.id);
  if (!t) throw new UserError("Task not found.", 404);
  await addNote(ctx, t.id, staff.name, body);
  return (await taskRows(ctx, "t.id = ?", t.id))[0];
}
__name(staffNote, "staffNote");
async function teamOrderView(ctx, staff, orderId) {
  const linked = await first(ctx.env, "SELECT id FROM tasks WHERE order_id = ? AND assigned_to = ?", Number(orderId), staff.id);
  if (!linked) throw new UserError("You can only open orders that one of your tasks is about.", 403);
  const o = await getOrder(ctx, Number(orderId));
  const d = await getDeal(ctx, o.deal_id);
  const s = await getSeller(ctx, o.seller_id);
  const disputes = await all(ctx.env, "SELECT id, opened_by, category, description, status, resolution_note, buyer_refund, seller_payout, seller_charge, decided_by, created_at FROM disputes WHERE order_id = ? ORDER BY id", o.id);
  const decideTask = await decisionTask(ctx, staff, o.id);
  return {
    order: {
      id: o.id,
      ref: o.ref,
      status: o.status,
      amount: o.amount,
      created_at: o.created_at,
      paid_at: o.paid_at,
      item_title: d.item_title,
      item_condition: d.item_condition,
      item_description: d.item_description,
      quantity: d.quantity,
      delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
      courier: o.courier,
      delivery_ref: o.delivery_ref,
      courier_status: o.courier_status,
      ship_by: o.ship_by,
      delivered_at: o.delivered_at,
      inspection_ends_at: o.inspection_ends_at,
      packing_note: o.packing_note,
      buyer: { name: o.buyer_name, phone: o.buyer_phone, email: o.buyer_email, state: o.delivery_state, address: o.delivery_address },
      seller: { business_name: s.business_name, name: s.full_name, phone: s.phone, email: s.email, identity_verified: Boolean(s.identity_verified_at) }
    },
    disputes: await Promise.all(disputes.map(async (x) => ({
      ...x,
      category_label: DISPUTE_CATEGORIES[x.category] || x.category,
      photos: await evidenceDetails(ctx, x.id),
      case: await caseView(ctx, await first(ctx.env, "SELECT * FROM disputes WHERE id = ?", x.id))
    }))),
    // Present only while she holds an open "Decide a dispute" task for this order: what the decision form needs.
    decide: decideTask && {
      task_id: decideTask.id,
      dispute_id: disputes.find((x) => x.status === "open")?.id,
      amount: o.amount,
      seller_payout: o.seller_payout,
      delivery_fee: o.delivery_fee,
      dispute_fee: d.dispute_fee || 0,
      delivered: Boolean(o.delivered_at),
      item_with_seller: await (async () => {
        const r = await activeReturn(ctx, o.id);
        return Boolean(r && !r.problem_at);
      })(),
      return_problem: (await activeReturn(ctx, o.id))?.problem_note || null,
      condition_pledge: d.condition_pledge,
      buyer_ack_at: o.buyer_ack_at
    },
    return: await returnView(ctx, await activeReturn(ctx, o.id)),
    events: await all(ctx.env, "SELECT type, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id", o.id)
  };
}
__name(teamOrderView, "teamOrderView");
async function decisionTask(ctx, staff, orderId) {
  const task = await first(ctx.env, "SELECT * FROM tasks WHERE order_id = ? AND assigned_to = ? AND kind = 'decide_dispute' AND status != 'done' ORDER BY id DESC", orderId, staff.id);
  if (!task) return null;
  if (staff.role !== "cr_admin" && (await getOrder(ctx, orderId)).amount > ctx.config.teamDisputeCapKobo) return null;
  return await first(ctx.env, "SELECT id FROM disputes WHERE order_id = ? AND status = 'open'", orderId) ? task : null;
}
__name(decisionTask, "decisionTask");
async function teamResolveDispute(ctx, staff, disputeId, input) {
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE id = ?", Number(disputeId));
  const task = dispute && await decisionTask(ctx, staff, dispute.order_id);
  if (!task || dispute.status !== "open") throw new UserError("You can only decide a dispute the admin has asked you to decide, while it is open.", 403);
  await withinTeamCap(ctx, dispute.order_id);
  const result = await resolveDispute(ctx, dispute.id, input, { by: `team:${staff.name}` });
  const d = await first(ctx.env, "SELECT * FROM disputes WHERE id = ?", dispute.id);
  const naira2 = /* @__PURE__ */ __name((k) => "\u20A6" + (k / 100).toLocaleString("en-NG"), "naira");
  await addNote(ctx, task.id, staff.name, `Decided: refund ${naira2(d.buyer_refund)}, seller paid ${naira2(d.seller_payout)}, seller charged ${naira2(d.seller_charge)}.${result.waiting_for_return ? " Money moves once the seller has the item back." : ""} Reason: ${d.resolution_note}`);
  await update(ctx.env, "tasks", task.id, { status: "done", completed_at: iso(ctx.now()), updated_at: iso(ctx.now()) });
  return result;
}
__name(teamResolveDispute, "teamResolveDispute");

// src/core/crm.js
var DAY2 = 864e5;
var STAGES = {
  signed_up: "Signed up",
  verified: "Verified",
  first_link: "First link",
  first_sale: "First sale",
  active: "Active",
  dormant: "Dormant"
};
var STAGE_HELP = {
  signed_up: "Account made; payout account or identity not done yet",
  verified: "Ready to sell; no payment link yet",
  first_link: "Has made links; no paid order yet",
  first_sale: "One paid order, in the last 30 days",
  active: "Two or more paid orders, the latest in the last 30 days",
  dormant: "Has sold before; no paid order in the last 30 days"
};
var TYPES = { seller: "Seller", buyer: "Buyer", subscriber: "Subscriber" };
var SOLD = "o.paid_at IS NOT NULL AND o.status NOT IN ('duplicate_refunded')";
function sellerStage(s, now) {
  if (!s.payout_verified_at || !s.identity_verified_at) return "signed_up";
  if (!s.deals) return "verified";
  if (!s.sales) return "first_link";
  const recent = s.last_sale_at && now - new Date(s.last_sale_at) <= 30 * DAY2;
  if (!recent) return "dormant";
  return s.sales >= 2 ? "active" : "first_sale";
}
__name(sellerStage, "sellerStage");
var contactKey = /* @__PURE__ */ __name((phone, email) => phone ? normalisePhoneSafe(phone) : email ? `mail:${String(email).trim().toLowerCase()}` : null, "contactKey");
function normalisePhoneSafe(p2) {
  try {
    return normalisePhone(p2);
  } catch {
    return String(p2).trim();
  }
}
__name(normalisePhoneSafe, "normalisePhoneSafe");
async function allContacts(ctx) {
  const now = ctx.now();
  const sellers = await all(ctx.env, `SELECT s.id, s.full_name, s.business_name, s.phone, s.email, s.created_at, s.marketing_opt_in_at, s.suspended_at,
      s.payout_verified_at, s.identity_verified_at, s.seller_type, s.verified_business_name, s.amount_owed,
      (SELECT COUNT(*) FROM deals d WHERE d.seller_id = s.id) AS deals,
      (SELECT COUNT(*) FROM orders o WHERE o.seller_id = s.id AND ${SOLD}) AS sales,
      (SELECT MAX(o.paid_at) FROM orders o WHERE o.seller_id = s.id AND ${SOLD}) AS last_sale_at,
      (SELECT COALESCE(SUM(o.amount), 0) FROM orders o WHERE o.seller_id = s.id AND ${SOLD} AND o.status != 'refunded') AS sales_value,
      (SELECT MAX(d.created_at) FROM deals d WHERE d.seller_id = s.id) AS last_link_at
    FROM sellers s WHERE s.phone_verified_at IS NOT NULL`);
  const buyers = await all(ctx.env, `SELECT o.buyer_phone AS phone, MAX(o.id) AS last_id, MIN(o.created_at) AS first_at, MAX(o.created_at) AS last_at,
      SUM(CASE WHEN ${SOLD} THEN 1 ELSE 0 END) AS orders,
      SUM(CASE WHEN ${SOLD} AND o.status != 'refunded' THEN o.amount ELSE 0 END) AS spend,
      MAX(o.buyer_marketing_opt_in_at) AS opted_in_at
    FROM orders o GROUP BY o.buyer_phone`);
  const latest = buyers.length ? new Map((await all(ctx.env, `SELECT id, buyer_name, buyer_email FROM orders WHERE id IN (${buyers.map(() => "?").join(",")})`, ...buyers.map((b) => b.last_id))).map((o) => [o.id, o])) : /* @__PURE__ */ new Map();
  const subs = await all(ctx.env, "SELECT id, name, phone, email, role, source, created_at, unsubscribed_at FROM newsletter_subscribers");
  const tags = await all(ctx.env, "SELECT contact_key, tag FROM crm_tags ORDER BY tag");
  const activity = await all(ctx.env, "SELECT contact_key, MAX(created_at) AS at FROM crm_activity GROUP BY contact_key");
  const openFollowUps = await all(ctx.env, "SELECT contact_key, COUNT(*) AS n, MIN(due_at) AS due FROM tasks WHERE contact_key IS NOT NULL AND status != 'done' GROUP BY contact_key");
  const byKey = /* @__PURE__ */ new Map();
  const byEmail = /* @__PURE__ */ new Map();
  const get = /* @__PURE__ */ __name((key) => {
    if (!byKey.has(key)) byKey.set(key, { key, name: "", phone: null, email: null, types: [], created_at: null, last_activity_at: null, marketing_ok: false, tags: [] });
    return byKey.get(key);
  }, "get");
  const touch = /* @__PURE__ */ __name((c, at) => {
    if (at && (!c.last_activity_at || at > c.last_activity_at)) c.last_activity_at = at;
  }, "touch");
  const born = /* @__PURE__ */ __name((c, at) => {
    if (at && (!c.created_at || at < c.created_at)) c.created_at = at;
  }, "born");
  const remember = /* @__PURE__ */ __name((c) => {
    if (c.email) byEmail.set(c.email.toLowerCase(), c);
  }, "remember");
  for (const s of sellers) {
    const c = get(contactKey(s.phone, s.email));
    Object.assign(c, { name: s.full_name, phone: s.phone, email: s.email || c.email });
    c.types.push("seller");
    const stage = sellerStage(s, now);
    c.seller = {
      id: s.id,
      business_name: s.business_name,
      stage,
      stage_label: STAGES[stage],
      deals: s.deals,
      sales: s.sales,
      sales_value: s.sales_value,
      last_sale_at: s.last_sale_at,
      last_link_at: s.last_link_at,
      suspended: Boolean(s.suspended_at),
      seller_type: s.seller_type || "individual",
      verified_business_name: s.verified_business_name,
      amount_owed: s.amount_owed,
      marketing: Boolean(s.marketing_opt_in_at)
    };
    if (s.marketing_opt_in_at && !s.suspended_at) c.marketing_ok = true;
    c.opt_out_who ||= `s${s.id}`;
    born(c, s.created_at);
    touch(c, s.last_sale_at || s.last_link_at || s.created_at);
    remember(c);
  }
  for (const b of buyers) {
    const o = latest.get(b.last_id) || {};
    const c = get(contactKey(b.phone, o.buyer_email));
    if (!c.name) c.name = o.buyer_name || "";
    c.phone ||= b.phone;
    c.email ||= o.buyer_email || null;
    c.types.push("buyer");
    c.buyer = { orders: b.orders, spend: b.spend, last_order_at: b.last_at, marketing: Boolean(b.opted_in_at) };
    if (b.opted_in_at) c.marketing_ok = true;
    if (!c.opt_out_who) c.opt_out_who = `b${b.last_id}`;
    born(c, b.first_at);
    touch(c, b.last_at);
    remember(c);
  }
  for (const n of subs) {
    const c = n.phone && byKey.get(contactKey(n.phone)) || n.email && byEmail.get(n.email.toLowerCase()) || get(contactKey(n.phone, n.email));
    if (!c.name) c.name = n.name || "";
    c.phone ||= n.phone || null;
    c.email ||= n.email || null;
    c.types.push("subscriber");
    c.subscriber = { id: n.id, role: n.role, source: n.source, subscribed: !n.unsubscribed_at };
    if (!n.unsubscribed_at) c.marketing_ok = true;
    if (!c.opt_out_who || !n.unsubscribed_at) c.opt_out_who = c.opt_out_who || `l${n.id}`;
    born(c, n.created_at);
    touch(c, n.created_at);
    remember(c);
  }
  const aliases = /* @__PURE__ */ new Map();
  for (const c of byKey.values()) {
    if (c.email) aliases.set(`mail:${c.email.toLowerCase()}`, c.key);
  }
  for (const t of tags) {
    const c = byKey.get(t.contact_key) || byKey.get(aliases.get(t.contact_key));
    if (c && !c.tags.includes(t.tag)) c.tags.push(t.tag);
  }
  for (const a of activity) {
    const c = byKey.get(a.contact_key) || byKey.get(aliases.get(a.contact_key));
    if (c) touch(c, a.at);
  }
  for (const f of openFollowUps) {
    const c = byKey.get(f.contact_key) || byKey.get(aliases.get(f.contact_key));
    if (c) c.follow_ups = { open: f.n, next_due: f.due };
  }
  return [...byKey.values()].filter((c) => c.key);
}
__name(allContacts, "allContacts");
function filterContacts(list2, q = {}) {
  const text = str(q.q).toLowerCase();
  const digits = text.replace(/\D/g, "");
  return list2.filter((c) => {
    if (q.type && !c.types.includes(q.type)) return false;
    if (q.stage && c.seller?.stage !== q.stage) return false;
    if (q.tag && !c.tags.includes(q.tag)) return false;
    if (q.marketing === "yes" && !c.marketing_ok) return false;
    if (q.follow_up === "open" && !c.follow_ups) return false;
    if (q.joined_days && (!c.created_at || Date.now() - new Date(c.created_at) > Number(q.joined_days) * DAY2)) return false;
    if (text) {
      const hay = `${c.name} ${c.email || ""} ${c.seller?.business_name || ""} ${c.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(text) && !(digits.length >= 4 && String(c.phone || "").replace(/\D/g, "").includes(digits.replace(/^0/, "")))) return false;
    }
    return true;
  });
}
__name(filterContacts, "filterContacts");
var SORTS = {
  recent: /* @__PURE__ */ __name((a, b) => String(b.last_activity_at || "").localeCompare(String(a.last_activity_at || "")), "recent"),
  newest: /* @__PURE__ */ __name((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")), "newest"),
  value: /* @__PURE__ */ __name((a, b) => (b.seller?.sales_value || 0) + (b.buyer?.spend || 0) - ((a.seller?.sales_value || 0) + (a.buyer?.spend || 0)), "value"),
  name: /* @__PURE__ */ __name((a, b) => String(a.name).localeCompare(String(b.name)), "name")
};
async function listContacts(ctx, q = {}) {
  const everyone = await allContacts(ctx);
  const found = filterContacts(everyone, q).sort(SORTS[q.sort] || SORTS.recent);
  const page = Math.max(1, Number(q.page) || 1), size = 50;
  return {
    contacts: found.slice((page - 1) * size, page * size).map(({ opt_out_who, ...c }) => c),
    total: found.length,
    page,
    pages: Math.max(1, Math.ceil(found.length / size)),
    tags: [...new Set(everyone.flatMap((c) => c.tags))].sort(),
    stages: STAGES,
    types: TYPES
  };
}
__name(listContacts, "listContacts");
async function findContact(ctx, key) {
  const k = str(key);
  const c = (await allContacts(ctx)).find((x) => x.key === k || x.email && `mail:${x.email.toLowerCase()}` === k);
  if (!c) throw new UserError("Contact not found.", 404);
  return c;
}
__name(findContact, "findContact");
var keysOf = /* @__PURE__ */ __name((c) => [c.key, ...c.email ? [`mail:${c.email.toLowerCase()}`] : []], "keysOf");
async function contactDetail(ctx, key) {
  const c = await findContact(ctx, key);
  const keys = keysOf(c);
  const ph = keys.map(() => "?").join(",");
  const timeline = [];
  if (c.seller) {
    for (const d of await all(ctx.env, "SELECT id, item_title, item_price, status, created_at FROM deals WHERE seller_id = ? ORDER BY id DESC LIMIT 30", c.seller.id)) {
      timeline.push({ at: d.created_at, kind: "link", text: `Link: ${d.item_title} (${formatNaira(d.item_price)}), ${d.status}`, href: null });
    }
    for (const o of await all(ctx.env, "SELECT id, ref, status, amount, created_at, paid_at FROM orders WHERE seller_id = ? AND paid_at IS NOT NULL ORDER BY id DESC LIMIT 30", c.seller.id)) {
      timeline.push({ at: o.paid_at, kind: "sale", text: `Sold: order ${o.ref}, ${formatNaira(o.amount)}, ${o.status}`, order_id: o.id });
    }
  }
  if (c.phone) {
    for (const o of await all(ctx.env, "SELECT id, ref, status, amount, created_at FROM orders WHERE buyer_phone = ? AND status != 'cancelled' ORDER BY id DESC LIMIT 30", c.phone)) {
      timeline.push({ at: o.created_at, kind: "purchase", text: `Bought: order ${o.ref}, ${formatNaira(o.amount)}, ${o.status}`, order_id: o.id });
    }
    for (const d of await all(ctx.env, `SELECT d.id, d.category, d.status, d.created_at, o.ref, o.id AS order_id FROM disputes d JOIN orders o ON o.id = d.order_id
        WHERE o.buyer_phone = ? ${c.seller ? "OR o.seller_id = ?" : ""} ORDER BY d.id DESC LIMIT 20`, c.phone, ...c.seller ? [c.seller.id] : [])) {
      timeline.push({ at: d.created_at, kind: "dispute", text: `Dispute on ${d.ref}: ${d.category}, ${d.status}`, order_id: d.order_id });
    }
  }
  const msgWhere = [c.phone ? "to_phone = ?" : null, c.email ? "LOWER(to_email) = ?" : null].filter(Boolean).join(" OR ");
  if (msgWhere) {
    for (const m of await all(
      ctx.env,
      `SELECT id, event, sms, email_subject, to_phone, to_email, status, created_at FROM outbox WHERE ${msgWhere} ORDER BY id DESC LIMIT 40`,
      ...c.phone ? [c.phone] : [],
      ...c.email ? [c.email.toLowerCase()] : []
    )) {
      timeline.push({ at: m.created_at, kind: "message", text: `${m.to_email && !m.to_phone ? "Email" : m.to_email ? "SMS + email" : "SMS"} (${m.event}, ${m.status}): ${m.email_subject || String(m.sms || "").slice(0, 140)}` });
    }
  }
  for (const a of await all(ctx.env, `SELECT * FROM crm_activity WHERE contact_key IN (${ph}) ORDER BY id DESC LIMIT 100`, ...keys)) {
    timeline.push({ at: a.created_at, kind: a.kind, text: a.body, author: a.author, id: a.id });
  }
  timeline.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const followUps = await all(ctx.env, `SELECT t.id, t.title, t.status, t.due_at, t.priority, s.name AS assignee_name FROM tasks t LEFT JOIN staff s ON s.id = t.assigned_to
    WHERE t.contact_key IN (${ph}) ORDER BY t.status = 'done', COALESCE(t.due_at, '9999')`, ...keys);
  const { opt_out_who, ...contact } = c;
  return { contact, timeline: timeline.slice(0, 150), follow_ups: followUps.map((f) => ({ ...f, overdue: Boolean(f.due_at && f.status !== "done" && new Date(f.due_at) < ctx.now()) })) };
}
__name(contactDetail, "contactDetail");
var log = /* @__PURE__ */ __name((ctx, key, kind, body, author, refId = null) => insert(ctx.env, "crm_activity", { contact_key: key, kind, body, author, ref_id: refId, created_at: iso(ctx.now()) }), "log");
async function addNote2(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  await log(ctx, c.key, "note", requireLength(input.body, "Note", 2, 2e3), who.actor);
  return contactDetail(ctx, c.key);
}
__name(addNote2, "addNote");
async function setTags(ctx, key, input) {
  const c = await findContact(ctx, key);
  const list2 = (Array.isArray(input.tags) ? input.tags : String(input.tags || "").split(",")).map((t) => str(t).replace(/\s+/g, " ").slice(0, 30)).filter((t) => t.length >= 2);
  const tags = [...new Set(list2)].slice(0, 12);
  const keys = keysOf(c);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`DELETE FROM crm_tags WHERE contact_key IN (${keys.map(() => "?").join(",")})`).bind(...keys),
    ...tags.map((tag) => insertStmt(ctx.env, "crm_tags", { contact_key: c.key, tag, created_at: iso(ctx.now()) }))
  ]);
  return contactDetail(ctx, c.key);
}
__name(setTags, "setTags");
async function addFollowUp(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  const title = requireLength(input.title, "Follow-up", 3, 160);
  const details = `Contact: ${c.name || c.phone || c.email}${c.seller ? ` (${c.seller.business_name})` : ""}${c.phone ? ` \xB7 ${c.phone}` : ""}${c.email ? ` \xB7 ${c.email}` : ""}${input.details ? `
${str(input.details).slice(0, 2e3)}` : ""}`;
  let id;
  if (input.assigned_to) {
    id = (await createTask(ctx, { ...input, title, details })).id;
  } else {
    const due = str(input.due_date) ? /* @__PURE__ */ new Date(`${str(input.due_date)}T18:00:00+01:00`) : null;
    if (due && Number.isNaN(due.getTime())) throw new UserError("Choose a valid due date.");
    const now = iso(ctx.now());
    id = await insert(ctx.env, "tasks", {
      title,
      details,
      kind: "general",
      assigned_to: null,
      priority: input.priority === "high" ? "high" : "normal",
      status: "todo",
      due_at: due ? iso(due) : null,
      created_at: now,
      updated_at: now
    });
  }
  await run(ctx.env, "UPDATE tasks SET contact_key = ? WHERE id = ?", c.key, id);
  await log(ctx, c.key, "follow_up", `Follow-up: ${title}${input.due_date ? ` (due ${str(input.due_date)})` : ""}`, who.actor, id);
  return contactDetail(ctx, c.key);
}
__name(addFollowUp, "addFollowUp");
async function completeFollowUp(ctx, key, taskId, who) {
  const c = await findContact(ctx, key);
  const res = await run(
    ctx.env,
    "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ? AND contact_key IN (" + keysOf(c).map(() => "?").join(",") + ") AND status != 'done'",
    iso(ctx.now()),
    iso(ctx.now()),
    Number(taskId),
    ...keysOf(c)
  );
  if (res.meta.changes !== 1) throw new UserError("That follow-up is already done.", 409);
  await log(ctx, c.key, "follow_up", "Follow-up done", who.actor, Number(taskId));
  return contactDetail(ctx, c.key);
}
__name(completeFollowUp, "completeFollowUp");
function writtenEmail(ctx, { subject, body, firstName: fn, optOut: optOut2 }) {
  const text = String(body).replace(/\{first_name\}/g, fn || "there");
  const html2 = emailLayout(ctx, {
    preheader: text.slice(0, 110),
    heading: String(subject).replace(/\{first_name\}/g, fn || "there"),
    body: textToHtml(text, { note: !optOut2 }),
    footer: optOut2 ? `You\u2019re getting this because you agreed to TrustGap news and offers. <a href="${esc(optOut2)}" style="color:#4A5878">Stop these emails</a>.` : "A message from the TrustGap team."
  });
  return { text: optOut2 ? `${text}

Don\u2019t want these? Stop them here: ${optOut2}` : text, html: html2 };
}
__name(writtenEmail, "writtenEmail");
async function emailContact(ctx, key, input, who) {
  const c = await findContact(ctx, key);
  if (!c.email) throw new UserError("This contact has no email address.");
  const subject = requireLength(input.subject, "Subject", 3, 120);
  const body = requireLength(input.body, "Message", 5, 5e3);
  const mail = writtenEmail(ctx, { subject, body, firstName: firstName(c.name) });
  const id = await ctx.notify.send({ event: "crm_email", email: c.email, sms: mail.text, emailSubject: subject, emailHtml: mail.html });
  await log(ctx, c.key, "email", `Email sent: \u201C${subject}\u201D`, who.actor, id);
  const row = await first(ctx.env, "SELECT status, last_error FROM outbox WHERE id = ?", id);
  return { ...await contactDetail(ctx, c.key), sent: row };
}
__name(emailContact, "emailContact");
async function groupFor(ctx, input) {
  const list2 = filterContacts(await allContacts(ctx), input.filter || {});
  return list2.filter((c) => c.marketing_ok && c.email);
}
__name(groupFor, "groupFor");
async function previewGroupEmail(ctx, input) {
  const all_ = filterContacts(await allContacts(ctx), input.filter || {});
  const to = all_.filter((c) => c.marketing_ok && c.email);
  return {
    matching: all_.length,
    will_receive: to.length,
    skipped_no_consent: all_.filter((c) => !c.marketing_ok).length,
    skipped_no_email: all_.filter((c) => c.marketing_ok && !c.email).length,
    sample: to.slice(0, 5).map((c) => ({ name: c.name, email: c.email })),
    email_ready: Boolean(ctx.env.RESEND_API_KEY || ctx.env.MAKE_WEBHOOK_URL)
  };
}
__name(previewGroupEmail, "previewGroupEmail");
async function sendGroupEmail(ctx, input, who) {
  if (input.confirm !== true) throw new UserError("Confirm the send first.");
  const subject = requireLength(input.subject, "Subject", 3, 120);
  const body = requireLength(input.body, "Message", 5, 5e3);
  const to = await groupFor(ctx, input);
  if (!to.length) throw new UserError("No one in this group has agreed to news and offers by email.");
  const now = iso(ctx.now());
  const id = await insert(ctx.env, "announcements", {
    kind: "marketing",
    audiences: JSON.stringify(["crm"]),
    channels: JSON.stringify(["email"]),
    title: subject,
    body,
    created_by: who.actor,
    created_at: now,
    ends_at: now,
    recipients: to.length,
    segment: JSON.stringify(input.filter || {})
  });
  const rows = [];
  for (const c of to) {
    const optOut2 = c.opt_out_who ? await optOutUrl(ctx, c.opt_out_who) : null;
    const mail = writtenEmail(ctx, { subject, body, firstName: firstName(c.name), optOut: optOut2 });
    rows.push(insertStmt(ctx.env, "outbox", {
      event: "crm_group_email",
      announcement_id: id,
      to_email: c.email,
      sms: mail.text,
      email_subject: subject.replace(/\{first_name\}/g, firstName(c.name) || "there"),
      email_body: mail.text,
      email_html: mail.html,
      status: "queued",
      created_at: now
    }));
    rows.push(insertStmt(ctx.env, "crm_activity", { contact_key: c.key, kind: "campaign", body: `Group email: \u201C${subject}\u201D`, author: who.actor, ref_id: id, created_at: now }));
  }
  for (let i = 0; i < rows.length; i += 50) await ctx.env.DB.batch(rows.slice(i, i + 50));
  ctx.waitUntil(sendQueued(ctx));
  return { id, queued: to.length };
}
__name(sendGroupEmail, "sendGroupEmail");
async function crmDashboard(ctx) {
  const list2 = await allContacts(ctx);
  const now = ctx.now();
  const week = new Date(now.getTime() - 7 * DAY2).toISOString();
  const month = new Date(now.getTime() - 30 * DAY2).toISOString();
  const stages = Object.fromEntries(Object.keys(STAGES).map((s) => [s, 0]));
  for (const c of list2) if (c.seller) stages[c.seller.stage]++;
  const sales = await first(ctx.env, `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS value FROM orders o WHERE ${SOLD} AND o.status != 'refunded' AND o.paid_at >= ?`, month);
  const due = await first(ctx.env, `SELECT SUM(CASE WHEN due_at < ? THEN 1 ELSE 0 END) AS overdue, SUM(CASE WHEN due_at >= ? AND due_at < ? THEN 1 ELSE 0 END) AS today, COUNT(*) AS open
    FROM tasks WHERE contact_key IS NOT NULL AND status != 'done'`, iso(now), iso(now), new Date(now.getTime() + DAY2).toISOString());
  const recent = await all(ctx.env, "SELECT contact_key, kind, body, author, created_at FROM crm_activity ORDER BY id DESC LIMIT 12");
  const names = new Map(list2.map((c) => [c.key, c.name || c.phone || c.email]));
  return {
    contacts: list2.length,
    by_type: Object.fromEntries(Object.keys(TYPES).map((t) => [t, list2.filter((c) => c.types.includes(t)).length])),
    new_this_week: list2.filter((c) => c.created_at && c.created_at >= week).length,
    marketing_ok: list2.filter((c) => c.marketing_ok).length,
    stages,
    stage_labels: STAGES,
    stage_help: STAGE_HELP,
    sales_30d: { orders: sales.n, value: sales.value },
    follow_ups: { open: due.open || 0, overdue: due.overdue || 0, today: due.today || 0 },
    recent: recent.map((a) => ({ ...a, name: names.get(a.contact_key) || a.contact_key }))
  };
}
__name(crmDashboard, "crmDashboard");
async function sellerPipeline(ctx) {
  const sellers = (await allContacts(ctx)).filter((c) => c.seller);
  const columns = Object.entries(STAGES).map(([stage, label]) => ({
    stage,
    label,
    help: STAGE_HELP[stage],
    sellers: sellers.filter((c) => c.seller.stage === stage).sort(SORTS.recent).map((c) => ({
      key: c.key,
      name: c.name,
      business_name: c.seller.business_name,
      phone: c.phone,
      sales: c.seller.sales,
      sales_value: c.seller.sales_value,
      last_sale_at: c.seller.last_sale_at,
      last_activity_at: c.last_activity_at,
      tags: c.tags,
      suspended: c.seller.suspended,
      follow_ups: c.follow_ups || null
    }))
  }));
  return { columns };
}
__name(sellerPipeline, "sellerPipeline");

// src/routes/admin.js
init_db();
init_http();
init_crypto();

// src/core/access.js
init_db();
init_http();
async function whoIs(ctx, request) {
  const session2 = await authenticate(ctx, request);
  if (!session2) return null;
  if (session2.is_admin) return { role: "admin", name: "Admin", actor: "admin" };
  if (!session2.staff_id) return null;
  const s = await first(ctx.env, "SELECT * FROM staff WHERE id = ? AND disabled_at IS NULL", session2.staff_id);
  if (!s || s.role !== "cr_admin" || s.must_change_password) return null;
  return { role: "cr_admin", name: s.name, staff: s, actor: `team:${s.name}` };
}
__name(whoIs, "whoIs");
async function requireAccess(ctx, request, { cr = false } = {}) {
  const who = await whoIs(ctx, request);
  if (!who) throw new UserError("Admin login required.", 401);
  if (who.role !== "admin" && !cr) throw new UserError("Only the admin can do this.", 403);
  return who;
}
__name(requireAccess, "requireAccess");

// src/routes/admin.js
init_common();

// src/core/jobs.js
init_db();
init_common();
async function runJobs(ctx) {
  const now = iso(ctx.now());
  const result = { expired: 0, cancelled: 0, released: 0, notShipped: 0, couriersChecked: 0, transfersSent: 0, transfersChecked: 0, resent: 0 };
  result.expired = (await run(ctx.env, "UPDATE deals SET status = 'expired' WHERE status = 'open' AND expires_at <= ?", now)).meta.changes;
  const photoCutoff = iso(new Date(ctx.now().getTime() - 30 * 24 * 36e5));
  result.photosDeleted = (await run(ctx.env, `DELETE FROM deal_photos WHERE deal_id IN (
    SELECT d.id FROM deals d WHERE d.status IN ('expired', 'cancelled', 'replaced') AND d.created_at <= ?
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.deal_id = d.id AND o.status NOT IN ('awaiting_payment', 'cancelled')))`, photoCutoff)).meta.changes;
  const staleBefore = iso(new Date(ctx.now().getTime() - ctx.config.paymentTimeoutMinutes * 2 * 6e4));
  for (const o of await all(ctx.env, `SELECT * FROM orders o WHERE status = 'awaiting_payment' AND created_at <= ? AND payment_review IS NULL
      AND NOT EXISTS (SELECT 1 FROM transfer_accounts a WHERE a.order_id = o.id AND a.status = 'open' AND a.expires_at > ?) LIMIT 50`, staleBefore, now)) {
    let fresh = await confirmPayment(ctx, o.tx_ref, "system");
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' AND tx_ref != ?", o.id, o.tx_ref)) {
      fresh = await confirmPayment(ctx, a.tx_ref, "system") || fresh;
    }
    if (fresh.status === "awaiting_payment" && !fresh.payment_review && await transition(ctx, o.id, ["awaiting_payment"], { status: "cancelled", closed_at: now })) {
      await logEvent(ctx, o.id, "system", "checkout_abandoned");
      result.cancelled++;
    }
  }
  result.transferAccountsChecked = await sweepTransferAccounts(ctx, confirmPayment);
  if (ctx.payments.cancelUnpaid) {
    const t = ctx.now().getTime();
    for (const o of await all(ctx.env, `SELECT * FROM orders WHERE status = 'cancelled' AND escrow_txn_id IS NOT NULL AND paid_at IS NULL
        AND closed_at <= ? AND closed_at > ? LIMIT 20`, iso(new Date(t - 3 * 36e5)), iso(new Date(t - 27 * 36e5)))) {
      if (await ctx.payments.cancelUnpaid(o)) await logEvent(ctx, o.id, "system", "escrowpay_cancelled");
    }
  }
  result.debtPaymentsChecked = await sweepDebtPayments(ctx);
  result.announcementsSent = await sendQueued(ctx);
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'delivered' AND inspection_ends_at <= ? LIMIT 50", now)) {
    if (await releaseToSeller(ctx, o, "auto_released")) result.released++;
  }
  const overdueSince = iso(new Date(ctx.now().getTime() - ctx.config.deliveryOverdueDays * 864e5));
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'shipping' AND COALESCE(dispatched_at, ship_by) <= ? LIMIT 50", overdueSince)) {
    try {
      await openDispute(ctx, o, { by: "system", category: "not_delivered", description: `Delivery wasn\u2019t confirmed within ${ctx.config.deliveryOverdueDays} days of dispatch.` });
      result.deliveryOverdue = (result.deliveryOverdue || 0) + 1;
    } catch (err) {
      console.error("overdue delivery", o.ref, err.message);
    }
  }
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'paid' AND ship_by <= ? LIMIT 50", now)) {
    await openDispute(ctx, o, { by: "system", category: "not_shipped", description: "The seller did not book pickup within the agreed time." });
    result.notShipped++;
  }
  for (const o of await all(ctx.env, `SELECT * FROM orders o WHERE o.courier = ? AND o.delivery_ref IS NOT NULL AND (o.status = 'shipping'
      OR (o.status = 'disputed' AND EXISTS (SELECT 1 FROM returns r WHERE r.order_id = o.id AND r.kind = 'door' AND r.status = 'with_rider'))) LIMIT 30`, ctx.logistics.name)) {
    try {
      if (await syncCourierStatus(ctx, o)) result.couriersChecked++;
    } catch (err) {
      console.error("courier status check failed", o.ref, err.message);
    }
  }
  for (const ret of await all(ctx.env, "SELECT * FROM returns WHERE kind = 'pickup' AND courier = ? AND delivery_ref IS NOT NULL AND status IN ('booked', 'picked_up', 'out_for_delivery', 'attempt_failed') LIMIT 30", ctx.logistics.name)) {
    try {
      if (await syncReturnStatus(ctx, ret)) result.couriersChecked++;
    } catch (err) {
      console.error("return status check failed", ret.id, err.message);
    }
  }
  for (const l of await all(
    ctx.env,
    `SELECT id FROM ledger WHERE kind IN ('seller_payout', 'buyer_refund') AND status IN ('pending', 'unknown', 'failed')
     AND (not_before IS NULL OR not_before <= ?) LIMIT 50`,
    now
  )) {
    await sendTransfer(ctx, l.id);
    result.transfersSent++;
  }
  const checkBefore = iso(new Date(ctx.now().getTime() - 30 * 6e4));
  for (const l of await all(ctx.env, "SELECT transfer_ref, provider_ref FROM ledger WHERE status = 'submitted' AND created_at <= ? LIMIT 50", checkBefore)) {
    await settleTransfer(ctx, { reference: l.transfer_ref, providerRef: l.provider_ref });
    result.transfersChecked++;
  }
  for (const m of await all(ctx.env, "SELECT id FROM outbox WHERE status = 'failed' AND attempts < 5 LIMIT 50")) {
    await deliver(ctx, m.id);
    result.resent++;
  }
  await clearOldLimits(ctx);
  const dayAgo = iso(new Date(ctx.now().getTime() - 864e5));
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    ctx.env.DB.prepare("DELETE FROM otps WHERE created_at < ?").bind(dayAgo)
  ]);
  return result;
}
__name(runJobs, "runJobs");

// src/core/suspension.js
init_db();
init_common();
async function suspendSeller(ctx, sellerId, { reason, by = "admin" }) {
  const seller = await getSeller(ctx, sellerId);
  if (!seller) throw new UserError("Seller not found.", 404);
  if (seller.suspended_at) throw new UserError("This seller is already suspended.");
  const why = str(reason).slice(0, 500);
  if (why.length < 5) throw new UserError("Give a reason for the suspension (it\u2019s sent to the seller).");
  const now = iso(ctx.now());
  await update(ctx.env, "sellers", seller.id, { suspended_at: now, suspend_reason: why, suspended_by: by });
  await insert(ctx.env, "seller_actions", { seller_id: seller.id, action: "suspended", reason: why, actor: by, created_at: now });
  await run(ctx.env, `UPDATE ledger SET status = 'held' WHERE kind = 'seller_payout' AND status IN ('pending', 'failed')
    AND order_id IN (SELECT id FROM orders WHERE seller_id = ?)`, seller.id);
  await ctx.notify.send({
    event: "seller_suspended",
    phone: seller.phone,
    email: seller.email,
    emailSubject: "Your TrustGap account is suspended",
    sms: `TrustGap: your seller account is suspended. Reason: ${why}. Your links can't take new payments and payouts are on hold. Please still send items buyers have already paid for. Contact TrustGap support.`
  });
}
__name(suspendSeller, "suspendSeller");
async function unsuspendSeller(ctx, sellerId, { reason = "", by = "admin" } = {}) {
  const seller = await getSeller(ctx, sellerId);
  if (!seller) throw new UserError("Seller not found.", 404);
  if (!seller.suspended_at) throw new UserError("This seller isn\u2019t suspended.");
  const now = iso(ctx.now());
  await update(ctx.env, "sellers", seller.id, { suspended_at: null, suspend_reason: null, suspended_by: null });
  await insert(ctx.env, "seller_actions", { seller_id: seller.id, action: "unsuspended", reason: str(reason).slice(0, 500) || null, actor: by, created_at: now });
  const held = await all(ctx.env, `SELECT id FROM ledger WHERE kind = 'seller_payout' AND status = 'held'
    AND order_id IN (SELECT id FROM orders WHERE seller_id = ?)`, seller.id);
  await run(ctx.env, `UPDATE ledger SET status = 'pending' WHERE kind = 'seller_payout' AND status = 'held'
    AND order_id IN (SELECT id FROM orders WHERE seller_id = ?)`, seller.id);
  for (const l of held) await sendTransfer(ctx, l.id);
  await ctx.notify.send({
    event: "seller_unsuspended",
    phone: seller.phone,
    email: seller.email,
    emailSubject: "Your TrustGap account is active again",
    sms: `TrustGap: your seller account is active again. Your links work and held payouts are on their way.`
  });
  return { released: held.length };
}
__name(unsuspendSeller, "unsuspendSeller");
var sellerHistory = /* @__PURE__ */ __name((ctx, sellerId) => all(ctx.env, "SELECT action, reason, actor, created_at FROM seller_actions WHERE seller_id = ? ORDER BY id DESC", sellerId), "sellerHistory");

// src/lib/settings-check.js
function settingsCheck(ctx) {
  const { env, config } = ctx;
  const out = [];
  const add = /* @__PURE__ */ __name((level, text) => out.push({ level, text }), "add");
  const live = !config.testMode;
  if (ctx.payments.blocked) add("danger", `Payments are switched off: ${ctx.payments.blocked}`);
  if (ctx.identity.blocked) add("danger", ctx.identity.blocked);
  const key = String(env.FLW_SECRET_KEY || "").trim();
  if (config.testMode && ctx.payments.name === "flutterwave" && key.startsWith("FLWSECK-") && !key.startsWith("FLWSECK_TEST")) {
    add("danger", "A live Flutterwave key is in use while TEST_MODE is true: pages say \u201Cno real money moves\u201D, but it does. Set TEST_MODE = false, or use your test key.");
  }
  if (ctx.payments.name === "mock" && ctx.logistics.live) add("warn", "Fez is live (FEZ_API_BASE has no \u201Csandbox\u201D) while payments are simulated. Delivery prices are real; courier bookings are refused so no real rider is sent for a test order.");
  if (ctx.payments.name === "flutterwave" && !env.FLW_WEBHOOK_HASH) add("warn", "FLW_WEBHOOK_HASH isn\u2019t set, so Flutterwave\u2019s payment notifications are ignored (payments are still checked on return and by the timers).");
  if (ctx.payments.name === "escrowpay") {
    if (config.testMode && !ctx.payments.isTest && !ctx.payments.blocked) add("danger", "A live EscrowPay key is in use while TEST_MODE is true: pages say \u201Cno real money moves\u201D, but it does. Set TEST_MODE = false, or use your test key (sk_test_\u2026).");
    if (!env.ESCROWPAY_WEBHOOK_SECRET) add("warn", "ESCROWPAY_WEBHOOK_SECRET isn\u2019t set, so EscrowPay\u2019s notifications are refused (payments, payouts and refunds are still checked by the timers every 5 minutes). Copy the signing secret from the EscrowPay dashboard \u2192 Webhooks.");
    if (env.PROCESSING_CAP_NAIRA && Number(env.PROCESSING_CAP_NAIRA) > 0) add("warn", `PROCESSING_CAP_NAIRA is ${env.PROCESSING_CAP_NAIRA}: that was Flutterwave\u2019s cap. EscrowPay has no cap, so delete it, or the processing line shown to customers can be less than EscrowPay charges.`);
    if (env.PAYOUT_FEE_NAIRA && Number(env.PAYOUT_FEE_NAIRA) < 220) add("warn", `PAYOUT_FEE_NAIRA is ${env.PAYOUT_FEE_NAIRA}: that was Flutterwave\u2019s transfer fee. EscrowPay charges \u20A6150 per transaction plus \u20A670 per payout, so delete it (default 220).`);
    if (env.SETTLEMENT_HOURS && Number(env.SETTLEMENT_HOURS) > 0) add("warn", `SETTLEMENT_HOURS is ${env.SETTLEMENT_HOURS}: that was Flutterwave\u2019s next-day settlement. EscrowPay holds the money at the bank already, so delete it (or set 0) and sellers are paid as soon as the buyer accepts.`);
    if (env.PROCESSING_PERCENT && Number(env.PROCESSING_PERCENT) < 1.5) add("warn", `PROCESSING_PERCENT is ${env.PROCESSING_PERCENT}, below EscrowPay\u2019s 1.5%. Delete it to use 1.5.`);
  }
  if (String(env.RESEND_API_KEY || "").trim()) {
    const from = String(env.EMAIL_FROM || "").trim();
    if (!from) add("warn", "RESEND_API_KEY is set but EMAIL_FROM isn\u2019t, so emails come from onboarding@resend.dev and Resend only delivers them to your own Resend sign-in address. Verify your domain in Resend, then set EMAIL_FROM, e.g. TrustGap <hello@your-domain>.");
    else if (/resend\.dev/i.test(from)) add("warn", `EMAIL_FROM is ${from}: Resend only delivers that to your own Resend sign-in address. Verify your domain in Resend and use an address on it.`);
  }
  if (live) {
    if (String(env.APP_SECRET || "").length < 32) add("danger", "APP_SECRET is shorter than 32 characters. Use a long random value.");
    if (String(config.adminPassword || "").length < 12) add("danger", "ADMIN_PASSWORD is missing or shorter than 12 characters.");
    for (const [k, v] of [["SITE_URL", config.siteUrl], ["API_URL", config.apiUrl]]) {
      if (!/^https:\/\//.test(v) || /localhost|127\.0\.0\.1/.test(v)) add("danger", `${k} is \u201C${v}\u201D: it must be your real https:// address.`);
    }
    if (ctx.logistics.name === "manual") add("warn", "Deliveries use your own riders (LOGISTICS_PROVIDER = manual). Fine for the pilot; switch to fez when ready.");
    if (!env.MAKE_WEBHOOK_URL && !env.KUDISMS_API_KEY) add("warn", "Neither KUDISMS_API_KEY nor MAKE_WEBHOOK_URL is set, so no SMS are sent.");
    if (!env.MAKE_WEBHOOK_URL && !env.RESEND_API_KEY) add("warn", "Neither RESEND_API_KEY nor MAKE_WEBHOOK_URL is set, so no emails are sent.");
  }
  if (env.FEE_CAP_NAIRA && Number(env.FEE_CAP_NAIRA) < 15e3) add("warn", `FEE_CAP_NAIRA is set to ${env.FEE_CAP_NAIRA}, so the TrustGap fee stops there instead of the new \u20A615,000. Delete it (or set 15000) under Settings \u2192 Variables.`);
  if (env.MAX_DEAL_NAIRA && Number(env.MAX_DEAL_NAIRA) < 1e6) add("warn", `MAX_DEAL_NAIRA is set to ${env.MAX_DEAL_NAIRA}, below the new \u20A61,000,000. Delete it (or set 1000000) under Settings \u2192 Variables.`);
  if (!config.adminAlertPhone) add("warn", "ADMIN_ALERT_PHONE isn\u2019t set, so the admin login is a password only. Set it to your phone number and the admin login will also need a code texted to you.");
  else if (String(env.ADMIN_RECOVERY_CODE || "").trim().length < 12) add("warn", "Add a secret ADMIN_RECOVERY_CODE (at least 12 characters, kept somewhere safe offline). It lets you log in to admin if the SMS code can\u2019t reach you.");
  if (config.payByTransfer && !config.adminAlertPhone) add("warn", "Pay by bank transfer is on but ADMIN_ALERT_PHONE isn\u2019t set, so you won\u2019t get an SMS when a buyer sends the wrong amount. Check Admin \u2192 Orders \u2192 payments to check, or set ADMIN_ALERT_PHONE.");
  if (env.KUDISMS_API_KEY && !String(env.KUDISMS_SENDER_ID || "").trim()) add("warn", "KUDISMS_SENDER_ID isn\u2019t set, so SMS use the sender ID \u201CTrustGap\u201D. Set it to your approved sender ID.");
  if (!env.LEADS_WEBHOOK_URL) add("warn", "LEADS_WEBHOOK_URL isn\u2019t set, so survey and early-access answers aren\u2019t forwarded to your Google Sheet.");
  return out;
}
__name(settingsCheck, "settingsCheck");

// src/providers/sheets.js
init_db();
var naira = /* @__PURE__ */ __name((kobo) => kobo == null ? "" : kobo / 100, "naira");
var ROW_LIMIT = 5e3;
var TABS = {
  Orders: {
    sql: `SELECT o.*, d.item_title, d.condition_confirmed_at, s.business_name
          FROM orders o JOIN deals d ON d.id = o.deal_id JOIN sellers s ON s.id = o.seller_id
          WHERE o.status != 'cancelled' ORDER BY o.id DESC LIMIT ${ROW_LIMIT}`,
    header: [
      "Ref",
      "Status",
      "Item",
      "Seller",
      "Buyer",
      "Buyer phone",
      "Delivery state",
      "Paid (\u20A6)",
      "Seller gets (\u20A6)",
      "Delivery",
      "Paid at",
      "Delivered at",
      "Closed at",
      "Created at",
      "Seller confirmed condition at",
      "Buyer accepted change-of-mind notice at",
      "Buyer accepted Terms of Service at"
    ],
    row: /* @__PURE__ */ __name((o) => [
      o.ref,
      o.status,
      o.item_title,
      o.business_name,
      o.buyer_name,
      o.buyer_phone,
      o.delivery_state || "",
      naira(o.amount),
      naira(o.seller_payout),
      o.delivery_status,
      o.paid_at,
      o.delivered_at,
      o.closed_at,
      o.created_at,
      o.condition_confirmed_at || "",
      o.buyer_ack_at || "",
      o.buyer_terms_accepted_at || ""
    ], "row")
  },
  Sellers: {
    sql: `SELECT * FROM sellers ORDER BY id DESC LIMIT ${ROW_LIMIT}`,
    header: ["ID", "Business", "Full name", "Phone", "Email", "Phone verified", "ID verified", "Payout bank", "Owes (\u20A6)", "Suspended", "Joined", "News & offers opt-in", "Accepted Terms of Service at", "Terms version", "Suspension reason"],
    row: /* @__PURE__ */ __name((s) => [
      s.id,
      s.business_name,
      s.full_name,
      s.phone,
      s.email,
      s.phone_verified_at ? "yes" : "no",
      s.identity_verified_at ? "yes" : "no",
      s.payout_bank_name || "",
      naira(s.amount_owed),
      s.suspended_at ? "yes" : "",
      s.created_at,
      s.marketing_opt_in_at || "",
      s.terms_accepted_at || "",
      s.terms_version || "",
      s.suspended_at ? s.suspend_reason || "" : ""
    ], "row")
  },
  // Sellers and buyers who ticked "send me TrustGap news and offers". Only these may get newsletters
  // and promotions. One row per buyer phone number (their latest order).
  "Marketing contacts": {
    sql: `SELECT 'seller' AS role, full_name AS name, business_name, phone, email, marketing_opt_in_at AS opted_in_at, 'seller sign-up' AS source
            FROM sellers WHERE marketing_opt_in_at IS NOT NULL
          UNION ALL
          SELECT 'buyer', o.buyer_name, '', o.buyer_phone, o.buyer_email, o.buyer_marketing_opt_in_at, 'order ' || o.ref
            FROM orders o WHERE o.buyer_marketing_opt_in_at IS NOT NULL AND o.status NOT IN ('awaiting_payment', 'cancelled')
              AND o.id = (SELECT MAX(id) FROM orders o2 WHERE o2.buyer_phone = o.buyer_phone AND o2.buyer_marketing_opt_in_at IS NOT NULL
                          AND o2.status NOT IN ('awaiting_payment', 'cancelled'))
          ORDER BY opted_in_at DESC LIMIT ${ROW_LIMIT}`,
    header: ["Role", "Name", "Business", "Phone", "Email", "Opted in at", "Source"],
    row: /* @__PURE__ */ __name((c) => [c.role, c.name, c.business_name || "", c.phone, c.email || "", c.opted_in_at, c.source], "row")
  },
  // Newsletter sign-ups from the "Is it safe?" pages. Kept separate from "Marketing contacts" so each list
  // can be checked on its own. Unsubscribed people are left out.
  "Newsletter subscribers": {
    sql: `SELECT name, phone, email, role, source, lang, consent_at, created_at
            FROM newsletter_subscribers WHERE unsubscribed_at IS NULL
            ORDER BY id DESC LIMIT ${ROW_LIMIT}`,
    header: ["Name", "Phone", "Email", "Role", "Source", "Language", "Consented at", "Joined"],
    row: /* @__PURE__ */ __name((n) => [n.name, n.phone, n.email, n.role, n.source || "", n.lang || "", n.consent_at, n.created_at], "row")
  },
  Returns: {
    sql: `SELECT r.*, o.ref FROM returns r JOIN orders o ON o.id = r.order_id ORDER BY r.id DESC LIMIT ${ROW_LIMIT}`,
    header: ["Order", "Kind", "Status", "Courier", "Courier ref", "Cost (\u20A6)", "Hand-over deadline", "Received at", "Confirmed by", "Started"],
    row: /* @__PURE__ */ __name((r) => [
      r.ref,
      r.kind === "door" ? "refused at door" : "collected from buyer",
      r.status,
      r.courier || "",
      r.delivery_ref || "",
      naira(r.cost),
      r.deadline_at || "",
      r.received_at || "",
      r.received_by || "",
      r.created_at
    ], "row")
  },
  "Debt payments": {
    sql: `SELECT p.*, s.business_name FROM debt_payments p JOIN sellers s ON s.id = p.seller_id ORDER BY p.id DESC LIMIT ${ROW_LIMIT}`,
    header: ["ID", "Seller", "Amount (\u20A6)", "Status", "Provider ref", "Started", "Paid at"],
    row: /* @__PURE__ */ __name((p2) => [p2.id, p2.business_name, naira(p2.amount), p2.status, p2.provider_tx_id || "", p2.created_at, p2.paid_at || ""], "row")
  },
  Disputes: {
    sql: `SELECT x.*, o.ref FROM disputes x JOIN orders o ON o.id = x.order_id ORDER BY x.id DESC LIMIT ${ROW_LIMIT}`,
    header: ["ID", "Order", "Status", "Category", "Opened by", "Description", "Decision", "Buyer refund (\u20A6)", "Seller payout (\u20A6)", "Seller charge (\u20A6)", "Opened", "Resolved"],
    row: /* @__PURE__ */ __name((x) => [
      x.id,
      x.ref,
      x.status,
      x.category,
      x.opened_by,
      x.description,
      x.resolution_note || "",
      naira(x.buyer_refund),
      naira(x.seller_payout),
      naira(x.seller_charge),
      x.created_at,
      x.resolved_at || ""
    ], "row")
  },
  Ledger: {
    sql: `SELECT l.*, o.ref FROM ledger l LEFT JOIN orders o ON o.id = l.order_id ORDER BY l.id DESC LIMIT ${ROW_LIMIT}`,
    header: ["ID", "Order", "Kind", "To", "Amount (\u20A6)", "Status", "Provider ref", "Created"],
    row: /* @__PURE__ */ __name((l) => [l.id, l.ref, l.kind, l.counterparty, naira(l.amount), l.status, l.provider_ref || "", l.created_at], "row")
  }
};
function pemToDer(pem) {
  const b64 = pem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
__name(pemToDer, "pemToDer");
var b64url2 = /* @__PURE__ */ __name((s) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), "b64url");
async function accessToken(env, now) {
  const iat = Math.floor(now.getTime() / 1e3);
  const header = b64url2(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url2(JSON.stringify({
    iss: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600
  }));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(env.GOOGLE_PRIVATE_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  const jwt = `${header}.${claims}.${b64url2(String.fromCharCode(...new Uint8Array(sig)))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${jwt}`
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("Google auth failed: " + (data.error_description || data.error || res.status));
  return data.access_token;
}
__name(accessToken, "accessToken");
var sheetsConfigured = /* @__PURE__ */ __name((env) => Boolean(env.GOOGLE_SHEET_ID && env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PRIVATE_KEY), "sheetsConfigured");
async function syncSheets(ctx) {
  const { env } = ctx;
  if (!sheetsConfigured(env)) return { skipped: "Google Sheets is not configured" };
  const token = await accessToken(env, ctx.now());
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEET_ID}`;
  const google = /* @__PURE__ */ __name(async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : void 0
    });
    const data2 = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Google Sheets ${path}: ${data2.error?.message || res.status}`);
    return data2;
  }, "google");
  const tabs = { Summary: null, ...TABS };
  const meta = await google("GET", "?fields=sheets.properties.title");
  const existing = new Set(meta.sheets.map((s) => s.properties.title));
  const missing = Object.keys(tabs).filter((t) => !existing.has(t));
  if (missing.length) {
    await google("POST", ":batchUpdate", { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) });
  }
  const held = await first(env, "SELECT COALESCE(SUM(amount), 0) t FROM orders WHERE status IN ('paid','shipping','delivered','disputed')");
  const openDisputes = await first(env, "SELECT COUNT(*) n FROM disputes WHERE status = 'open'");
  const data = [
    {
      range: "Summary!A1",
      values: [
        ["TrustGap: read-only copy. Edits here are overwritten."],
        ["Last synced", ctx.now().toISOString()],
        ["Money held for open orders (\u20A6)", naira(held.t)],
        ["Open disputes", openDisputes.n]
      ]
    }
  ];
  for (const [title, tab] of Object.entries(TABS)) {
    const rows = await all(env, tab.sql);
    data.push({ range: `'${title}'!A1`, values: [tab.header, ...rows.map(tab.row)] });
  }
  await google("POST", "/values:batchClear", { ranges: Object.keys(tabs).map((t) => `'${t}'!A:Z`) });
  await google("POST", "/values:batchUpdate", { valueInputOption: "RAW", data });
  await run(env, "INSERT INTO meta (key, value) VALUES ('sheets_synced_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", ctx.now().toISOString());
  return { synced: data.length };
}
__name(syncSheets, "syncSheets");

// src/routes/admin.js
init_common();
async function riderJob(ctx, token) {
  const data = await verifyLink(ctx.config.appSecret, token, ctx.now());
  const invalid = /* @__PURE__ */ __name(() => new UserError("This rider link is invalid or has expired.", 404), "invalid");
  if (data?.startsWith("return-")) {
    const ret = await first(ctx.env, "SELECT * FROM returns WHERE id = ?", Number(data.slice(7)));
    if (!ret) throw invalid();
    return { order: await getOrder(ctx, ret.order_id), ret };
  }
  const id = data?.startsWith("rider-") ? Number(data.slice(6)) : null;
  const order = id && await getOrder(ctx, id);
  if (!order) throw invalid();
  return { order, ret: null };
}
__name(riderJob, "riderJob");
async function riderOrder(ctx, token) {
  const { order, ret } = await riderJob(ctx, token);
  if (ret) throw new UserError("This is a return link.");
  return order;
}
__name(riderOrder, "riderOrder");
function dateRange(url, col) {
  const day = /* @__PURE__ */ __name((v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null, "day");
  const from = day(url.searchParams.get("from"));
  const to = day(url.searchParams.get("to"));
  const start = from ? (/* @__PURE__ */ new Date(`${from}T00:00:00+01:00`)).toISOString() : "0000";
  const end = to ? new Date((/* @__PURE__ */ new Date(`${to}T00:00:00+01:00`)).getTime() + 864e5).toISOString() : "9999";
  const dir = url.searchParams.get("order") === "oldest" ? "ASC" : "DESC";
  return { where: `${col} >= ? AND ${col} < ?`, args: [start, end], order: `${col} ${dir}, ${col.split(".")[0]}.id ${dir}`, from, to };
}
__name(dateRange, "dateRange");
function riderRoutes(r) {
  r.get("/api/rider/:token", async ({ ctx, params }) => {
    const { order: o, ret: returnJob } = await riderJob(ctx, params.token);
    const d = await getDeal(ctx, o.deal_id);
    const s = await getSeller(ctx, o.seller_id);
    const seller = { name: s.business_name, phone: s.phone, address: d.pickup_address };
    const buyer = { name: o.buyer_name, phone: o.buyer_phone, address: o.delivery_address, landmark: o.delivery_landmark };
    const ret = returnJob || await activeReturn(ctx, o.id);
    const doorReturn = !returnJob && ret?.kind === "door" ? await returnView(ctx, ret) : null;
    return {
      order: {
        mode: returnJob ? "return" : "delivery",
        // An open case the rider can add their account to (e.g. the buyer reported the refusal first).
        case: !returnJob && await openCase(ctx, o.id) ? { open: true, mine: (await caseView(ctx, await openCase(ctx, o.id), { viewer: "rider" })).statements.filter((x) => x.party === "rider") } : null,
        return: returnJob ? await returnView(ctx, returnJob) : doorReturn,
        ref: o.ref,
        status: o.status,
        delivery_status: o.delivery_status,
        delivery_label: returnJob ? RETURN_LABELS[returnJob.status] : DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        item_title: d.item_title,
        item_condition: d.item_condition,
        item_description: d.item_description,
        quantity: d.quantity,
        packing_note: o.packing_note,
        pickup: returnJob ? buyer : seller,
        dropoff: returnJob ? seller : buyer
      }
    };
  });
  r.post("/api/rider/:token/status", async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    if (ret) await applyReturnUpdate(ctx, ret, { status: body.status, note: body.note, actor: "rider" });
    else if (body.status === "refused" && order.status === "disputed" && await openCase(ctx, order.id)) {
      await addStatement(ctx, order, { party: "rider", body: str(body.note) || "Buyer refused the parcel at the door.", parcel: "rider" });
      return { ok: true, added_to_case: true };
    } else await applyDeliveryUpdate(ctx, order, { status: body.status, note: body.note, actor: "rider" });
    return { ok: true };
  });
  r.post("/api/rider/:token/statement", async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    if (ret) throw new UserError("Use the delivery link to add your account.");
    await addStatement(ctx, order, { party: "rider", body: body.body, parcel: body.parcel || null });
    return { ok: true };
  });
  r.post("/api/rider/:token/return-pin", async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    const job = ret || await activeReturn(ctx, order.id);
    if (!isOpenReturn(job)) throw new UserError("There is no return to confirm on this link.");
    await verifyReturnPin(ctx, job, body.pin, "rider");
    return { ok: true };
  });
  r.post("/api/rider/:token/pin", async ({ ctx, params, body }) => {
    await verifyDeliveryPin(ctx, await riderOrder(ctx, params.token), body.pin, "rider");
    return { ok: true };
  });
}
__name(riderRoutes, "riderRoutes");
var PROBLEM_STATUSES = "('failed', 'held', 'needs_attention', 'owed')";
var LEDGER_SEGMENTS = {
  in: { label: "Money in", note: "Buyer payments received", kinds: ["collected"] },
  out: { label: "Paid out", note: "Seller payouts and buyer refunds", kinds: ["seller_payout", "buyer_refund"] },
  revenue: { label: "TrustGap revenue", note: "TrustGap fees, delivery margin, dispute fees", kinds: ["platform_fee", "delivery_margin", "dispute_fee"] },
  costs: { label: "Costs", note: "Courier (delivery and returns), payment processing and identity checks", kinds: ["delivery_cost", "return_cost", "processing_fee", "id_check"] },
  giveaways: { label: "Giveaways", note: "TrustGap fees waived: free deals from referrals and early-access codes", kinds: ["fee_waived"] },
  other: { label: "Other", note: "Kept from dispute decisions, and seller debts recovered", kinds: ["platform_retained", "debt_recovered"] },
  problems: { label: "Needs attention", note: "Failed, held or owed entries", kinds: [] }
};
function adminRoutes(r) {
  r.post("/api/admin/login", ({ ctx, body }) => adminLogin(ctx, body));
  const admin = /* @__PURE__ */ __name((handler, opts = {}) => async (args) => handler({ ...args, who: await requireAccess(args.ctx, args.request, opts) }), "admin");
  r.get("/api/admin/me", admin(async ({ who }) => ({ role: who.role, name: who.name }), { cr: true }));
  r.get("/api/admin/orders", admin(async ({ ctx, url }) => {
    const status = url.searchParams.get("status") || "";
    const range = dateRange(url, "o.created_at");
    const orders = await all(
      ctx.env,
      `SELECT o.id, o.ref, o.status, o.amount, o.buyer_name, o.created_at, o.payment_review IS NOT NULL AS to_check, d.item_title, s.business_name
       FROM orders o JOIN deals d ON d.id = o.deal_id JOIN sellers s ON s.id = o.seller_id
       WHERE ((? = '' AND o.status != 'cancelled') OR o.status = ? OR (? = 'payment_review' AND o.payment_review IS NOT NULL)) AND ${range.where} ORDER BY ${range.order} LIMIT 500`,
      status,
      status,
      status,
      ...range.args
    );
    const counts = Object.fromEntries((await all(ctx.env, "SELECT status, COUNT(*) n FROM orders GROUP BY status")).map((x) => [x.status, x.n]));
    counts.payment_review = (await first(ctx.env, "SELECT COUNT(*) n FROM orders WHERE payment_review IS NOT NULL")).n;
    return { orders, counts };
  }, { cr: true }));
  r.get("/api/admin/orders/:id", admin(async ({ ctx, params, who }) => {
    const o = await getOrder(ctx, Number(params.id));
    if (!o) throw notFound("Order not found.");
    const d = await getDeal(ctx, o.deal_id);
    const s = await getSeller(ctx, o.seller_id);
    const { refund_account_enc, delivery_pin_enc, courier_code_enc, last_transition, terms_json, ...order } = o;
    return {
      order: {
        ...order,
        // Fez's delivery code, for staff helping a buyer who lost the SMS.
        courier_code: await revealCourierCode(ctx, o),
        eta: deliveryEstimate(ctx.config, ctx.now(), d, o),
        delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        track_url: trackUrl(ctx, o),
        payment_review: reviewList(o)
      },
      // Bank transfer account numbers given for this order (newest first).
      transfer_accounts: await all(ctx.env, "SELECT bank_name, account_number, account_name, amount, status, expires_at, created_at FROM transfer_accounts WHERE order_id = ? ORDER BY id DESC", o.id),
      deal: d,
      photos: await dealPhotos(ctx, d),
      seller: {
        id: s.id,
        business_name: s.business_name,
        full_name: s.full_name,
        phone: s.phone,
        email: s.email,
        payout_bank_name: s.payout_bank_name,
        // The Customer Relations Admin sees only the last 4 digits.
        payout_account_number: who.role === "admin" ? s.payout_account_number : s.payout_account_number && `\u2022\u2022\u2022\u2022${s.payout_account_number.slice(-4)}`,
        identity_verified: Boolean(s.identity_verified_at),
        amount_owed: s.amount_owed
      },
      disputes: await Promise.all((await all(ctx.env, "SELECT * FROM disputes WHERE order_id = ? ORDER BY id", o.id)).map(async (x) => ({
        ...x,
        category_label: DISPUTE_CATEGORIES[x.category] || x.category,
        photos: await evidenceDetails(ctx, x.id),
        case: await caseView(ctx, x)
      }))),
      return: await (async () => {
        const ret = await activeReturn(ctx, o.id);
        return ret && {
          ...await returnView(ctx, ret),
          courier: ret.courier,
          delivery_ref: ret.delivery_ref,
          rider_url: ret.rider_url,
          courier_status: ret.courier_status,
          pin_attempts: ret.pin_attempts,
          cost: ret.cost,
          overdue: Boolean(ret.deadline_at && ["booked", "attempt_failed"].includes(ret.status) && new Date(ret.deadline_at) < ctx.now())
        };
      })(),
      ledger: await all(ctx.env, "SELECT * FROM ledger WHERE order_id = ? ORDER BY id", o.id),
      events: await all(ctx.env, "SELECT * FROM order_events WHERE order_id = ? ORDER BY id", o.id),
      messages: await all(ctx.env, "SELECT * FROM outbox WHERE order_id = ? ORDER BY id", o.id)
    };
  }, { cr: true }));
  r.post("/api/admin/disputes/:id/resolve", admin(async ({ ctx, params, body, who }) => ({ ok: true, ...await resolveDispute(ctx, Number(params.id), body, { by: who.actor }) }), { cr: true }));
  const adminReturn = /* @__PURE__ */ __name(async (ctx, id) => {
    const ret = await first(ctx.env, "SELECT * FROM returns WHERE id = ?", Number(id));
    if (!ret) throw notFound("Return not found.");
    return ret;
  }, "adminReturn");
  r.post("/api/admin/orders/:id/payment-review", admin(async ({ ctx, params, body, who }) => {
    const by = who.role === "admin" ? "admin" : `team:${who.name || who.role}`;
    const result = await resolvePaymentReview(ctx, Number(params.id), { tx_ref: body.tx_ref, action: body.action }, by);
    await alertPaymentDecision(ctx, result.order, { by, action: body.action });
    return { order_status: result.order.status, payment_review: reviewList(result.order) };
  }, { cr: true }));
  r.post("/api/admin/returns/:id/received", admin(async ({ ctx, params }) => {
    if (!await receiveReturn(ctx, await adminReturn(ctx, params.id), "admin")) throw new UserError("This return is already closed.");
    return { ok: true };
  }, { cr: true }));
  r.post("/api/admin/orders/:id/book-return", admin(async ({ ctx, params }) => {
    const order = await getOrder(ctx, Number(params.id));
    if (!order) throw notFound("Order not found.");
    if (!["disputed", "shipping"].includes(order.status) || !order.dispatched_at) throw new UserError("A return can only be booked for a shipped order under review.");
    const ret = await bookPickupReturn(ctx, order, { parcelWithBuyer: true });
    return { ok: true, return_id: ret.id };
  }, { cr: true }));
  r.post("/api/admin/returns/:id/cancel", admin(async ({ ctx, params, body }) => {
    await cancelReturn(ctx, await adminReturn(ctx, params.id), body.note);
    return { ok: true };
  }, { cr: true }));
  r.post("/api/admin/returns/:id/sync-courier", admin(async ({ ctx, params }) => {
    const st = await syncReturnStatus(ctx, await adminReturn(ctx, params.id));
    return { status: st?.raw || "no update" };
  }, { cr: true }));
  r.get("/api/admin/disputes", admin(async ({ ctx, url }) => ({
    disputes: (await all(
      ctx.env,
      `SELECT x.*, o.ref FROM disputes x JOIN orders o ON o.id = x.order_id WHERE ${dateRange(url, "x.created_at").where}
       ORDER BY ${dateRange(url, "x.created_at").order} LIMIT 500`,
      ...dateRange(url, "x.created_at").args
    )).map((x) => ({ ...x, category_label: DISPUTE_CATEGORIES[x.category] || x.category }))
  }), { cr: true }));
  r.get("/api/admin/sellers", admin(async ({ ctx, url }) => ({
    sellers: await Promise.all((await all(
      ctx.env,
      `SELECT s.id, s.business_name, s.full_name, s.phone, s.email, s.phone_verified_at, s.payout_verified_at, s.payout_bank_name,
              s.identity_verified_at, s.id_type, s.id_last4, s.id_attempts, s.seller_type, s.verified_business_name, s.escrow_party_id IS NOT NULL AS escrow_verified, s.amount_owed, s.suspended_at, s.suspend_reason, s.suspended_by, s.deal_limit, s.created_at, s.ref_code,
              (SELECT business_name FROM sellers x WHERE x.id = s.referred_by) AS referred_by_name,
              (SELECT COUNT(*) FROM referrals r WHERE r.referrer_id = s.id) AS invited,
              (SELECT COUNT(*) FROM referrals r WHERE r.referrer_id = s.id AND r.status = 'rewarded') AS invites_active,
              (SELECT COUNT(*) FROM free_deals f LEFT JOIN deals d ON d.id = f.used_on_deal_id WHERE f.seller_id = s.id AND f.expires_at > ?
                 AND (f.used_on_deal_id IS NULL OR d.status IN ('expired', 'cancelled', 'replaced'))) AS free_deals,
              (SELECT COALESCE(SUM(l.amount), 0) FROM ledger l JOIN orders o ON o.id = l.order_id
                WHERE o.seller_id = s.id AND l.kind = 'seller_payout' AND l.status = 'held') AS held
       FROM sellers s WHERE ${dateRange(url, "s.created_at").where} ORDER BY ${dateRange(url, "s.created_at").order} LIMIT 500`,
      iso(ctx.now()),
      ...dateRange(url, "s.created_at").args
    )).map(async (s) => ({ ...s, history: await sellerHistory(ctx, s.id) }))),
    top_referrers: await topReferrers(ctx)
  }), { cr: true }));
  r.post("/api/admin/sellers/:id", admin(async ({ ctx, params, body, who }) => {
    const id = Number(params.id);
    if (body.action === "suspend") return { ok: true, ...await suspendSeller(ctx, id, { reason: body.reason, by: who.role === "admin" ? "admin" : who.name }) };
    if (who.role !== "admin") throw new UserError("Only the admin can do this. You can suspend a seller; the admin lifts it.", 403);
    if (body.action === "unsuspend") return { ok: true, ...await unsuspendSeller(ctx, id, { reason: body.reason }) };
    if (body.action === "limit") {
      if (!await getSeller(ctx, id)) throw notFound("Seller not found.");
      const limit = body.limit === "" || body.limit == null ? null : nairaToKobo(body.limit);
      if (limit !== null && (!limit || limit <= ctx.config.maxDealKobo)) throw new UserError(`Enter an amount above the normal limit of ${formatNaira(ctx.config.maxDealKobo)}, or leave it empty to go back to it.`);
      await update(ctx.env, "sellers", id, { deal_limit: limit });
      await insert(ctx.env, "seller_actions", { seller_id: id, action: "limit", reason: limit ? `Deals up to ${formatNaira(limit)}${body.reason ? ` \xB7 ${String(body.reason).slice(0, 300)}` : ""}` : "Back to the normal limit", actor: "admin", created_at: iso(ctx.now()) });
      return { ok: true };
    }
    const fields = {
      verify: { identity_verified_at: iso(ctx.now()), id_type: "manual" },
      settled: { amount_owed: 0 },
      // Three more identity checks (each one costs TrustGap a fee).
      reset_attempts: { id_attempts: 0 }
    }[body.action];
    if (!fields) throw new UserError("Unknown action.");
    if (body.action === "verify" && ctx.config.identityProvider === "escrowpay") {
      throw new UserError("With EscrowPay, every seller must be verified by EscrowPay itself. Ask the seller to verify in Settings, and give them more tries (Reset ID attempts) if they have run out.");
    }
    if (!await getSeller(ctx, id)) throw notFound("Seller not found.");
    await update(ctx.env, "sellers", id, fields);
    return { ok: true };
  }, { cr: true }));
  r.get("/api/admin/outbox", admin(async ({ ctx, url }) => {
    const range = dateRange(url, "m.created_at");
    return { messages: await all(ctx.env, `SELECT m.* FROM outbox m WHERE ${range.where} ORDER BY ${range.order} LIMIT 500`, ...range.args) };
  }, { cr: true }));
  r.get("/api/admin/ledger", admin(async ({ ctx, url }) => {
    const range = dateRange(url, "l.created_at");
    const seg = LEDGER_SEGMENTS[url.searchParams.get("segment")] ? url.searchParams.get("segment") : "all";
    const segWhere = seg === "all" ? "1 = 1" : seg === "problems" ? `l.status IN ${PROBLEM_STATUSES}` : `l.kind IN (${LEDGER_SEGMENTS[seg].kinds.map((k) => `'${k}'`).join(", ")})`;
    const counted = "l.status NOT IN ('failed', 'cancelled')";
    const segmentTotals = await Promise.all(Object.entries(LEDGER_SEGMENTS).map(async ([key, s]) => {
      const where = key === "problems" ? `l.status IN ${PROBLEM_STATUSES}` : `l.kind IN (${s.kinds.map((k) => `'${k}'`).join(", ")}) AND ${counted}`;
      const r2 = await first(ctx.env, `SELECT COALESCE(SUM(l.amount), 0) total, COUNT(*) n FROM ledger l WHERE ${where} AND ${range.where}`, ...range.args);
      return { key, label: s.label, note: s.note, total: r2.total, count: r2.n };
    }));
    return {
      held: (await first(ctx.env, "SELECT COALESCE(SUM(amount),0) t FROM orders WHERE status IN ('paid','shipping','delivered','disputed')")).t,
      segment: seg,
      segments: segmentTotals,
      // Totals for the chosen dates (all time when no dates are chosen), in this segment.
      totals: await all(ctx.env, `SELECT l.kind, l.status, SUM(l.amount) total FROM ledger l WHERE ${segWhere} AND ${range.where} GROUP BY l.kind, l.status ORDER BY l.kind`, ...range.args),
      entries: await all(ctx.env, `SELECT l.*, o.ref FROM ledger l LEFT JOIN orders o ON o.id = l.order_id WHERE ${segWhere} AND ${range.where} ORDER BY ${range.order} LIMIT 1000`, ...range.args),
      sheets_synced_at: (await first(ctx.env, "SELECT value FROM meta WHERE key = 'sheets_synced_at'"))?.value || null
    };
  }));
  r.post("/api/admin/ledger/:id/retry", admin(async ({ ctx, params }) => ({ entry: await sendTransfer(ctx, Number(params.id), { manual: true }) })));
  r.post("/api/admin/orders/:id/sync-courier", admin(async ({ ctx, params }) => {
    const o = await getOrder(ctx, Number(params.id));
    if (!o) throw notFound("Order not found.");
    const st = await syncCourierStatus(ctx, o);
    return { status: st ? st.raw : "No courier status (manual rider, or not booked yet)." };
  }, { cr: true }));
  r.post("/api/admin/courier/register-webhook", admin(async ({ ctx }) => {
    if (!ctx.logistics.registerWebhook) throw new UserError("Webhooks are only needed with LOGISTICS_PROVIDER=fez.");
    const url = `${ctx.config.apiUrl}/webhooks/fez`;
    await ctx.logistics.registerWebhook(url);
    return { registered: url };
  }));
  r.post("/api/admin/jobs", admin(async ({ ctx }) => ({ result: await runJobs(ctx) })));
  r.get("/api/admin/test-data", admin(async ({ ctx }) => ({ can_clear: ctx.config.testMode && (ctx.payments.name === "mock" || ctx.payments.isTest), ...await testDataCounts(ctx) })));
  r.post("/api/admin/test-data/clear", admin(({ ctx, body }) => clearTestData(ctx, { confirm: body.confirm, sellers: body.sellers === true })));
  r.get("/api/admin/health", admin(async ({ ctx }) => {
    let warnings;
    try {
      warnings = settingsCheck(createContext(ctx.env));
    } catch (err) {
      warnings = [{ level: "danger", text: err.message }];
    }
    return { ...await healthReport(ctx), warnings };
  }));
  r.get("/api/admin/sms-balance", admin(async ({ ctx }) => {
    if (!kudiConfigured(ctx.env)) return { configured: false, via: ctx.env.MAKE_WEBHOOK_URL ? "make" : null };
    const base = { configured: true, via: "kudisms", route: String(ctx.env.KUDISMS_ROUTE || "corporate").toLowerCase(), sender_id: ctx.env.KUDISMS_SENDER_ID || "TrustGap" };
    const lastSeen = JSON.parse((await first(ctx.env, "SELECT value FROM meta WHERE key = 'kudisms_balance'"))?.value || "null");
    const result = /* @__PURE__ */ __name((balanceText, extra = {}) => {
      const amount = balanceText == null ? null : Number(String(balanceText).replace(/[^\d.]/g, ""));
      const shown = amount == null || Number.isNaN(amount) ? balanceText : amount.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return { ...base, balance: shown, amount: amount == null ? null : Math.round(amount * 100) / 100, low: amount != null && amount < 2e3, ...extra };
    }, "result");
    try {
      const b = await balance(ctx.env);
      if (b.balance != null) return result(b.balance, { live: true });
      return lastSeen ? result(lastSeen.balance, { as_of: lastSeen.at, fields: b.fields, said: b.said }) : result(null, { fields: b.fields, said: b.said });
    } catch (err) {
      return lastSeen ? result(lastSeen.balance, { as_of: lastSeen.at, error: err.message }) : { ...base, error: err.message };
    }
  }, { cr: true }));
  r.post("/api/admin/sms-test", admin(async ({ ctx, body }) => {
    if (!kudiConfigured(ctx.env)) throw new UserError("KudiSMS isn\u2019t connected (KUDISMS_API_KEY is missing).");
    const phone = normalisePhone(body.phone);
    try {
      const sent = await sendSms(ctx.env, phone, "TrustGap test message. If you got this, SMS is working.");
      if (sent.balance) await saveBalance(ctx.env, sent.balance, ctx.now()).catch(() => {
      });
      return { ok: true, phone, cost: sent.cost, balance: sent.balance, reply: sent.reply };
    } catch (err) {
      return { ok: false, phone, error: err.message };
    }
  }, { cr: true }));
  r.get("/api/admin/announcements", admin(async ({ ctx }) => ({ announcements: await listAnnouncements(ctx), audiences: AUDIENCES, channels: CHANNELS }), { cr: true }));
  const crm = { cr: true };
  r.get("/api/admin/crm", admin(({ ctx }) => crmDashboard(ctx), crm));
  r.get("/api/admin/crm/pipeline", admin(({ ctx }) => sellerPipeline(ctx), crm));
  r.get("/api/admin/crm/contacts", admin(({ ctx, url }) => listContacts(ctx, Object.fromEntries(url.searchParams)), crm));
  r.get("/api/admin/crm/contact", admin(({ ctx, url }) => contactDetail(ctx, url.searchParams.get("key")), crm));
  r.post("/api/admin/crm/contact/note", admin(({ ctx, body, who }) => addNote2(ctx, body.key, body, who), crm));
  r.post("/api/admin/crm/contact/tags", admin(({ ctx, body }) => setTags(ctx, body.key, body), crm));
  r.post("/api/admin/crm/contact/follow-up", admin(({ ctx, body, who }) => addFollowUp(ctx, body.key, body, who), crm));
  r.post("/api/admin/crm/contact/follow-up/done", admin(({ ctx, body, who }) => completeFollowUp(ctx, body.key, body.task_id, who), crm));
  r.post("/api/admin/crm/contact/email", admin(async ({ ctx, body, who }) => {
    if (!await hit(ctx, `crm-email:${who.actor}`, 100, 86400)) throw new UserError("That\u2019s 100 emails today. Try again tomorrow.", 429);
    return emailContact(ctx, body.key, body, who);
  }, crm));
  r.get("/api/admin/buyer-checks", admin(async ({ ctx }) => ({ buyers: await lockedBuyers(ctx) }), crm));
  r.post("/api/admin/buyer-checks/reset", admin(({ ctx, body }) => resetBuyerChecks(ctx, body.phone), crm));
  r.post("/api/admin/crm/group-email/preview", admin(({ ctx, body }) => previewGroupEmail(ctx, body)));
  r.post("/api/admin/crm/group-email", admin(async ({ ctx, body, who }) => {
    if (!await hit(ctx, "crm-group-email", 5, 86400)) throw new UserError("That\u2019s 5 group emails today. Try again tomorrow.", 429);
    return sendGroupEmail(ctx, body, who);
  }));
  r.post("/api/admin/announcements/preview", admin(async ({ ctx, body }) => ({ preview: await previewAnnouncement(ctx, body) }), { cr: true }));
  r.post("/api/admin/announcements/test", admin(async ({ ctx, body, who }) => ({ test: await testAnnouncement(ctx, body, who) }), { cr: true }));
  r.post("/api/admin/announcements", admin(async ({ ctx, body, who }) => {
    if (!await hit(ctx, "announce-send", 10, 86400)) throw new UserError("That\u2019s 10 announcements today. Try again tomorrow.", 429);
    return sendAnnouncement(ctx, body, who.actor);
  }, { cr: true }));
  r.post("/api/admin/announcements/:id/stop", admin(async ({ ctx, params }) => stopAnnouncement(ctx, params.id), { cr: true }));
  r.post("/api/admin/sync-sheets", admin(async ({ ctx }) => ({ result: await syncSheets(ctx) })));
}
__name(adminRoutes, "adminRoutes");

// src/routes/team.js
init_db();
init_http();

// src/manual.js
var MANUAL = {
  updated: "2026-11-06",
  // Fez delivery codes, Customer Relations Admin
  sections: [
    {
      id: "start",
      title: "Start here",
      html: `
<p>This manual explains how TrustGap works from end to end, so you can answer buyers and sellers, follow an order and know when to pass something to the admin. Read it once fully, then keep it open while you work.</p>
<h3>TrustGap in one paragraph</h3>
<p>Buyers on WhatsApp and Instagram are afraid to pay first; sellers are afraid to ship first. TrustGap sits in the middle. The seller sends a TrustGap payment link. The buyer reviews the deal and pays TrustGap. The money is held while the item is delivered and checked. The seller is paid only after delivery and the inspection window. If something goes wrong, TrustGap reviews the evidence and decides who gets what, using rules both sides agreed to before paying.</p>
<h3>Your role</h3>
<ul>
<li>You talk to buyers and sellers, find out what happened, collect evidence and keep them informed.</li>
<li>You work through the tasks the admin assigns you on the team portal.</li>
<li><strong>You decide a dispute only when the admin gives you a \u201CDecide a dispute\u201D task for that order.</strong> Then you can decide that one dispute, with the same rules and checks as the admin, until the task is done. Every decision is recorded under your name. Otherwise you never decide or move money: you tell people what the rules say and what happens next, not what the decision will be.</li>
</ul>
<h3>Words we use, and words we never use</h3>
<ul>
<li>Say: \u201Cpayment secured\u201D, \u201Cheld by TrustGap\u201D, \u201Creleased to the seller\u201D, \u201Crefunded to your account\u201D.</li>
<li>Never say \u201Cescrow\u201D, \u201Cguaranteed\u201D or \u201Cinsured\u201D. TrustGap is not a bank and does not guarantee items or sellers. It runs a defined process.</li>
<li>Never promise an outcome (\u201Cyou will definitely get your money back\u201D). Say what the rules are and that TrustGap reviews the evidence.</li>
</ul>`
    },
    {
      id: "people",
      title: "Who is involved",
      html: `
<table>
<tr><th>Who</th><th>What they do</th></tr>
<tr><td>Seller</td><td>Signs up, verifies their identity (NIN) and payout bank account, creates payment links, packs and hands the item to the courier.</td></tr>
<tr><td>Buyer</td><td>Gets a link from the seller. No account. Reviews the deal, pays, gives the rider a PIN after checking the item, reports problems.</td></tr>
<tr><td>Rider / courier</td><td>Fez Delivery (or our own rider during the pilot). Collects from the seller, delivers, takes the buyer\u2019s PIN, brings returns back.</td></tr>
<tr><td>Admin</td><td>Runs TrustGap: decides disputes, moves money, manages sellers, assigns your tasks.</td></tr>
<tr><td>You (team)</td><td>Customer relations: contact, follow-up, evidence, explaining the process.</td></tr>
</table>
<h3>Partners behind the scenes</h3>
<ul>
<li><strong>EscrowPay</strong> (once switched on): the buyer\u2019s money is held at its partner bank, not in TrustGap\u2019s account, until TrustGap releases it to the seller or refunds the buyer. Bank transfer only, no card. Every buyer verifies once with their NIN or BVN and date of birth at checkout; every seller verifies with their NIN, or a registered business with its CAC number. Sellers verified before the switch verify once more.</li>
<li><strong>Flutterwave</strong> (before EscrowPay): takes the buyer\u2019s payment and sends payouts and refunds. Its checkout page shows our registered business name, <em>Tubalcain Ads Enterprise</em>, not \u201CTrustGap\u201D. That is normal; reassure buyers it is us.</li>
<li><strong>Monnify</strong> (before EscrowPay): checks a seller\u2019s NIN matches their name.</li>
<li><strong>Fez Delivery</strong>: the courier. Each delivery and each return is a Fez order.</li>
<li><strong>Make.com and KudiSMS</strong>: send our SMS and emails.</li>
<li><strong>Google Sheets</strong>: a read-only copy of the data for reports. Changing the sheet changes nothing in the system.</li>
</ul>`
    },
    {
      id: "deal",
      title: "A deal from start to finish",
      html: `
<ol>
<li><strong>Seller signs up.</strong> Name, business name, phone and email; ticks the Terms of Service and Seller Terms (required). Logs in with a code by SMS, no password. Adds a payout account in their own name and verifies their NIN.</li>
<li><strong>Seller creates a link.</strong> Item, condition, price, 1 to 4 photos, the buyer\u2019s delivery address, parcel weight, who pays delivery and fees, how many days to hand it to the courier (1 to 7), and when the link expires (1, 6, 24 or 72 hours). They confirm in a pop-up that the item is in the condition described, and that if it isn\u2019t they pay both delivery trips. The deal amount is limited to \u20A6300,000 during the pilot.</li>
<li><strong>Buyer, step 1: review.</strong> The buyer sees the item, photos, seller, address, every fee and the rules. They must tick \u201CI agree to the Terms of Service\u2026\u201D and accept a pop-up: changing their mind or refusing a correct item costs twice the delivery fee (the naira amount is shown). Both are saved with the order.</li>
<li><strong>Buyer, step 2: pay.</strong> Name, phone, email and a refund account in their own name (we check the name matches). They pay by bank transfer to an account number for that order only.</li>
<li><strong>Payment secured.</strong> Both get an SMS. The buyer gets a 4-digit delivery PIN (SMS and tracking page). The seller must book pickup before the ship-by time.</li>
<li><strong>Seller books pickup.</strong> They write a packing note (serial number, colour, size, what is in the box). That note is evidence later.</li>
<li><strong>Delivery.</strong> The buyer checks the item at the door, then gives the rider the PIN. That marks it delivered.</li>
<li><strong>Inspection window</strong> (currently 24 hours) starts at delivery. The buyer can confirm everything is fine, or report a problem.</li>
<li><strong>Seller paid.</strong> When the buyer confirms or the window ends with no report, the payout is sent to the seller\u2019s account straight away. It usually arrives within minutes.</li>
</ol>
<p>If anyone asks \u201Cwhere is my money?\u201D, find the order and tell them which of these steps it is at.</p>`
    },
    {
      id: "statuses",
      title: "Order statuses",
      html: `
<table>
<tr><th>Status</th><th>Means</th><th>What to tell people</th></tr>
<tr><td>Awaiting payment</td><td>The buyer started paying but it hasn\u2019t been confirmed.</td><td>If they paid, it usually confirms within minutes. Checkouts not paid within about 2 hours are cancelled; the buyer can try again from the link if it hasn\u2019t expired.</td></tr>
<tr><td>Paid</td><td>Money held. Waiting for the seller to book pickup.</td><td>Seller: book pickup before the ship-by time. Buyer: the seller has until that time.</td></tr>
<tr><td>Shipping</td><td>With the courier.</td><td>Check the item before giving the PIN.</td></tr>
<tr><td>Delivered</td><td>PIN given; inspection window running.</td><td>Report any problem before the window ends, with photos.</td></tr>
<tr><td>Disputed</td><td>A problem was reported, or the seller missed the ship-by time, or the parcel was refused or returned, or delivery wasn\u2019t confirmed within 7 days of dispatch. Money held.</td><td>TrustGap is reviewing. Collect their evidence for the admin.</td></tr>
<tr><td>Completed</td><td>The seller has been paid (or paid part, after a decision).</td><td>Payout timing as above.</td></tr>
<tr><td>Refunded</td><td>The buyer has been refunded (in full or in part).</td><td>Refunds go to the account they gave in step 2. Allow up to a working day after settlement.</td></tr>
<tr><td>Cancelled</td><td>Checkout never paid.</td><td>Nothing was taken.</td></tr>
<tr><td>Duplicate refunded</td><td>The deal was paid twice; the second payment was refunded in full.</td><td>The refund is automatic.</td></tr>
</table>
<h3>Announcements (Customer Relations Admin and admin)</h3>
<p><strong>Admin \u2192 More \u2192 Announce</strong> sends one message to sellers, buyers and/or the team: a banner on their page, an SMS and/or an email.</p>
<ul><li><strong>Service notice</strong> for things everyone must know (terms, fees, downtime, a scam warning). Never put an offer in a service notice.</li>
<li><strong>News and offers</strong> only reach people who agreed to them, and each message has a stop link. Respect a \u201Cstop\u201D straight away, including one sent to you on WhatsApp: switch it off on their account.</li>
<li>Make it personal: <code>{first_name}</code> and <code>{business_name}</code> are filled in for each person. Sellers also keep every message under the <strong>bell</strong> at the top of their pages.</li>
<li>Always tap <strong>Check who gets it</strong>, read the SMS preview and the cost, and <strong>send yourself a test</strong> before sending. A text can\u2019t be taken back; <strong>Stop</strong> only cancels what hasn\u2019t gone out yet.</li></ul>
<h3>Bank transfer payments and \u201CPayment to check\u201D</h3>
<p>Buyers can pay by bank transfer: their tracking page shows an account number for that order only, for the exact amount, valid for 30 minutes. The order moves to Paid only when our payment partner confirms the money, never because a buyer sends a screenshot or an alert. If a buyer says they paid, ask them to tap \u201CI\u2019ve sent the money\u201D on their tracking page.</p>
<p>If a buyer sends the wrong amount, or pays an order that was already paid, the order shows <strong>\u{1F4B0} Payment to check</strong> (Admin \u2192 Orders \u2192 payments to check), and the buyer is told not to send more. The Customer Relations Admin and the admin get an SMS. On the order:</p>
<ul><li><strong>Too much:</strong> Accept. The order is paid and the extra goes back to the buyer.</li>
<li><strong>Too little:</strong> Refund in full. The buyer can then pay the right amount to a new account number. (A short payment can\u2019t be accepted.)</li>
<li><strong>Paid twice:</strong> Refund the extra payment.</li></ul>
<p>Refunds are sent straight away: back to the account the buyer paid from, or to their refund account.</p>`
    },
    {
      id: "fees",
      title: "Fees and the early-access code",
      html: `
<ul>
<li><strong>TrustGap fee:</strong> 1.5% of the item price, minimum \u20A6100, maximum \u20A63,000.</li>
<li><strong>Payment processing:</strong> our payment partner\u2019s charge passed on at cost: 1.5% plus \u20A6220 (\u20A6150 when the money comes in, \u20A670 for the payout).</li>
<li><strong>Delivery:</strong> the courier\u2019s price for the route and weight, shown before the link is sent.</li>
<li><strong>Minimum price:</strong> the item price must be at least twice the delivery fee for that route, so if a buyer refuses a correct item, what they paid covers both delivery trips. Sellers see the minimum on the create-link screen.</li>
<li>For each of delivery and fees, the seller chooses who pays: the buyer, the seller, or half each. The buyer sees it all before paying.</li>
</ul>
<h3>Early-access code EARLYGAP</h3>
<ul>
<li>Removes the TrustGap fee (never the processing or delivery) from one deal.</li>
<li>A seller can use it on one link; a buyer on one order (it removes the buyer\u2019s share of the fee only).</li>
<li>It doesn\u2019t work if the seller pays the fee, or the link already has no TrustGap fee. It ends on 31 January 2027 or after 1,000 uses.</li>
</ul>`
    },
    {
      id: "problems",
      title: "Problems and disputes",
      html: `
<h3>How a problem is reported</h3>
<ul>
<li>The buyer uses <strong>Report a problem</strong> on their tracking page: before delivery, or within the inspection window after it.</li>
<li>For wrong, damaged, fake or not-as-described items, at least one photo is required (up to 2).</li>
<li>Disputes also open automatically when the seller misses the ship-by time, when the buyer refuses the parcel at the door, when the courier returns it, or when delivery isn\u2019t confirmed within 7 days of dispatch (\u201Cnot received\u201D: check with the rider or courier and the buyer). A payout or refund that fails 3 times texts the admin, who retries it from the Ledger once the bank details are fixed.</li>
</ul>
<h3>One case, every side\u2019s account</h3>
<p>There is only ever one case per problem. Whoever reports first opens it; the buyer, the seller and the rider (or Fez) then <strong>add their side</strong> to it from their own page, with photos. Nobody is told \u201Ca problem can\u2019t be reported\u201D. On the order page, <strong>Accounts</strong> lists every account in order, with photos and their checks, and says who hasn\u2019t been heard from yet. If the accounts disagree about where the parcel is (e.g. the rider says they have it, the buyer says it was left with them), a warning shows: check with both and use <em>Book a return from the buyer</em> if needed.</p>
<h3>What you do</h3>
<ol>
<li>Contact anyone not heard from yet (the order page lists them) and ask them to add their side on their page. Be neutral; don\u2019t take sides.</li>
<li>Ask for evidence: live photos taken with the <strong>TrustGap camera</strong> (on the buyer\u2019s tracking page, and on the seller\u2019s order page for a return), the chat where the item was described, and the seller\u2019s packing photos or video.</li>
<li>Write what you found in the task notes, with dates and who said what.</li>
<li>Mark the task done and tell the admin it is ready to decide.</li>
</ol>
<h3>How disputes are decided (by the admin, or by you with a \u201CDecide a dispute\u201D task)</h3>
<table>
<tr><th>Finding</th><th>Usual outcome</th></tr>
<tr><td>Seller at fault (wrong, fake, damaged, not as described, didn\u2019t ship)</td><td>Full refund to the buyer. The seller is charged both delivery trips, added to what they owe.</td></tr>
<tr><td>Buyer refused a correct item, or changed their mind</td><td>Refund minus twice the delivery fee (the buyer accepted this in step 1).</td></tr>
<tr><td>Claim not supported</td><td>The seller is paid as normal.</td></tr>
</table>
<p>A seller who owes a charge sees <strong>Pay now</strong> on their dashboard; otherwise it comes out of their next payout. They can\u2019t create new links while they owe money.</p>`
    },
    {
      id: "returns",
      title: "Returns",
      html: `
<p><strong>Every item goes back to the seller before any refund is paid, whatever it costs.</strong> No refund while the buyer still has the item. Nobody sends anything back on their own: TrustGap books every return.</p>
<h3>The return PIN</h3>
<p>It works like delivery in reverse. The seller gets a 4-digit return PIN by SMS and on their order page. When the item arrives, they check it, then give the rider the PIN. That is the record that they have it back, and it releases any refund that was waiting.</p>
<h3>Refused at the door</h3>
<ol>
<li>The buyer checks the item, keeps their delivery PIN and refuses: the rider records it, or the buyer reports it on their tracking page and says where the parcel is.</li>
<li>If the rider has it, the same rider takes it straight back. If it was left with the buyer, a collection is booked automatically. The seller gives the return PIN on arrival.</li>
<li>If a refused parcel is with the buyer and no return shows on the order (e.g. a courier error), the admin uses <strong>Book a return from the buyer</strong> on the order page.</li>
<li>The admin reviews and decides who pays what. Money moves once the seller has it back and the decision is made.</li>
</ol>
<h3>Problem found during the inspection window</h3>
<ol>
<li>The buyer reports it with photos. The admin reviews and decides.</li>
<li>If the buyer is to be refunded, TrustGap books a courier to collect the item from the buyer. The buyer has <strong>3 days</strong> to hand it over, packed with everything that came with it.</li>
<li>The seller checks it and gives the rider the return PIN. The refund is then sent automatically.</li>
</ol>
<h3>When a return gets stuck</h3>
<ul>
<li><strong>Buyer not handing it over:</strong> remind them the refund waits for the item. After 3 days the admin page shows it as overdue; tell the admin.</li>
<li><strong>Seller not confirming:</strong> the seller can also tap \u201CI already have it back\u201D. If they say they have it but won\u2019t confirm, tell the admin, who can mark it received.</li>
<li><strong>Item that came back isn\u2019t right</strong> (swapped, damaged, parts missing): the seller <em>accepts</em> the parcel, but before giving the PIN taps \u201CIt came back, but it isn\u2019t right\u201D on their order page, describes the problem and takes photos with the TrustGap camera. The return is recorded as received (the item stays with the seller), the earlier decision is set aside, and a new dispute \u201CReturned item isn\u2019t what was delivered\u201D opens. The refund stays on hold. The seller then gives the rider the PIN so the courier can close the job. If the seller already gave the PIN, it\u2019s too late: the refund has gone, so they must check first.</li>
</ul>`
    },
    {
      id: "deciding",
      title: "Deciding a dispute",
      html: `
<p>Only when the admin has assigned you a <strong>Decide a dispute</strong> task for that order. The task\u2019s button opens the order with the evidence and the decision form. Your decision moves real money, so take your time.</p>
<h3>Before you decide</h3>
<ol>
<li><strong>Read the report</strong>: the category, the buyer\u2019s description and their photos (tap to open full size).</li>
<li><strong>Read the deal</strong>: the item description and condition, the seller\u2019s packing note, and the seller\u2019s condition pledge.</li>
<li><strong>Check delivery</strong>: when it was delivered, the courier\u2019s status, the rider\u2019s note if it was refused.</li>
<li><strong>Hear the seller</strong>: ask for their packing photos or video and the chat where they described the item. Give them a fair chance to answer (a few hours, or a day if not urgent).</li>
<li><strong>Write down what you found</strong> in the task notes before deciding.</li>
</ol>
<h3>Reading the photo checks</h3>
<p>Under each evidence photo the order page says how it was taken:</p>
<ul>
<li><strong>\u2713 Taken with the TrustGap camera</strong>, with a stamp code and time: taken live, for this order, at that moment. The same code is printed on the photo itself; check they match.</li>
<li><strong>\u26A0 Chosen from the phone</strong>: the person didn\u2019t use the camera (it may not work on their phone). Give it less weight, and ask for a live photo if it matters.</li>
<li><strong>\u26A0 No camera details</strong> or <strong>taken days earlier</strong>: possibly a screenshot, a forwarded picture or an old photo.</li>
<li><strong>\u26A0 Looks like the seller\u2019s listing photo</strong> or <strong>a photo already sent</strong>: someone may be reusing a picture instead of showing the real item. Treat as a red flag.</li>
</ul>
<p>A warning isn\u2019t proof of lying, and a clean photo isn\u2019t proof of the truth. Weigh the photos with the packing note, the courier\u2019s records and what both sides say.</p>
<h3>Choosing the outcome</h3>
<table>
<tr><th>What the evidence shows</th><th>Preset to use</th></tr>
<tr><td>Wrong item, fake, damaged, not as described, missing parts, or the seller didn\u2019t ship</td><td><em>Seller at fault</em>: full refund, seller charged both delivery trips.</td></tr>
<tr><td>The item matches the description and the buyer refused it or changed their mind</td><td><em>Buyer refused a correct item</em>: refund minus both delivery trips (the buyer accepted this before paying).</td></tr>
<tr><td>No real problem shown (e.g. normal wear, a size the buyer chose, no evidence)</td><td><em>Claim not supported</em>: the seller is paid as normal.</td></tr>
</table>
<p><strong>Returned item isn\u2019t what was delivered</strong> (opened by the seller): compare the seller\u2019s photos of what came back with the buyer\u2019s photos and the listing. If the buyer swapped or damaged it, refuse or reduce the refund; the seller may be paid even though they have the item, because it isn\u2019t the item they sent. If the seller\u2019s claim doesn\u2019t hold up, refund the buyer as originally decided.</p>
<p>The presets only fill in the amounts; you can adjust the deductions or the seller charge. The system refuses amounts that add up to more than the buyer paid. <strong>When the item goes back to the seller</strong> (refused at the door, or any refund after delivery), the seller can\u2019t also be paid: they get the item back instead. So on a door refusal there is no \u201Cpay the seller\u201D option: if the item was correct, use <em>Buyer refused a correct item</em>.</p>
<h3>Who is at fault, and the dispute fee</h3>
<p>Every decision says who is at fault. Each deal shows its dispute fee (4% of the item price, at least \u20A61,000 and at most \u20A615,000; older deals have none). The presets choose a fault for you; check it.</p>
<ul>
<li><strong>The buyer</strong>: the fee comes out of their refund. If they get nothing back, it isn\u2019t charged.</li>
<li><strong>The seller</strong>: the fee comes out of their payout, or is added to what they owe (they can\u2019t create links until it\u2019s paid).</li>
<li><strong>The courier</strong> (lost or damaged it in transit) or <strong>no one / both</strong>: no fee. Use \u201Cno one\u201D too when the buyer and seller agreed a solution between themselves.</li>
</ul>
<p>Enter the refund, payout and charge <em>before</em> the fee; the system applies it. The decision SMS tells both sides who was at fault and the fee.</p>
<h3>The decision note</h3>
<p>Both sides get it by SMS, so write it plainly: what the evidence showed and why these amounts. Example: \u201CThe buyer\u2019s photos show a torn sole on the left shoe, and the seller\u2019s packing note doesn\u2019t mention damage. Full refund; the seller pays both delivery trips.\u201D Never write anything rude, personal or a guess.</p>
<h3>After you decide</h3>
<ul>
<li>If the buyer is refunded and had the item, a courier is booked to collect it, and the refund is sent once the seller has it back (see Returns).</li>
<li>Your task is marked done automatically, with the decision in its notes. The decision shows your name on the order.</li>
<li>A decision can\u2019t be undone. If you\u2019re unsure, add a note to the task and ask the admin instead of deciding.</li>
</ul>`
    },
    {
      id: "cr-admin",
      title: "Customer Relations Admin",
      html: `
<p>The Customer Relations Admin (one person at a time) runs customer relations day to day. They log in at the team portal with their email, password <strong>and a code texted to their phone</strong>, and work on the admin pages.</p>
<ul>
<li><strong>Can:</strong> see every order, dispute, case account, evidence photo, return, seller and message; decide any dispute, whatever the amount; book, close or cancel returns; check a parcel with Fez; see Fez delivery codes (to help someone who lost the SMS); suspend a seller in an emergency (with a reason); add, reset and turn off customer relations members; create and assign tasks.</li>
<li><strong>Can\u2019t:</strong> unsuspend sellers, clear debts, raise deal limits, retry payouts or refunds, open the Ledger or settings, or change the Customer Relations Admin account. Bank account numbers show only the last 4 digits.</li>
<li><strong>Alerts:</strong> every new dispute (from a buyer, seller, rider or courier) is texted to the Customer Relations Admin and the admin, with the case reference and a link. The admin also gets a text for every decision made by anyone else.</li>
<li><strong>WhatsApp:</strong> each open dispute has <em>WhatsApp buyer</em> and <em>WhatsApp seller</em> buttons that open a chat with the first message typed in. Use the TrustGap WhatsApp Business number, not a personal one.</li>
<li><strong>Customer relations members</strong> decide a dispute only with a \u201CDecide a dispute\u201D task, and only on orders up to \u20A6200,000. Bigger ones go to the Customer Relations Admin or the admin.</li>
</ul>`
    },
    {
      id: "standard",
      title: "Our support standard",
      html: `
<p>TrustGap\u2019s promise: <strong>no surprises, no silence, no confusion about what happens next.</strong> Every customer should always know what is happening, what happens next, and who will help them.</p>
<ul>
<li><strong>Acknowledge every message within 15 minutes</strong> during working hours, even if the answer takes longer: \u201CThanks, I\u2019m looking into this now.\u201D</li>
<li><strong>Give a reference every time.</strong> For a problem report it is the case reference on the order page (for example TG-7K2P9Q-C12); otherwise the order reference. Ask them to quote it.</li>
<li><strong>Give a realistic time</strong> for the next update, and keep it. Case messages promise an update within 24 hours of a report.</li>
<li><strong>Never leave anyone guessing.</strong> If there is no news by the time you promised, still write: \u201CWe are still working on this. Your case has not been forgotten. Our next update will be by [time].\u201D</li>
<li><strong>Never promise an outcome</strong> (\u201Cyou\u2019ll get a refund\u201D). Promise clarity and the process: what happens next and when.</li>
<li><strong>Escalate to the admin straight away</strong>: payments and payouts, delivery problems you can\u2019t resolve with the courier, suspected fraud, threats, and anything legal.</li>
</ul>
<h3>Small touches that matter</h3>
<ul>
<li>A short welcome to each new seller: offer to help with their first link.</li>
<li>For a first-time buyer on a big order, a message when it ships: \u201CYour item is on its way; we\u2019re watching it for you.\u201D</li>
<li>After a completed order, a thank-you and a quick \u201CHow did it go?\u201D.</li>
</ul>`
    },
    {
      id: "scripts",
      title: "Common questions and how to answer",
      html: `
<dl>
<dt>\u201CThe payment page says Tubalcain Ads Enterprise. Is this a scam?\u201D</dt>
<dd>No. Tubalcain Ads Enterprise is the registered business that runs TrustGap; Flutterwave shows the registered name. Only pay through the TrustGap link the seller sent.</dd>
<dt>\u201CI\u2019ve paid. Where is my item?\u201D</dt>
<dd>Check the order. If Paid: the seller has until the ship-by time to hand it to the courier, or the case comes to TrustGap. If Shipping: give the courier status.</dd>
<dt>\u201CHow do free deals / invites work?\u201D</dt>
<dd>Each seller has an invite link in Settings (it also pops up on their dashboard after they log in). A seller who joins with it gets their first 2 deals with no TrustGap fee. The inviter gets a free deal when that seller completes their first protected deal (item \u20A610,000 or more, no dispute). Free deals are used on the next link automatically (they can untick it), remove only the TrustGap fee, and expire after 90 days. Rewards are blocked for the same person (same bank account, identity or phone). After 5 successful invites a seller becomes a TrustGap Ambassador, and buyers see the badge.</dd>
<dt>\u201CWhen will my item arrive?\u201D</dt>
<dd>The estimated delivery date is on their tracking page (and in their SMS). It comes from Fez\u2019s timelines: within the same state 1\u20132 days after pickup (up to 3 for remote areas), to another state 3\u20137 working days. It\u2019s an estimate, not a promise; during the festive season deliveries can take a little longer. If it\u2019s past the latest date, check the order with Fez and tell the admin.</dd>
<dt>\u201CI didn\u2019t get / lost the Fez delivery code.\u201D</dt>
<dd>With Fez, the code is texted by Fez Delivery when the rider is dispatched (not before), and it also shows on the buyer\u2019s tracking page. If it isn\u2019t there yet, the item hasn\u2019t been dispatched. If it should be, tell the admin, who can see it on the order page or in the Fez business portal. Never read the code to anyone but the buyer, on their own number.</dd>
<dt>\u201CI lost my delivery PIN.\u201D</dt>
<dd>It is in their SMS and on their tracking page (the link in their SMS). <strong>Never ask for the PIN and never read it out</strong>; only the buyer gives it to the rider.</dd>
<dt>\u201CThe rider wants the PIN before I see the item.\u201D</dt>
<dd>Don\u2019t give it. Check the item first. If the rider won\u2019t wait, refuse the delivery and contact us.</dd>
<dt>\u201CThe seller asked me to pay them directly to make it faster.\u201D</dt>
<dd>Don\u2019t. Outside the TrustGap link we can\u2019t help. Note the seller in your task so the admin can review them.</dd>
<dt>\u201CWhen will I get my refund?\u201D</dt>
<dd>After the decision and, if the item is coming back, once the seller has it. Then it is sent straight away; it usually arrives the same day (banks can take up to 1\u20133 working days), back to the account they paid from or to the refund account they gave in step 2.</dd>
<dt>\u201CWhen will I get paid?\u201D (seller)</dt>
<dd>When the buyer confirms, or automatically when the inspection window ends with no problem reported. Then it is sent straight away and usually arrives within minutes (a bank can occasionally take up to a working day).</dd>
<dt>\u201CCan I cancel?\u201D (buyer, before dispatch)</dt>
<dd>Take the details and pass to the admin. Once dispatched, they follow the refusal or return process instead.</dd>
</dl>`
    },
    {
      id: "rules",
      title: "Rules for the team",
      html: `
<ul>
<li><strong>Never ask for</strong> a card PIN, OTP, password, delivery PIN, return PIN or login code. Nobody at TrustGap ever needs them.</li>
<li><strong>Privacy:</strong> never give a buyer\u2019s address, phone or refund account to the seller, or the seller\u2019s details to the buyer, beyond what the order already shows them. Don\u2019t copy customer data into personal chats or notes.</li>
<li>Use the official TrustGap phone or WhatsApp and email, not your personal accounts.</li>
<li>Write everything important in the task notes: who you spoke to, when, what they said, what evidence you got. The notes are the record if a case is challenged.</li>
<li>Be polite and neutral. Don\u2019t argue, don\u2019t blame, don\u2019t promise outcomes.</li>
<li>Decide a dispute only with a \u201CDecide a dispute\u201D task for that order, and never one involving a friend, relative or a business you have a link to. If that happens, tell the admin and don\u2019t decide it.</li>
<li>If a seller tells you their account is suspended: they can\u2019t create links, their open links don\u2019t take payments and their payouts are held until the admin lifts it. They should still send items buyers have already paid for. Only the admin suspends or unsuspends; pass questions to them.</li>
<li><strong>Pass to the admin straight away</strong> if: someone threatens legal action or the police; you suspect fraud or a fake identity; someone asks to change bank details; a payment looks missing or doubled; anyone is in danger; a journalist or regulator contacts you.</li>
<li>Marketing messages go only to people who ticked \u201CSend me TrustGap news and offers\u201D (the Marketing contacts tab). Never add anyone else.</li>
</ul>`
    },
    {
      id: "portal",
      title: "Using the team portal",
      html: `
<ol>
<li>Log in at <strong>/team/</strong> with your email and password. The first time, and after a reset, you must choose a new password (at least 10 characters).</li>
<li><strong>My tasks</strong> shows what the admin assigned you: high priority and soonest due first. Overdue tasks are marked.</li>
<li>Move a task to <em>In progress</em> when you start and <em>Done</em> when finished. Add notes as you go.</li>
<li>A <strong>Decide a dispute</strong> task has a button <em>Review evidence and decide</em>. See the section \u201CDeciding a dispute\u201D.</li>
<li>If a task is about an order, <strong>Open order</strong> shows its status, item, both sides\u2019 contact details, delivery, any dispute and return, and the timeline. It is read only, and you can only open orders your tasks are about.</li>
<li>Pages update themselves every 30 seconds while open (\u201CLive \xB7 updated \u2026\u201D at the top). If you\u2019re typing when something changes, a bar offers the update instead, so you never lose what you wrote.</li>
<li>Log out when you finish, especially on a shared device. Sessions end after 12 hours.</li>
</ol>
<p>Forgot your password? Ask the admin to reset it.</p>`
    },
    {
      id: "glossary",
      title: "Glossary",
      html: `
<dl>
<dt>Deal link</dt><dd>The payment link a seller creates for one item and one buyer.</dd>
<dt>Delivery PIN / delivery code</dt><dd>The code the buyer gives the rider after checking the item; it marks the order delivered. With Fez, Fez makes it and texts it to the buyer at dispatch (also on their tracking page). With our own riders, it\u2019s TrustGap\u2019s 4-digit PIN, sent when they pay.</dd>
<dt>Return PIN / return code</dt><dd>The seller\u2019s code given to the rider when a returned item reaches them, after checking it. With Fez it\u2019s Fez\u2019s code for the return, texted to the seller and shown on their order page.</dd>
<dt>Inspection window</dt><dd>Time after delivery (currently 24 hours) to report a hidden problem.</dd>
<dt>Ship-by time</dt><dd>The deadline for the seller to hand the item to the courier.</dd>
<dt>Packing note</dt><dd>The seller\u2019s description of what they packed, written when booking pickup.</dd>
<dt>Payout</dt><dd>The seller\u2019s money sent from our payment partner to their verified bank account, straight after release.</dd>
<dt>Seller charge / debt</dt><dd>An amount a seller owes after losing a dispute. Paid on the dashboard or taken from the next payout.</dd>
<dt>Dispute fee</dt><dd>Paid only by whoever is at fault when TrustGap decides a dispute: 4% of the item price, at least \u20A61,000 and at most \u20A615,000. Shown on the deal before anyone pays.</dd>
<dt>Deal limit</dt><dd>Sellers can create links up to \u20A61,000,000. For more, they contact support; the admin checks the deal and raises that seller\u2019s limit.</dd>
<dt>Delivery fee</dt><dd>TrustGap\u2019s price for booking, tracking and handling the delivery. If asked, it covers TrustGap arranging and following the delivery for them, so they don\u2019t deal with the courier.</dd>
<dt>Test mode</dt><dd>A demonstration setup where no real money moves. A yellow bar shows at the bottom of every page.</dd>
</dl>`
    }
  ]
};

// src/routes/team.js
async function requireStaff(ctx, request, { allowPasswordChange = false } = {}) {
  const session2 = await authenticate(ctx, request);
  const staff = session2?.staff_id && await first(ctx.env, "SELECT * FROM staff WHERE id = ? AND disabled_at IS NULL", session2.staff_id);
  if (!staff) throw new UserError("Please log in.", 401);
  if (staff.must_change_password && !allowPasswordChange) throw new UserError("Choose a new password first.", 403);
  return staff;
}
__name(requireStaff, "requireStaff");
function teamRoutes(r) {
  r.post("/api/team/login", ({ ctx, body }) => staffLogin(ctx, body));
  r.get("/api/team/me", async ({ ctx, request }) => ({ staff: meView(await requireStaff(ctx, request, { allowPasswordChange: true })) }));
  r.post("/api/team/password", async ({ ctx, request, body }) => ({ staff: await changeOwnPassword(ctx, await requireStaff(ctx, request, { allowPasswordChange: true }), body) }));
  r.get("/api/team/announcements", async ({ ctx, request }) => {
    const staff = await requireStaff(ctx, request);
    return { announcements: await bannersFor(ctx, "team", { person: { first_name: firstName(staff.name) } }) };
  });
  r.get("/api/team/tasks", async ({ ctx, request }) => {
    const staff = await requireStaff(ctx, request);
    return { tasks: await tasksFor(ctx, staff.id), statuses: TASK_STATUSES };
  });
  r.post("/api/team/tasks/:id/status", async ({ ctx, request, params, body }) => ({ task: await setTaskStatus(ctx, await requireStaff(ctx, request), params.id, body.status) }));
  r.post("/api/team/tasks/:id/notes", async ({ ctx, request, params, body }) => ({ task: await staffNote(ctx, await requireStaff(ctx, request), params.id, body.body) }));
  r.get("/api/team/orders/:id", async ({ ctx, request, params }) => teamOrderView(ctx, await requireStaff(ctx, request), params.id));
  r.post("/api/team/disputes/:id/resolve", async ({ ctx, request, params, body }) => ({ ok: true, ...await teamResolveDispute(ctx, await requireStaff(ctx, request), params.id, body) }));
  r.get("/api/manual", async ({ ctx, request }) => {
    const session2 = await authenticate(ctx, request);
    if (!session2?.is_admin) await requireStaff(ctx, request);
    return { manual: MANUAL };
  });
  const lead = /* @__PURE__ */ __name((handler) => async (args) => handler({ ...args, who: await requireAccess(args.ctx, args.request, { cr: true }) }), "lead");
  const byOf = /* @__PURE__ */ __name((who) => ({ by: who.role, byStaffId: who.staff?.id ?? null }), "byOf");
  r.get("/api/admin/team", lead(async ({ ctx, who }) => ({
    staff: await listStaff(ctx),
    tasks: await allTasks(ctx),
    statuses: TASK_STATUSES,
    priorities: PRIORITIES,
    kinds: TASK_KINDS,
    roles: who.role === "admin" ? ROLES2 : { customer_relations: ROLES2.customer_relations },
    team_dispute_cap: ctx.config.teamDisputeCapKobo,
    me: { role: who.role, id: who.staff?.id ?? null }
  })));
  r.post("/api/admin/team", lead(async ({ ctx, body, who }) => ({ staff: await createStaff(ctx, body, byOf(who)) })));
  r.post("/api/admin/team/:id", lead(async ({ ctx, params, body, who }) => ({ staff: await updateStaff(ctx, params.id, body, byOf(who)) })));
  r.post("/api/admin/team/:id/delete", lead(async ({ ctx, params, who }) => deleteStaff(ctx, params.id, byOf(who))));
  r.post("/api/admin/tasks", lead(async ({ ctx, body }) => ({ task: await createTask(ctx, body) })));
  r.post("/api/admin/tasks/:id", lead(async ({ ctx, params, body }) => ({ task: await updateTask(ctx, params.id, body) })));
  r.post("/api/admin/tasks/:id/notes", lead(async ({ ctx, params, body, who }) => {
    const t = await first(ctx.env, "SELECT id FROM tasks WHERE id = ?", Number(params.id));
    if (!t) throw new UserError("Task not found.", 404);
    await addNote(ctx, t.id, who.role === "admin" ? "Admin" : who.name, body.body);
    return { ok: true };
  }));
}
__name(teamRoutes, "teamRoutes");

// src/index.js
var MINIMAL_CONTEXT = /* @__PURE__ */ new Set(["/api/health", "/api/admin/login", "/api/admin/health"]);
function minimalContext(env, execCtx) {
  let config = null;
  try {
    config = loadConfig(env);
  } catch {
  }
  const ctx = { env, config, now: env.__clock || (() => /* @__PURE__ */ new Date()), waitUntil: /* @__PURE__ */ __name((p2) => execCtx?.waitUntil ? execCtx.waitUntil(p2) : p2, "waitUntil") };
  if (config) ctx.notify = createNotifier(ctx);
  return ctx;
}
__name(minimalContext, "minimalContext");
var router = new Router();
publicRoutes(router);
sellerRoutes(router);
riderRoutes(router);
adminRoutes(router);
teamRoutes(router);
var index_default = {
  async fetch(request, env, execCtx) {
    const cors = corsHeaders(env, request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      const url = new URL(request.url);
      const match = router.match(request.method, url.pathname.replace(/\/{2,}/g, "/"));
      if (!match) throw new UserError("Not found", 404);
      if (url.pathname !== "/api/health") await ensureSchema(env);
      const ctx = MINIMAL_CONTEXT.has(url.pathname) ? minimalContext(env, execCtx) : createContext(env, execCtx);
      await enforceLimits(ctx, request, request.method, url.pathname.replace(/\/{2,}/g, "/"));
      const raw = request.method === "POST" && url.pathname.startsWith("/webhooks/") ? await request.clone().text() : null;
      const body = request.method === "POST" ? await readBody(request) : {};
      const out = await match.handler({ ctx, request, params: match.params, body, url, raw });
      res = out instanceof Response ? out : json(out ?? { ok: true });
    } catch (err) {
      if (err instanceof UserError) {
        res = json({ error: err.message, ...err.code ? { code: err.code } : {} }, err.status);
      } else {
        const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
        console.error(`[error ${ref}]`, err);
        res = json({
          error: `Something went wrong on our side. Your money is safe. Please try again in a moment. (Ref ${ref})`,
          ...env.TEST_MODE !== "false" ? { detail: String(err?.message || err) } : {}
        }, 500);
      }
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (!res.headers.has("Content-Security-Policy")) {
      res.headers.set("Content-Security-Policy", (res.headers.get("Content-Type") || "").includes("text/html") ? `default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self' ${String(env.SITE_URL || "http://localhost:8080").replace(/\/$/, "")}; frame-ancestors 'none'; base-uri 'none'` : "default-src 'none'; frame-ancestors 'none'");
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
        console.error("sheets sync failed", err);
      }
    }
  }
};
export {
  index_default as default
};
