// A seller's profile photo or business logo (SELLER_PHOTOS = on). The website crops it to a square and
// shrinks it on the phone; here it is checked to be a JPEG and its hidden details (camera, GPS
// location) are removed. Every new photo waits for the TrustGap team to approve it before buyers see
// it, so nobody can pass off another seller's logo or a stranger's face. The photo never replaces the
// verified name: buyers always see both.
import { first, all, run, insert } from '../lib/db.js';
import { hit } from '../lib/limits.js';
import { parsePhotos } from '../lib/photos.js';
import { photoDataUrl } from '../lib/photo-store.js';
import { UserError, iso } from './common.js';

export const MAX_SELLER_PHOTO_BYTES = 200 * 1024;
export const UPLOADS_PER_DAY = 5;
// Why a photo can be turned down: shown to the seller as is.
export const REJECT_REASONS = {
  not_yours: 'It looks like another business’s logo or someone else’s photo.',
  unclear: 'It’s too blurry, dark or small to make out.',
  contact: 'It shows contact or bank details (phone number, account number, social handle).',
  unsuitable: 'It isn’t suitable for a public profile.',
};


// The address buyers load the approved photo from (null if there's none, or the feature is off).
export const sellerPhotoUrl = (ctx, seller, photo) => (ctx.config.sellerPhotos && seller.photo_id && photo
  ? `${ctx.config.apiUrl}/api/sellers/photos/${seller.photo_id}?v=${photo.sha256.slice(0, 10)}` : null);

export async function publicSellerPhoto(ctx, seller) {
  if (!ctx.config.sellerPhotos || !seller.photo_id) return null;
  const p = await first(ctx.env, "SELECT sha256 FROM seller_photos WHERE id = ? AND status = 'approved'", seller.photo_id);
  return sellerPhotoUrl(ctx, seller, p);
}

// What the seller sees in Settings: the live photo, one waiting for review, or why the last was declined.
export async function sellerPhotoView(ctx, seller) {
  const live = seller.photo_id ? await first(ctx.env, "SELECT id, sha256 FROM seller_photos WHERE id = ? AND status = 'approved'", seller.photo_id) : null;
  const latest = await first(ctx.env, "SELECT * FROM seller_photos WHERE seller_id = ? AND status IN ('pending', 'rejected') ORDER BY id DESC LIMIT 1", seller.id);
  return {
    on: ctx.config.sellerPhotos,
    url: sellerPhotoUrl(ctx, seller, live),
    pending: latest?.status === 'pending' ? { preview: await photoDataUrl(ctx.env, latest), created_at: latest.created_at } : null,
    rejected: latest?.status === 'rejected' && (!live || latest.id > live.id) ? { reason: REJECT_REASONS[latest.reject_reason] || latest.reject_reason, at: latest.reviewed_at } : null,
  };
}

export async function uploadSellerPhoto(ctx, seller, input) {
  if (!ctx.config.sellerPhotos) throw new UserError('Profile photos aren’t available yet.', 403);
  if (!(await hit(ctx, `seller-photo:${seller.id}`, UPLOADS_PER_DAY, 86400))) throw new UserError('You’ve changed your photo a lot today. Please try again tomorrow.', 429);
  const [photo] = await parsePhotos(input.photo, 1);
  if (!photo) throw new UserError('Choose a photo first.');
  if (photo.bytes > MAX_SELLER_PHOTO_BYTES) throw new UserError('That photo is too large. Try another one.');
  const now = iso(ctx.now());
  // Only the newest one waits for review.
  await run(ctx.env, "UPDATE seller_photos SET status = 'replaced' WHERE seller_id = ? AND status = 'pending'", seller.id);
  await insert(ctx.env, 'seller_photos', { seller_id: seller.id, status: 'pending', mime: photo.mime, data: photo.data, sha256: photo.sha256, bytes: photo.bytes, created_at: now });
  return sellerPhotoView(ctx, seller);
}

// Takes the photo off the profile (and drops one waiting for review).
export async function removeSellerPhoto(ctx, seller) {
  await run(ctx.env, "UPDATE seller_photos SET status = 'removed' WHERE seller_id = ? AND status IN ('pending', 'approved')", seller.id);
  await run(ctx.env, 'UPDATE sellers SET photo_id = NULL WHERE id = ?', seller.id);
  return sellerPhotoView(ctx, { ...seller, photo_id: null });
}

// ---------------------------------------------------------------- the team's review
export async function photosToReview(ctx) {
  const rows = await all(ctx.env, `SELECT p.*, s.business_name, s.full_name, s.seller_type, s.verified_business_name, s.identity_verified_at, s.photo_id
    FROM seller_photos p JOIN sellers s ON s.id = p.seller_id WHERE p.status = 'pending' ORDER BY p.id LIMIT 30`);
  return {
    reasons: REJECT_REASONS,
    photos: await Promise.all(rows.map(async (p) => ({
      id: p.id, seller_id: p.seller_id, business_name: p.business_name, full_name: p.full_name, seller_type: p.seller_type || 'individual',
      verified_business_name: p.verified_business_name, identity_verified: Boolean(p.identity_verified_at), replaces_live: Boolean(p.photo_id),
      created_at: p.created_at, preview: await photoDataUrl(ctx.env, p),
    }))),
  };
}

export async function reviewSellerPhoto(ctx, id, { approve, reason }, who) {
  const p = await first(ctx.env, 'SELECT * FROM seller_photos WHERE id = ?', Number(id));
  if (!p || p.status !== 'pending') throw new UserError('This photo has already been dealt with, or was replaced.', 409);
  if (!approve && !REJECT_REASONS[reason]) throw new UserError('Choose why the photo is declined.');
  const now = iso(ctx.now());
  const by = who?.name || 'admin';
  if (approve) {
    await run(ctx.env, "UPDATE seller_photos SET status = 'replaced' WHERE seller_id = ? AND status = 'approved'", p.seller_id);
    await run(ctx.env, "UPDATE seller_photos SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?", by, now, p.id);
    await run(ctx.env, 'UPDATE sellers SET photo_id = ? WHERE id = ?', p.id, p.seller_id);
  } else {
    await run(ctx.env, "UPDATE seller_photos SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", reason, by, now, p.id);
  }
  // The seller hears about it under the bell.
  await insert(ctx.env, 'notifications', {
    seller_id: p.seller_id,
    kind: 'service',
    title: approve ? 'Your profile photo is live' : 'Your profile photo wasn’t approved',
    body: approve ? 'Buyers now see it on your payment links, next to your verified name and TrustGap badge.'
      : `${REJECT_REASONS[reason]} Please add a different one in Settings.`,
    link_url: `${ctx.config.siteUrl}/seller/settings.html#photo`,
    created_at: now,
  });
  return { ok: true };
}

// Serves an approved photo that is still in use.
export async function servePhoto(ctx, id) {
  const p = await first(ctx.env, "SELECT p.mime, p.data, p.sha256, p.in_r2 FROM seller_photos p JOIN sellers s ON s.photo_id = p.id WHERE p.id = ? AND p.status = 'approved'", Number(id));
  return ctx.config.sellerPhotos ? p : null;
}
