// Risky or contradictory settings, in plain words, for the admin (never shown publicly).
// "danger": real people could be misled or money handled wrongly. "warn": fix before launch.
export function settingsCheck(ctx) {
  const { env, config } = ctx;
  const out = [];
  const add = (level, text) => out.push({ level, text });
  const live = !config.testMode;
  if (ctx.payments.blocked) add('danger', `Payments are switched off: ${ctx.payments.blocked}`);
  if (ctx.identity.blocked) add('danger', ctx.identity.blocked);
  const key = String(env.FLW_SECRET_KEY || '').trim();
  if (config.testMode && ctx.payments.name === 'flutterwave' && key.startsWith('FLWSECK-') && !key.startsWith('FLWSECK_TEST')) {
    add('danger', 'A live Flutterwave key is in use while TEST_MODE is true: pages say “no real money moves”, but it does. Set TEST_MODE = false, or use your test key.');
  }
  if (ctx.payments.name === 'mock' && ctx.logistics.live) add('warn', 'Fez is live (FEZ_API_BASE has no “sandbox”) while payments are simulated. Delivery prices are real; courier bookings are refused so no real rider is sent for a test order.');
  if (ctx.payments.name === 'flutterwave' && !env.FLW_WEBHOOK_HASH) add('warn', 'FLW_WEBHOOK_HASH isn’t set, so Flutterwave’s payment notifications are ignored (payments are still checked on return and by the timers).');
  if (ctx.payments.name === 'escrowpay') {
    if (config.testMode && !ctx.payments.isTest && !ctx.payments.blocked) add('danger', 'A live EscrowPay key is in use while TEST_MODE is true: pages say “no real money moves”, but it does. Set TEST_MODE = false, or use your test key (sk_test_…).');
    if (!env.ESCROWPAY_WEBHOOK_SECRET) add('warn', 'ESCROWPAY_WEBHOOK_SECRET isn’t set, so EscrowPay’s notifications are refused (payments, payouts and refunds are still checked by the timers every 5 minutes). Copy the signing secret from the EscrowPay dashboard → Webhooks.');
    if (env.SETTLEMENT_HOURS && Number(env.SETTLEMENT_HOURS) > 0) add('warn', `SETTLEMENT_HOURS is ${env.SETTLEMENT_HOURS}: that was Flutterwave’s next-day settlement. EscrowPay holds the money at the bank already, so delete it (or set 0) and sellers are paid as soon as the buyer accepts.`);
  }
  if (String(env.RESEND_API_KEY || '').trim()) {
    const from = String(env.EMAIL_FROM || '').trim();
    if (!from) add('warn', 'RESEND_API_KEY is set but EMAIL_FROM isn’t, so emails come from onboarding@resend.dev and Resend only delivers them to your own Resend sign-in address. Verify your domain in Resend, then set EMAIL_FROM, e.g. TrustGap <hello@your-domain>.');
    else if (/resend\.dev/i.test(from)) add('warn', `EMAIL_FROM is ${from}: Resend only delivers that to your own Resend sign-in address. Verify your domain in Resend and use an address on it.`);
  }
  if (live) {
    if (String(env.APP_SECRET || '').length < 32) add('danger', 'APP_SECRET is shorter than 32 characters. Use a long random value.');
    if (String(config.adminPassword || '').length < 12) add('danger', 'ADMIN_PASSWORD is missing or shorter than 12 characters.');
    for (const [k, v] of [['SITE_URL', config.siteUrl], ['API_URL', config.apiUrl]]) {
      if (!/^https:\/\//.test(v) || /localhost|127\.0\.0\.1/.test(v)) add('danger', `${k} is “${v}”: it must be your real https:// address.`);
    }
    if (ctx.logistics.name === 'manual') add('warn', 'Deliveries use your own riders (LOGISTICS_PROVIDER = manual). Fine for the pilot; switch to fez when ready.');
    if (!env.MAKE_WEBHOOK_URL && !env.KUDISMS_API_KEY) add('warn', 'Neither KUDISMS_API_KEY nor MAKE_WEBHOOK_URL is set, so no SMS are sent.');
    if (!env.MAKE_WEBHOOK_URL && !env.RESEND_API_KEY) add('warn', 'Neither RESEND_API_KEY nor MAKE_WEBHOOK_URL is set, so no emails are sent.');
  }
  // Older settings typed into Cloudflare still win over the new defaults.
  // The one-fee pricing (4%, at least ₦1,000, at most ₦30,000): old fee variables would override it.
  for (const [k, want] of [['FEE_PERCENT', '4'], ['FEE_MIN_NAIRA', '1000'], ['FEE_CAP_NAIRA', '30000'], ['FEE_TIER_NAIRA', ''], ['FEE_PERCENT_ABOVE', '']]) {
    if (env[k] !== undefined && String(env[k]).trim() !== want) add('warn', `${k} is set to ${env[k]}, which changes the TrustGap fee (4% of the item, at least ₦1,000, at most ₦30,000). Delete it under Settings → Variables.`);
  }
  for (const k of ['PROCESSING_PERCENT', 'PROCESSING_CAP_NAIRA', 'PAYOUT_FEE_NAIRA']) {
    if (env[k] !== undefined) add('warn', `${k} is no longer used: the payment partner’s charges now come out of the TrustGap fee. You can delete it under Settings → Variables.`);
  }
  if (env.MAX_DEAL_NAIRA && Number(env.MAX_DEAL_NAIRA) < 1000000) add('warn', `MAX_DEAL_NAIRA is set to ${env.MAX_DEAL_NAIRA}, below the new ₦1,000,000. Delete it (or set 1000000) under Settings → Variables.`);
  if (!config.adminAlertPhone) add('warn', 'ADMIN_ALERT_PHONE isn’t set, so the admin login is a password only. Set it to your phone number and the admin login will also need a code texted to you.');
  else if (String(env.ADMIN_RECOVERY_CODE || '').trim().length < 12) add('warn', 'Add a secret ADMIN_RECOVERY_CODE (at least 12 characters, kept somewhere safe offline). It lets you log in to admin if the SMS code can’t reach you.');
  if (config.payByTransfer && !config.adminAlertPhone) add('warn', 'Pay by bank transfer is on but ADMIN_ALERT_PHONE isn’t set, so you won’t get an SMS when a buyer sends the wrong amount. Check Admin → Orders → payments to check, or set ADMIN_ALERT_PHONE.');
  if (env.KUDISMS_API_KEY && !String(env.KUDISMS_SENDER_ID || '').trim()) add('warn', 'KUDISMS_SENDER_ID isn’t set, so SMS use the sender ID “TrustGap”. Set it to your approved sender ID.');
  if (!env.LEADS_WEBHOOK_URL) add('warn', 'LEADS_WEBHOOK_URL isn’t set, so survey and early-access answers aren’t forwarded to your Google Sheet.');
  return out;
}
