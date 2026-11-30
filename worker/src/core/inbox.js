// The seller's notifications: the bell in the top bar of their pages. Personal messages (the welcome
// on sign-up) and announcements for sellers (Admin → Announce), newest first. Everything newer than
// `notifications_seen_at` is unread; the newest unread one is also shown as a banner (personal ones
// always; announcements while their banner is live). Read state is on the account, so it follows the
// seller to any phone.
import { all, run, insert } from '../lib/db.js';
import { iso } from './common.js';
import { personalise, firstName } from './announcements.js';

export async function sellerInbox(ctx, seller) {
  const now = iso(ctx.now());
  const seen = seller.notifications_seen_at || '';
  const me = { first_name: firstName(seller.full_name), business_name: seller.business_name };
  const personal = await all(ctx.env, 'SELECT * FROM notifications WHERE seller_id = ? ORDER BY id DESC LIMIT 30', seller.id);
  // Announcements since they joined (or still showing), offers only if they opted in.
  const announced = await all(ctx.env, `SELECT * FROM announcements WHERE stopped_at IS NULL AND audiences LIKE '%"sellers"%'
      AND (created_at >= ? OR ends_at > ?) ${seller.marketing_opt_in_at ? '' : "AND kind = 'service'"} ORDER BY id DESC LIMIT 30`,
    seller.created_at || '', now);
  const items = [
    ...personal.map((n) => ({ key: `n${n.id}`, kind: n.kind === 'welcome' ? 'welcome' : 'service', title: n.title, body: n.body, link_url: n.link_url, created_at: n.created_at, banner: true })),
    ...announced.map((a) => ({ key: `a${a.id}`, kind: a.kind, title: personalise(a.title, me), body: personalise(a.body, me), link_url: a.link_url, created_at: a.created_at,
      banner: a.channels.includes('"banner"') && a.ends_at > now })),
  ].sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : 0)).slice(0, 40)
    .map((x) => ({ ...x, unread: x.created_at > seen }));
  return {
    items,
    unread: items.filter((x) => x.unread).length,
    banner: items.find((x) => x.unread && x.banner) || null,
  };
}

// Read everything up to `upTo` (the newest item the seller has seen), never into the future.
export async function markSeen(ctx, seller, upTo) {
  const now = iso(ctx.now());
  const t = upTo && !Number.isNaN(new Date(upTo).getTime()) ? iso(new Date(upTo)) : now;
  const at = t > now ? now : t;
  await run(ctx.env, 'UPDATE sellers SET notifications_seen_at = ? WHERE id = ? AND (notifications_seen_at IS NULL OR notifications_seen_at < ?)', at, seller.id, at);
  return { seen_at: at };
}

export async function welcomeSeller(ctx, sellerId, businessName, fullName = '') {
  const first = firstName(fullName);
  await insert(ctx.env, 'notifications', {
    seller_id: sellerId,
    kind: 'welcome',
    title: `Welcome to TrustGap, ${businessName}! 🎉`,
    body: `${first ? `Hi ${first}, we’re glad you’re here. ` : ''}Your buyers can now pay ${businessName} safely: their money is held until they have the item, and you’re paid after delivery.\n`
      + 'To get started: add the bank account you want to be paid into, verify your identity, then create your first payment link and share it on WhatsApp or Instagram.\n'
      + 'Notifications from TrustGap will always be here, under the bell.',
    link_url: `${ctx.config.siteUrl}/seller/settings.html`,
    created_at: iso(ctx.now()),
  });
}
