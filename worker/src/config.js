// Settings come from wrangler.toml [vars] and `wrangler secret put` (see SETUP.md).
export function loadConfig(env) {
  const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
  // Names typed into the Cloudflare dashboard often pick up a capital letter or a trailing space.
  const choice = (v, d) => String(v ?? '').trim().toLowerCase() || d;
  // "24-48" → [24, 48]
  const range = (v, d) => { const m = String(v ?? '').match(/^\s*(\d+)\s*-\s*(\d+)\s*$/); return m ? [Number(m[1]), Number(m[2])] : d; };
  const testMode = env.TEST_MODE !== 'false';
  // EscrowPay: bank transfer only, money held at the bank and released with no settlement wait.
  const escrowPay = choice(env.PAYMENT_PROVIDER, 'mock') === 'escrowpay';
  if (!env.APP_SECRET && !testMode) throw new Error('APP_SECRET must be set when TEST_MODE is false');
  return {
    testMode,
    appSecret: env.APP_SECRET || 'dev-only-insecure-secret',
    adminPassword: env.ADMIN_PASSWORD || (testMode ? 'admin' : ''),
    siteUrl: String(env.SITE_URL || 'http://localhost:8080').replace(/\/$/, ''),
    apiUrl: String(env.API_URL || 'http://localhost:8787').replace(/\/$/, ''),
    // Logo on Flutterwave's checkout page: a public square PNG/JPG. Defaults to the website's icon.
    checkoutLogoUrl: String(env.CHECKOUT_LOGO_URL || '').trim()
      || `${String(env.SITE_URL || 'http://localhost:8080').replace(/\/$/, '')}/assets/favicon.png`,
    paymentProvider: choice(env.PAYMENT_PROVIDER, 'mock'),
    logisticsProvider: choice(env.LOGISTICS_PROVIDER, 'manual'),
    // With EscrowPay, sellers (and buyers) are verified by EscrowPay itself: it holds the money only for
    // people it has verified, so IDENTITY_PROVIDER follows the payment provider.
    identityProvider: escrowPay ? 'escrowpay' : choice(env.IDENTITY_PROVIDER, 'mock'),
    // Buyers verify once (NIN or BVN with date of birth) before their first payment. EscrowPay requires it.
    // BUYER_VERIFICATION = true tries it with the simulator in test mode.
    buyerVerification: escrowPay || String(env.BUYER_VERIFICATION || '').trim().toLowerCase() === 'true',
    // Card checkout (Flutterwave or the simulator). EscrowPay takes bank transfers only.
    cardPayments: !escrowPay,
    requireSellerId: env.REQUIRE_SELLER_ID !== 'false',
    // The TrustGap fee: one percentage of the item price (FEE_PERCENT, 4%), at least FEE_MIN_NAIRA
    // (₦1,000) and at most FEE_CAP_NAIRA (₦30,000; 0 = no cap). TrustGap pays its payment partner's
    // charges out of it. FEE_TIER_NAIRA + FEE_PERCENT_ABOVE can set a lower rate above a price (unset: none).
    fee: {
      percent: num(env.FEE_PERCENT, 4),
      tierKobo: num(env.FEE_TIER_NAIRA, 0) * 100,
      percentAbove: env.FEE_PERCENT_ABOVE ? Number(env.FEE_PERCENT_ABOVE) : null,
      minKobo: num(env.FEE_MIN_NAIRA, 1000) * 100,
      maxKobo: num(env.FEE_CAP_NAIRA, 30000) * 100,
    },
    // Delivery is TrustGap's own service, priced as the courier's cost plus a handling margin
    // (DELIVERY_MARGIN_PERCENT, at least DELIVERY_MARGIN_MIN_NAIRA, at most DELIVERY_MARGIN_CAP_NAIRA), for Fez
    // and your own riders alike. Shown as one delivery fee; the ledger keeps cost and margin apart.
    deliveryMargin: {
      percent: num(env.DELIVERY_MARGIN_PERCENT, 15),
      capKobo: num(env.DELIVERY_MARGIN_CAP_NAIRA, 2000) * 100,
      minKobo: num(env.DELIVERY_MARGIN_MIN_NAIRA, 500) * 100,
    },
    // Dispute fee, paid by whoever TrustGap finds at fault: DISPUTE_FEE_PERCENT of the item price,
    // between DISPUTE_FEE_MIN_NAIRA and DISPUTE_FEE_NAIRA. DISPUTE_FEE_NAIRA = 0 switches it off.
    disputeFee: {
      maxKobo: num(env.DISPUTE_FEE_NAIRA, 15000) * 100,
      percent: num(env.DISPUTE_FEE_PERCENT, 4),
      minKobo: num(env.DISPUTE_FEE_MIN_NAIRA, 1000) * 100,
    },
    // What the payment partner keeps, for the ledger's costs (customers never see it; it comes out of
    // the TrustGap fee). EscrowPay: 1.5% of the payment (1.25% above ₦250,000), ₦150 per payment, and
    // ₦40 for the payout (₦70 above ₦50,000). Flutterwave: 2% capped at ₦2,000, and ₦57.79 per transfer.
    processing: escrowPay
      ? { percent: 1.5, tierKobo: 250000_00, percentAbove: 1.25, capKobo: 0, fixedKobo: 15000, payoutSmallKobo: 4000, payoutLargeKobo: 7000, payoutTierKobo: 50000_00 }
      : { percent: 2, tierKobo: 0, percentAbove: 2, capKobo: 200000, fixedKobo: 0, payoutSmallKobo: 5779, payoutLargeKobo: 5779, payoutTierKobo: 0 },
    // Taken off every refund: what the payment partner charges to send it (REFUND_FEE_NAIRA ₦40 up to
    // ₦50,000, REFUND_FEE_LARGE_NAIRA ₦70 above). The buyer accepts this before paying.
    refundFee: {
      smallKobo: Math.round(num(env.REFUND_FEE_NAIRA, 40) * 100),
      largeKobo: Math.round(num(env.REFUND_FEE_LARGE_NAIRA, 70) * 100),
      tierKobo: 50000_00,
    },
    // Flutterwave settles collections into the wallet T+1, so seller payouts wait this long after payment.
    // EscrowPay holds the buyer's money at the bank from the moment it arrives, so there is no wait.
    settlementHours: num(env.SETTLEMENT_HOURS, escrowPay ? 0 : 24),
    maxTransferAttempts: 3,
    maxIdentityAttempts: 3,
    // Largest deal a seller can create themselves; above it they contact support, and the admin can
    // raise the limit for that seller (Admin → Sellers).
    // Cloudflare Turnstile (the "are you a person?" check) on login codes, buyer requests, checkout and
    // the assistant: on once TURNSTILE_SECRET_KEY (a Secret) is set. TURNSTILE_SITE_KEY is public.
    turnstile: {
      secret: String(env.TURNSTILE_SECRET_KEY || '').trim(),
      siteKey: String(env.TURNSTILE_SITE_KEY || '').trim(),
    },
    // The assistant (chat bubble): on once ANTHROPIC_API_KEY is set (ASSISTANT = off switches it off).
    assistant: {
      enabled: Boolean(String(env.ANTHROPIC_API_KEY || '').trim()) && String(env.ASSISTANT || '').trim().toLowerCase() !== 'off',
      model: String(env.ASSISTANT_MODEL || 'claude-haiku-5-5').trim(),
      dailyLimit: Math.max(1, num(env.ASSISTANT_DAILY_LIMIT, 1500)),
    },
    // Google reviews: the "Leave a review" link everywhere; the home page shows reviews once
    // GOOGLE_PLACES_API_KEY (secret) and GOOGLE_PLACE_ID are set.
    googleReviews: {
      reviewUrl: String(env.GOOGLE_REVIEW_URL || 'https://g.page/r/CdA_kBeEHhQSECE/review').trim(),
      placeId: String(env.GOOGLE_PLACE_ID || '').trim(),
      apiKey: String(env.GOOGLE_PLACES_API_KEY || '').trim(),
      cacheMinutes: Math.max(0, num(env.GOOGLE_REVIEWS_CACHE_MINUTES, 60)),
    },
    maxDealKobo: num(env.MAX_DEAL_NAIRA, 1000000) * 100,
    // The item price must be at least this many times the delivery fee, so a buyer who refuses a
    // correct item has paid enough to cover both delivery trips. 0 turns the rule off.
    minPriceDeliveryMultiple: num(env.MIN_PRICE_DELIVERY_MULTIPLE, 2),
    // Delivery prices used when LOGISTICS_PROVIDER=manual (your own riders). With Fez, the price
    // comes from Fez's /order/cost for the buyer's state instead.
    manualDelivery: {
      sameStateKobo: num(env.DELIVERY_SAME_STATE_NAIRA, 3000) * 100,
      otherStateKobo: num(env.DELIVERY_OTHER_STATE_NAIRA, 6000) * 100,
      vatPercent: num(env.DELIVERY_VAT_PERCENT, 7.5),
    },
    // Early-access code: 50% off the TrustGap fee on one deal per seller account and one order per
    // buyer phone number, until the end date (inclusive, Lagos time) or until it has been used
    // PROMO_MAX_USES times. Leave PROMO_CODE empty to switch the offer off.
    promo: {
      code: String(env.PROMO_CODE ?? 'EARLYGAP').trim().toUpperCase(),
      endsAt: env.PROMO_ENDS === '' ? null : new Date(`${env.PROMO_ENDS || '2027-02-28'}T23:59:59+01:00`),
      maxUses: num(env.PROMO_MAX_USES, 1000),
    },
    // Photos of the item and its packaging the seller must take before booking the courier (2 or 3;
    // DISPATCH_PHOTOS = 0 switches the requirement off, the seller can still add up to 3).
    dispatchPhotos: Math.min(3, Math.max(0, num(env.DISPATCH_PHOTOS, 2))),
    // The default inspection window on a new link; the seller can choose 12 hours to 3 days.
    inspectionHours: [12, 24, 48, 72].includes(num(env.INSPECTION_HOURS, 24)) ? num(env.INSPECTION_HOURS, 24) : 24,
    // Referrals (core/referrals.js). REFERRALS = "off" switches the programme off.
    // Invite-only soft launch: with SOFT_LAUNCH = on, only early-access members the admin lets in can
    // create a seller account (core/early-access.js). Turn it off at the public launch.
    softLaunch: String(env.SOFT_LAUNCH || '').trim().toLowerCase() === 'on',
    // Buyer-started deals (core/requests.js): BUYER_REQUESTS = on lets a buyer start a deal and send
    // the seller a request link. Off by default.
    buyerRequests: String(env.BUYER_REQUESTS || '').trim().toLowerCase() === 'on',
    // Seller profile photos / logos, checked by the team before buyers see them (core/seller-photos.js).
    sellerPhotos: String(env.SELLER_PHOTOS || '').trim().toLowerCase() === 'on',
    // Status receipts for completed orders, and their public check page (core/receipts.js).
    statusReceipts: String(env.STATUS_RECEIPTS || '').trim().toLowerCase() === 'on',
    trustProfiles: String(env.TRUST_PROFILES || '').trim().toLowerCase() === 'on',
    buyerReceipts: String(env.BUYER_RECEIPTS || '').trim().toLowerCase() === 'on',
    // Early-access invites (core/early-access.js): rewards per friend who becomes a real user.
    earlyAccess: { sellerCap: Math.max(0, num(env.EA_INVITE_SELLER_CAP, 5)), buyerCap: Math.max(0, num(env.EA_INVITE_BUYER_CAP, 3)) },
    referrals: {
      on: String(env.REFERRALS || 'on').trim().toLowerCase() !== 'off',
      welcomeDeals: num(env.REFERRAL_WELCOME_DEALS, 2),
      rewardDeals: num(env.REFERRAL_REWARD_DEALS, 1),
      minOrderKobo: num(env.REFERRAL_MIN_ORDER_NAIRA, 10000) * 100,
      creditDays: num(env.REFERRAL_CREDIT_DAYS, 90),
      ambassadorAt: num(env.REFERRAL_AMBASSADOR_AT, 5),
    },
    // Buyer referrals (core/buyer-referrals.js): a buyer invites buyers or sellers with their code and earns
    // 50% off their share of the TrustGap fee on a later order. Starts when EARLYGAP ends (PROMO_ENDS),
    // or on BUYER_REFERRALS_START (YYYY-MM-DD). BUYER_REFERRALS = "off" switches it off.
    buyerReferrals: {
      on: String(env.BUYER_REFERRALS || 'on').trim().toLowerCase() !== 'off',
      startsAt: /^\d{4}-\d{2}-\d{2}$/.test(String(env.BUYER_REFERRALS_START || '').trim())
        ? new Date(`${String(env.BUYER_REFERRALS_START).trim()}T00:00:00+01:00`)
        : env.PROMO_ENDS === '' ? null : new Date(new Date(`${env.PROMO_ENDS || '2027-02-28'}T23:59:59+01:00`).getTime() + 1000),
      rewardDeals: num(env.BUYER_REFERRAL_REWARDS, 1),
    },
    // Delivery estimates (lib/eta.js), from the courier's timelines: same state 24-48 hours after pickup
    // (up to 72 for remote areas), another state 3-7 working days. ETA_BUSY_UNTIL (YYYY-MM-DD) shows a
    // "busy season, allow a little longer" note until that day (Fez's Ember season ends 31 Jan 2027).
    eta: {
      sameStateHours: range(env.ETA_SAME_STATE_HOURS, [24, 48]),
      sameStateRemoteHours: num(env.ETA_SAME_STATE_REMOTE_HOURS, 72),
      otherStateWorkingDays: range(env.ETA_OTHER_STATE_WORKING_DAYS, [3, 7]),
      busyUntil: env.ETA_BUSY_UNTIL === '' ? null : new Date(`${env.ETA_BUSY_UNTIL || '2027-01-31'}T23:59:59+01:00`),
    },
    // Customer relations members may decide disputes only on orders up to this (the Customer Relations
    // Admin and the admin decide any). Dispute alerts go to ADMIN_ALERT_PHONE and the CR Admin.
    teamDisputeCapKobo: num(env.TEAM_DISPUTE_CAP_NAIRA, 200000) * 100,
    adminAlertPhone: String(env.ADMIN_ALERT_PHONE || '').trim(),
    paymentTimeoutMinutes: num(env.PAYMENT_TIMEOUT_MINUTES, 60),
    // Pay by bank transfer: a temporary account number for each order (Flutterwave dynamic virtual
    // accounts). On by default with the simulator; with Flutterwave, set PAY_BY_TRANSFER = true once
    // Flutterwave has confirmed virtual accounts are on for your account.
    payByTransfer: escrowPay || (String(env.PAY_BY_TRANSFER ?? '').trim() === ''
      ? choice(env.PAYMENT_PROVIDER, 'mock') === 'mock'
      : String(env.PAY_BY_TRANSFER).trim().toLowerCase() === 'true'),
    // What Flutterwave's checkout offers buyers ("card", "card, ussd", …). Empty = everything on the
    // account. Defaults to card only when pay by bank transfer is on.
    checkoutPaymentOptions: (() => {
      const set = String(env.CHECKOUT_PAYMENT_OPTIONS ?? '').trim().toLowerCase();
      if (set === 'all') return null;
      if (set) return set;
      const transfer = String(env.PAY_BY_TRANSFER ?? '').trim() === '' ? choice(env.PAYMENT_PROVIDER, 'mock') === 'mock' : String(env.PAY_BY_TRANSFER).trim().toLowerCase() === 'true';
      return transfer ? 'card' : null;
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
    transferAccountName: String(env.TRANSFER_ACCOUNT_NAME || 'TrustGap').trim().slice(0, 50),
    pinMaxAttempts: 5,
    otp: { ttlMinutes: 10, maxAttempts: 5, maxPerWindow: 3, windowMinutes: 15 },
    // Most login/sign-up code SMS sent in a day, across everyone: a cap on SMS spending if abused.
    otpDailyLimit: num(env.OTP_DAILY_LIMIT, 300),
    sessionDays: 30,
    riderLinkDays: 14,
    // How long the buyer has to hand a returned item to the courier before TrustGap staff step in.
    returnPickupDays: num(env.RETURN_PICKUP_DAYS, 3),
  };
}
