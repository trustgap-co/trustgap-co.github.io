import { first, insert, run, update } from '../lib/db.js';
import { hmac, randomDigits, randomToken, safeEqual, sha256Hex } from '../lib/crypto.js';
import { namesMatch, businessNamesMatch } from '../lib/names.js';
import { looksOfficial } from '../lib/official.js';
import { hit } from '../lib/limits.js';
import { TOS_VERSION, acceptedTerms } from '../lib/terms.js';
import { UserError, iso, str, requireLength, normalisePhone, validEmail, getSeller, identityOk, sandboxName } from './common.js';
import { recordReferral } from './referrals.js';
import { verifyMember, mayCreateSellerAccount } from './early-access.js';
import { welcomeSeller } from './inbox.js';
import { sellerWelcomeEmail } from '../emails/founder.js';
import { firstName } from './announcements.js';

const openRequest = async (ctx, token) => ctx.config.buyerRequests && str(token)
  && Boolean(await first(ctx.env, "SELECT id FROM deal_requests WHERE token = ? AND status = 'open' AND expires_at > ?", str(token), iso(ctx.now())));

// ---------------------------------------------------------------- one-time codes (login by SMS)

// `deliver: false` records a code without sending it (a phone with no account), so the reply and the
// limits are the same whether or not the number has an account.
export async function sendCode(ctx, phone, email = null, { deliver = true } = {}) {
  const { otp } = ctx.config;
  const since = iso(new Date(ctx.now().getTime() - otp.windowMinutes * 60_000));
  const recent = await first(ctx.env, 'SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?', phone, since);
  if (recent.n >= otp.maxPerWindow) {
    throw new UserError(`Too many codes requested. Wait ${otp.windowMinutes} minutes and try again.`, 429);
  }
  if (deliver && !(await hit(ctx, `otp-day:${iso(ctx.now()).slice(0, 10)}`, ctx.config.otpDailyLimit, 86_400))) {
    console.error('Daily SMS budget for login codes reached (OTP_DAILY_LIMIT)');
    throw new UserError('We can’t send codes right now. Please try again later.', 503);
  }
  const code = randomDigits(6);
  await insert(ctx.env, 'otps', {
    phone,
    code_hash: await hmac(ctx.config.appSecret, `otp:${phone}:${code}`),
    expires_at: iso(new Date(ctx.now().getTime() + otp.ttlMinutes * 60_000)),
    created_at: iso(ctx.now()),
  });
  if (!deliver) return {};
  await ctx.notify.send({
    event: 'login_code',
    phone,
    email,
    sms: `Your TrustGap code is ${code}. It expires in ${otp.ttlMinutes} minutes. Never share it with anyone.`,
    emailSubject: 'Your TrustGap login code',
  });
  // In test mode the code is returned so you can sign in without a real SMS.
  return ctx.config.testMode ? { dev_code: code } : {};
}

export async function signup(ctx, input) {
  const fullName = requireLength(input.full_name, 'Full name', 3, 100);
  if (fullName.split(/\s+/).length < 2) throw new UserError('Enter your full name (first and last name), as on your bank account.');
  const businessName = requireLength(input.business_name, 'Business name', 2, 80);
  if (looksOfficial(businessName)) {
    throw new UserError('Choose a business name that isn’t TrustGap’s and doesn’t sound like TrustGap staff (for example “support”, “customer care” or “admin”). Buyers see this name on your payment links.');
  }
  const phone = normalisePhone(input.phone);
  const email = validEmail(input.email);
  const existing = await first(ctx.env, 'SELECT * FROM sellers WHERE phone = ?', phone);
  // An existing account gets a login code instead, and the same reply, so sign-up doesn't reveal
  // which numbers have accounts. Their details aren't changed.
  if (existing?.phone_verified_at) return { phone, ...(await sendCode(ctx, phone, existing.email)) };
  // Invite-only soft launch: a seller a buyer sent a request to may join to fill it in.
  if (!(await mayCreateSellerAccount(ctx, phone)) && !(await openRequest(ctx, input.request))) {
    throw Object.assign(new UserError('TrustGap is open by invitation only until our public launch. Join the early-access list and we’ll let you in as soon as we can.', 403), { code: 'invite_only' });
  }
  if (!acceptedTerms(input)) throw new UserError('Tick the box to accept the TrustGap Terms of Service and Seller Terms. You can’t create an account without accepting them.');
  const terms = { terms_accepted_at: iso(ctx.now()), terms_version: TOS_VERSION };
  const marketing = input.marketing_opt_in === true || input.marketing_opt_in === 'yes' ? iso(ctx.now()) : null;
  const sellerType = sellerTypeOf(input.seller_type);
  if (existing) {
    await update(ctx.env, 'sellers', existing.id, { full_name: fullName, business_name: businessName, email, seller_type: sellerType, marketing_opt_in_at: marketing, ...terms });
  } else {
    const id = await insert(ctx.env, 'sellers', { full_name: fullName, business_name: businessName, phone, email, seller_type: sellerType, marketing_opt_in_at: marketing, ...terms, created_at: iso(ctx.now()) });
    // The first message in their notifications (the bell).
    await welcomeSeller(ctx, id, businessName, fullName);
    // Joined with someone's invite link: remember it and give the welcome free deals.
    await recordReferral(ctx, id, input.ref);
  }
  // The first code proves the phone is theirs, so it goes by SMS only: never to the email just typed in,
  // or anyone could claim someone else's number with their own email.
  return { phone, ...(await sendCode(ctx, phone)) };
}

export async function requestLogin(ctx, input) {
  const phone = normalisePhone(input.phone);
  const seller = await first(ctx.env, 'SELECT * FROM sellers WHERE phone = ?', phone);
  // Same reply whether or not the number has an account (nothing is sent if it hasn't).
  if (!seller) return { phone, ...(await sendCode(ctx, phone, null, { deliver: false })) };
  // The email copy only once the phone is verified (until then, the email is unproven).
  return { phone, ...(await sendCode(ctx, phone, seller.phone_verified_at ? seller.email : null)) };
}

// Checks and uses up the latest code sent to `phone`. Throws if it's wrong, used or expired.
export async function consumeCode(ctx, phone, code) {
  const { otp } = ctx.config;
  const row = await first(
    ctx.env,
    'SELECT * FROM otps WHERE phone = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1',
    phone,
    iso(ctx.now()),
  );
  if (!row) throw new UserError('That code has expired. Request a new one.');
  // Take an attempt before checking, in one statement, so a burst of guesses sent at the same moment
  // can't all get past the limit.
  const took = await run(ctx.env, 'UPDATE otps SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', row.id, otp.maxAttempts);
  if (!took.meta?.changes) throw new UserError('Too many wrong codes. Request a new one.');
  if (!safeEqual(row.code_hash, await hmac(ctx.config.appSecret, `otp:${phone}:${code}`))) {
    const used = (await first(ctx.env, 'SELECT attempts FROM otps WHERE id = ?', row.id))?.attempts ?? otp.maxAttempts;
    throw new UserError(`Wrong code. ${Math.max(0, otp.maxAttempts - used)} attempt(s) left.`);
  }
  const claimed = await run(ctx.env, 'UPDATE otps SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL', iso(ctx.now()), row.id);
  if (claimed.meta.changes !== 1) throw new UserError('That code was already used. Request a new one.');
}

export async function verifyCode(ctx, input) {
  const phone = normalisePhone(input.phone);
  await consumeCode(ctx, phone, str(input.code));
  const seller = await first(ctx.env, 'SELECT * FROM sellers WHERE phone = ?', phone);
  if (!seller) throw new UserError('That code is wrong or has expired. Request a new one.');
  if (!seller.phone_verified_at) {
    await update(ctx.env, 'sellers', seller.id, { phone_verified_at: iso(ctx.now()) });
    // Early-access invites: their own rewards, and a verified friend for whoever invited them.
    try { await verifyMember(ctx, phone); } catch (err) { console.error('early-access verify', err.message); }
    // The founder's welcome email, once, when the account becomes real.
    if (seller.email) {
      const mail = sellerWelcomeEmail(ctx, { firstName: firstName(seller.full_name), businessName: seller.business_name });
      await ctx.notify.send({ event: 'seller_welcome_email', email: seller.email, sms: mail.text, emailSubject: mail.subject, emailHtml: mail.html });
    }
  }
  const token = await createSession(ctx, { sellerId: seller.id });
  try { await noteDevice(ctx, seller, input.device, input.user_agent); } catch (err) { console.error('device note', err.message); }
  return { token };
}

// ---------------------------------------------------------------- security alerts

const watTime = (d) => d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const deviceLabel = (ua) => {
  const u = String(ua || '');
  if (/iPhone/.test(u)) return 'an iPhone';
  if (/iPad/.test(u)) return 'an iPad';
  if (/Android/.test(u)) return 'an Android phone';
  if (/Windows/.test(u)) return 'a Windows computer';
  if (/Mac OS X|Macintosh/.test(u)) return 'a Mac';
  if (/Linux/.test(u)) return 'a Linux computer';
  return 'a new phone or browser';
};

// A text or email and a note under the bell, for something the seller should know happened to their
// account. Says how to react, and repeats that TrustGap never asks for their code.
async function securityAlert(ctx, seller, { event, subject, text }) {
  const full = `${text} If this wasn't you, contact TrustGap support now at ${ctx.config.siteUrl}/contact.html. TrustGap will never ask you for your login code.`;
  await ctx.notify.send({ event, phone: seller.phone, email: seller.email, emailSubject: subject, sms: `TrustGap: ${full}` });
  await insert(ctx.env, 'notifications', {
    seller_id: seller.id, kind: 'service', title: subject, body: full, link_url: `${ctx.config.siteUrl}/seller/settings.html`, created_at: iso(ctx.now()),
  });
}

// Logging in on a phone or browser this seller hasn't used before: tell them. Sellers with no device
// on record yet (the first login after this was added) are simply recorded, so nobody gets a false alarm.
async function noteDevice(ctx, seller, rawDevice, userAgent) {
  const device = str(rawDevice);
  const now = iso(ctx.now());
  const known = await first(ctx.env, 'SELECT COUNT(*) n FROM seller_devices WHERE seller_id = ?', seller.id);
  const hash = /^[A-Za-z0-9_-]{16,64}$/.test(device) ? await sha256Hex(`${seller.id}:${device}`) : null;
  const seen = hash && (await first(ctx.env, 'SELECT id FROM seller_devices WHERE seller_id = ? AND device_hash = ?', seller.id, hash));
  if (seen) { await run(ctx.env, 'UPDATE seller_devices SET last_seen_at = ? WHERE id = ?', now, seen.id); return; }
  const label = deviceLabel(userAgent);
  if (hash) await insert(ctx.env, 'seller_devices', { seller_id: seller.id, device_hash: hash, label, first_seen_at: now, last_seen_at: now });
  if (known.n > 0) {
    await securityAlert(ctx, seller, {
      event: 'login_new_device', subject: 'New login to your TrustGap account',
      text: `Someone logged in to your seller account on ${label} at ${watTime(ctx.now())}.`,
    });
  }
}

// ---------------------------------------------------------------- sessions (bearer tokens)

export async function createSession(ctx, { sellerId = null, isAdmin = false, staffId = null }) {
  const token = randomToken(32);
  const hours = isAdmin || staffId ? 12 : ctx.config.sessionDays * 24;
  await insert(ctx.env, 'sessions', {
    token_hash: await sha256Hex(token),
    seller_id: sellerId,
    is_admin: isAdmin,
    ...(staffId ? { staff_id: staffId } : {}),
    expires_at: iso(new Date(ctx.now().getTime() + hours * 3_600_000)),
    created_at: iso(ctx.now()),
  });
  return token;
}

export async function authenticate(ctx, request) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!m) return null;
  return first(ctx.env, 'SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', await sha256Hex(m[1]), iso(ctx.now()));
}

export async function logout(ctx, session) {
  if (session) await run(ctx.env, 'DELETE FROM sessions WHERE token_hash = ?', session.token_hash);
}

export async function adminLogin(ctx, input) {
  const { env } = ctx;
  const windowStart = iso(new Date(ctx.now().getTime() - 15 * 60_000));
  const fails = JSON.parse((await first(env, "SELECT value FROM meta WHERE key = 'admin_fails'"))?.value || '[]').filter((t) => t > windowStart);
  if (fails.length >= 10) throw new UserError('Too many attempts. Try again in 15 minutes.', 429);
  const fail = async (message) => {
    fails.push(iso(ctx.now()));
    await run(env, "INSERT INTO meta (key, value) VALUES ('admin_fails', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(fails));
    throw new UserError(message, 401);
  };
  if (!ctx.config?.adminPassword || !safeEqual(str(input.password), ctx.config.adminPassword)) await fail('Wrong password.');
  // Two steps, like sellers and team members: the password, then a code texted to ADMIN_ALERT_PHONE.
  // (Without ADMIN_ALERT_PHONE it's the password alone, and the settings check warns about it.)
  const phone = ctx.config.adminAlertPhone ? normalisePhone(ctx.config.adminAlertPhone) : null;
  if (!phone) return { token: await createSession(ctx, { isAdmin: true }) };
  // The way in if SMS is down or the phone is lost: ADMIN_RECOVERY_CODE (a Cloudflare secret only you know).
  if (str(input.recovery_code)) {
    const recovery = String(env.ADMIN_RECOVERY_CODE || '').trim();
    if (!recovery || recovery.length < 12 || !safeEqual(str(input.recovery_code), recovery)) await fail('That recovery code is wrong.');
    await ctx.notify.send({ event: 'admin_recovery_used', phone,
      sms: 'TrustGap: someone just logged in to admin with the recovery code. If this wasn’t you, change ADMIN_PASSWORD and ADMIN_RECOVERY_CODE in Cloudflare now.' });
    return { token: await createSession(ctx, { isAdmin: true }) };
  }
  const key = `admin:${phone}`;
  if (!str(input.code)) {
    const since = iso(new Date(ctx.now().getTime() - 15 * 60_000));
    if ((await first(env, 'SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?', key, since)).n >= 3) {
      throw new UserError('Too many codes requested. Wait 15 minutes, or use your recovery code.', 429);
    }
    const code = randomDigits(6);
    await insert(env, 'otps', { phone: key, code_hash: await hmac(ctx.config.appSecret, `otp:${key}:${code}`),
      expires_at: iso(new Date(ctx.now().getTime() + ctx.config.otp.ttlMinutes * 60_000)), created_at: iso(ctx.now()) });
    await ctx.notify.send({ event: 'admin_login_code', phone,
      sms: `Your TrustGap admin login code is ${code}. It expires in ${ctx.config.otp.ttlMinutes} minutes. If you didn’t just log in, change your admin password now.` });
    return { needs_code: true, phone_hint: `••••${phone.slice(-4)}`, ...(ctx.config.testMode ? { dev_code: code } : {}) };
  }
  try {
    await consumeCode(ctx, key, str(input.code));
  } catch (err) {
    await fail(err.message);
  }
  return { token: await createSession(ctx, { isAdmin: true }) };
}

// ---------------------------------------------------------------- seller profile

// An individual (verified with their NIN, paid to an account in their own name) or a registered
// business (verified with its CAC number, paid to an account in the business's name).
export const SELLER_TYPES = ['individual', 'business'];
export const COMPANY_TYPES = { rc: 'Limited company (RC)', bn: 'Business name (BN)', it: 'Incorporated trustees (IT)', lp: 'Limited partnership (LP)', llp: 'Limited liability partnership (LLP)' };
const sellerTypeOf = (v) => (str(v).toLowerCase() === 'business' ? 'business' : 'individual');

export { identityOk };

export function sellerView(s, config) {
  return {
    id: s.id,
    full_name: s.full_name,
    business_name: s.business_name,
    phone: s.phone,
    email: s.email,
    pickup_address: s.pickup_address,
    pickup_state: s.pickup_state,
    payout: s.payout_verified_at
      ? { bank_name: s.payout_bank_name, account_number: s.payout_account_number, account_name: s.payout_account_name }
      : null,
    identity_verified: config ? identityOk(config, s) : Boolean(s.identity_verified_at),
    identity_verified_at: s.identity_verified_at,
    identity_needs_renewal: Boolean(config && s.identity_verified_at && !identityOk(config, s)),
    id_type: s.id_type,
    seller_type: s.seller_type || 'individual',
    verified_business_name: s.verified_business_name || null,
    company_type: s.cac_company_type || null,
    id_attempts_left: Math.max(0, 3 - (s.id_attempts || 0)),
    amount_owed: s.amount_owed,
    marketing_opt_in: Boolean(s.marketing_opt_in_at),
    suspended: Boolean(s.suspended_at),
    suspend_reason: s.suspended_at ? s.suspend_reason : null,
    suspended_at: s.suspended_at,
  };
}

export async function setPayoutAccount(ctx, seller, input) {
  const bankCode = str(input.bank_code);
  const accountNumber = str(input.account_number);
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError('Account number must be 10 digits.');
  const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw new UserError('Choose your bank.');
  let accountName;
  try {
    ({ accountName } = await ctx.payments.resolveAccount({ bankCode, accountNumber }));
  } catch (err) {
    throw new UserError(err.locked ? err.message : `Payout account: ${err.message}`, err.locked ? 503 : 400);
  }
  if (sandboxName(ctx, accountName)) {
    // EscrowPay sandbox account ("SIMULATED ACCOUNT ####"): EscrowPay checks the name itself.
  } else if (seller.seller_type === 'business') {
    if (!seller.verified_business_name) {
      throw new UserError('Verify your business with its CAC number first. Then add the business’s bank account.');
    }
    if (!businessNamesMatch(seller.verified_business_name, accountName)) {
      throw new UserError(
        `That account belongs to "${accountName}", which does not match your registered business "${seller.verified_business_name}". Payouts can only go to an account in the business’s name.`,
      );
    }
  } else if (!namesMatch(seller.full_name, accountName)) {
    throw new UserError(
      `That account belongs to "${accountName}", which does not match your registered name "${seller.full_name}". Payouts can only go to an account in your own name.`,
    );
  }
  const replaced = seller.payout_account_number && (seller.payout_account_number !== accountNumber || seller.payout_bank_code !== bankCode);
  await update(ctx.env, 'sellers', seller.id, {
    payout_bank_code: bankCode,
    payout_bank_name: bank.name,
    payout_account_number: accountNumber,
    payout_account_name: accountName,
    payout_verified_at: iso(ctx.now()),
  });
  if (replaced) {
    await securityAlert(ctx, seller, {
      event: 'payout_account_changed', subject: 'Your payout account was changed',
      text: `Your payout account was changed to ${bank.name} ••••${accountNumber.slice(-4)} at ${watTime(ctx.now())}. Payouts now go there.`,
    });
  }
  return sellerView(await getSeller(ctx, seller.id), ctx.config);
}

// Identity check: an individual's NIN (with Monnify, or with EscrowPay when payments go through it),
// or a registered business's CAC number (EscrowPay). Each completed check costs money, so a seller gets
// config.maxIdentityAttempts tries; outages on the provider's side don't count. After that, admin can
// verify the seller by hand (not with EscrowPay, which must verify every seller itself).
export async function verifyIdentity(ctx, seller, input) {
  if (identityOk(ctx.config, seller)) throw new UserError('Your identity is already verified.');
  const max = ctx.config.maxIdentityAttempts;
  if (seller.id_attempts >= max) {
    throw new UserError(`You have used all ${max} verification attempts. Contact TrustGap support to finish verification.`, 429);
  }
  const sellerType = sellerTypeOf(input.seller_type ?? seller.seller_type);
  const used = async () => {
    await run(ctx.env, 'UPDATE sellers SET id_attempts = id_attempts + 1 WHERE id = ?', seller.id);
    const left = max - seller.id_attempts - 1;
    return left > 0 ? ` You have ${left} attempt${left > 1 ? 's' : ''} left.` : ' That was your last attempt. Please contact TrustGap support.';
  };
  const check = async (query, label) => {
    try {
      return await ctx.identity.verify({ ...query, email: seller.email, phone: seller.phone });
    } catch (err) {
      if (err.retryable) throw new UserError(`${label} unavailable: ${err.message}`, 503);
      throw new UserError(`${label} failed: ${err.message}.${await used()}`);
    }
  };

  if (sellerType === 'business') {
    if (ctx.identity.name === 'monnify') throw new UserError('Business verification isn’t available yet. Verify as an individual with your NIN, or contact TrustGap support.', 503);
    const cac = str(input.cac_number).toUpperCase().replace(/^(RC|BN|IT|LP|LLP)[\s-]*/, '').replace(/\s/g, '');
    if (!/^\d{4,9}$/.test(cac)) throw new UserError('Enter the CAC registration number (the digits after RC or BN).');
    const companyType = str(input.company_type).toLowerCase();
    if (!COMPANY_TYPES[companyType]) throw new UserError('Choose the type of registration (RC, BN, IT, LP or LLP).');
    const biz = await check({ idType: 'business', idNumber: cac, companyType, name: seller.business_name }, 'Business check');
    const businessName = String(biz.companyName || biz.fullName || '').trim().toUpperCase();
    if (!businessName) throw new UserError(`The CAC record has no business name. Please contact TrustGap support.${await used()}`);
    if (biz.companyStatus && !/active/i.test(biz.companyStatus) || /inactive/i.test(biz.companyStatus || '')) {
      throw new UserError(`The CAC record shows this business as "${biz.companyStatus}". Only active businesses can sell on TrustGap.${await used()}`);
    }
    // A personal payout account no longer fits: payouts go to an account in the business's name.
    const keepPayout = seller.payout_verified_at && businessNamesMatch(businessName, seller.payout_account_name);
    await update(ctx.env, 'sellers', seller.id, {
      seller_type: 'business',
      cac_number: cac.slice(-4).padStart(cac.length, '•'),
      cac_company_type: companyType,
      verified_business_name: businessName,
      id_type: 'cac',
      id_last4: cac.slice(-4),
      id_verified_name: businessName,
      id_provider_ref: biz.providerRef || null,
      escrow_party_id: biz.partyId || null,
      escrow_payout_account_id: null,
      escrow_payout_account_for: null,
      identity_verified_at: iso(ctx.now()),
      ...(keepPayout ? {} : { payout_verified_at: null }),
    });
    return sellerView(await getSeller(ctx, seller.id), ctx.config);
  }

  const nin = str(input.nin ?? input.id_number).replace(/\s/g, '');
  if (!/^\d{11}$/.test(nin)) throw new UserError('Your NIN is 11 digits.');
  const dob = str(input.dob);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new UserError('Enter your date of birth.');
  const person = await check({ idType: 'nin', idNumber: nin, dob, name: seller.full_name }, 'Identity check');
  const officialName = person.fullName || [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ');
  if (!sandboxName(ctx, officialName) && !namesMatch(seller.full_name, officialName)) {
    throw new UserError(`This NIN is registered to a different name. It must match your account name "${seller.full_name}".${await used()}`);
  }
  if (person.dob && person.dob !== dob) {
    throw new UserError(`The date of birth does not match the NIN record.${await used()}`);
  }
  // Back to individual (from a business): a business payout account no longer fits.
  const keepPayout = seller.payout_verified_at && namesMatch(seller.full_name, seller.payout_account_name);
  await update(ctx.env, 'sellers', seller.id, {
    seller_type: 'individual',
    id_type: 'nin',
    id_last4: nin.slice(-4),
    id_verified_name: officialName.toUpperCase(),
    id_provider_ref: person.providerRef || null,
    escrow_party_id: person.partyId || null,
    escrow_payout_account_id: null,
    escrow_payout_account_for: null,
    verified_business_name: null,
    identity_verified_at: iso(ctx.now()),
    ...(keepPayout ? {} : { payout_verified_at: null }),
  });
  return sellerView(await getSeller(ctx, seller.id), ctx.config);
}
