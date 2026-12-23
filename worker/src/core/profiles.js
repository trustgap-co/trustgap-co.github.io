// Trust profiles (TRUST_PROFILES = on). A verified seller picks a short handle and gets a public page
// at trustgap.co/s/<handle>: their approved photo, verified name, badge, record and recent receipts.
// It never shows a phone number or bank details, because those are what scammers copy, and it always
// says "Only pay me through a trustgap.co link", so a copied profile gains a scammer nothing.
import { first, all, run } from '../lib/db.js';
import { hit } from '../lib/limits.js';
import { UserError, iso, str, identityOk } from './common.js';
import { sellerHistoryFor } from './deals.js';
import { badgeFor } from './badge.js';
import { publicSellerPhoto } from './seller-photos.js';
import { prettyCode, receiptUrl } from './receipts.js';

export const HANDLE_CHANGES_PER_DAY = 3;
// Names that could pass for TrustGap itself or for a page on the site.
const RESERVED = new Set(['admin', 'api', 'app', 'buyer', 'buyers', 'check', 'help', 'login', 'pay', 'receipt', 'request',
  'rider', 'seller', 'sellers', 'settings', 'signup', 'staff', 'team', 'track', 'verify', 'www', 'mail', 'escrow', 'refund', 'refunds']);
const LOOKS_OFFICIAL = /trust.?gap|official|support|customer.?care|helpdesk|verif/;

export const cleanHandle = (h) => str(h).toLowerCase().replace(/^@+/, '').replace(/^.*\/s\//, '');
export const profileUrl = (ctx, handle) => `${ctx.config.siteUrl}/s/${handle}`;

// What the seller sees in Settings.
export function profileView(ctx, seller) {
  const can = identityOk(ctx.config, seller);
  return {
    on: ctx.config.trustProfiles,
    can,
    why_not: can ? null : 'Verify your identity first. Profiles are for verified sellers only.',
    handle: seller.profile_handle || null,
    url: seller.profile_handle ? profileUrl(ctx, seller.profile_handle) : null,
    suggestion: seller.profile_handle ? null : suggest(seller.business_name),
  };
}

const suggest = (name) => {
  const s = str(name).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24);
  return s.length >= 3 && !RESERVED.has(s) && !LOOKS_OFFICIAL.test(s) ? s : null;
};

export function checkHandle(handle) {
  if (!/^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$/.test(handle) || /[._]{2}/.test(handle)) {
    throw new UserError('Use 3 to 30 letters or numbers. A dot or underscore is fine in the middle.');
  }
  if (RESERVED.has(handle) || LOOKS_OFFICIAL.test(handle)) throw new UserError('That name is kept for TrustGap. Try your business name.');
  if (/\d{7,}/.test(handle.replace(/[._]/g, ''))) throw new UserError('Leave phone numbers out of your profile name.');
}

export async function setHandle(ctx, seller, input) {
  if (!ctx.config.trustProfiles) throw new UserError('Trust profiles aren’t available yet.', 403);
  if (!identityOk(ctx.config, seller)) throw new UserError('Verify your identity first. Profiles are for verified sellers only.', 403);
  const handle = cleanHandle(input.handle);
  if (handle === (seller.profile_handle || '')) return { profile: profileView(ctx, seller) };
  if (handle) checkHandle(handle);
  if (!(await hit(ctx, `profile-handle:${seller.id}`, HANDLE_CHANGES_PER_DAY, 86400))) {
    throw new UserError('You’ve changed your profile name a lot today. Please try again tomorrow.', 429);
  }
  if (handle && (await first(ctx.env, 'SELECT id FROM sellers WHERE profile_handle = ? AND id != ?', handle, seller.id))) {
    throw new UserError('Another seller has that name. Try another one.', 409);
  }
  await run(ctx.env, 'UPDATE sellers SET profile_handle = ?, profile_handle_set_at = ? WHERE id = ?', handle || null, iso(ctx.now()), seller.id);
  return { profile: profileView(ctx, { ...seller, profile_handle: handle || null }) };
}

// The address of a seller's profile, for their payment links (null when there's none).
export const sellerProfileUrl = (ctx, seller) =>
  (ctx.config.trustProfiles && seller.profile_handle && identityOk(ctx.config, seller) && !seller.suspended_at ? profileUrl(ctx, seller.profile_handle) : null);

// The public page.
export async function publicProfile(ctx, rawHandle) {
  const handle = cleanHandle(rawHandle);
  if (!ctx.config.trustProfiles || !handle) return { found: false };
  const seller = await first(ctx.env, 'SELECT * FROM sellers WHERE profile_handle = ?', handle);
  if (!seller || !identityOk(ctx.config, seller)) return { found: false };
  if (seller.suspended_at) return { found: true, paused: true, handle };
  const history = await sellerHistoryFor(ctx, seller);
  const receipts = ctx.config.statusReceipts
    ? await all(ctx.env, "SELECT receipt_code, receipt_item, delivery_state, closed_at FROM orders WHERE seller_id = ? AND receipt_code IS NOT NULL AND status = 'completed' ORDER BY closed_at DESC LIMIT 6", seller.id)
    : [];
  return {
    found: true,
    handle,
    url: profileUrl(ctx, handle),
    // "Buy from …": a buyer request that goes straight to this seller (when buyer requests are on).
    request_url: ctx.config.buyerRequests ? `${ctx.config.siteUrl}/request.html?to=${handle}` : null,
    business_name: seller.business_name,
    seller_type: seller.seller_type,
    // Only a business's CAC-registered name; an individual's legal name stays private.
    registered_name: seller.seller_type === 'business' ? seller.verified_business_name || null : null,
    badge: badgeFor(ctx.config, seller, history),
    photo_url: await publicSellerPhoto(ctx, seller),
    since: seller.created_at,
    record: {
      completed: history.completed,
      paid_orders: history.paid_orders,
      disputes: history.disputes,
      decided_against: history.decided_against,
    },
    receipts: receipts.map((r) => ({ code: prettyCode(r.receipt_code), url: receiptUrl(ctx, r.receipt_code), item: r.receipt_item, state: r.delivery_state, completed_at: r.closed_at })),
  };
}
