// The TrustGap seller badge: earned from a verified identity and real completed orders, never bought.
// One place decides the level, so the deal page, the seller's dashboard and (later) the seller's
// profile and Status receipt always agree.
import { identityOk } from './common.js';

// An order counts toward a higher level only if it was at least this much, and each buyer counts once.
export const BADGE_MIN_ORDER_KOBO = 2000 * 100;
export const BADGE_LEVELS = [
  { level: 1, name: 'Verified seller', completed: 0 },
  { level: 2, name: 'Trusted seller', completed: 5 },
  { level: 3, name: 'Top seller', completed: 25 },
];
// Higher levels also need a clean record: no more than 1 dispute decided against the seller for
// every 20 completed orders (5%).
const cleanRecord = (h) => h.decided_against * 20 <= h.completed;

// `history` is sellerHistoryFor()'s { completed, badge_orders, decided_against }. Levels go by
// badge_orders (different buyers, real amounts); the clean-record rule by all completed orders.
export function badgeFor(config, seller, history) {
  const h = { completed: history?.completed || 0, decided_against: history?.decided_against || 0 };
  const counted = history?.badge_orders ?? h.completed;
  if (!identityOk(config, seller) || seller.suspended_at) return { level: 0, name: null, verified_by: null, next: null };
  const earned = BADGE_LEVELS.filter((l) => l.completed <= counted && (l.level === 1 || cleanRecord(h)));
  const now = earned[earned.length - 1];
  const nextLevel = BADGE_LEVELS.find((l) => l.level === now.level + 1);
  return {
    level: now.level,
    name: now.name,
    // What was checked: a registered business's CAC record, or a person's ID.
    verified_by: seller.seller_type === 'business' && seller.verified_business_name ? 'business' : 'id',
    verified_business_name: seller.seller_type === 'business' ? seller.verified_business_name || null : null,
    next: nextLevel
      ? { name: nextLevel.name, completed_target: nextLevel.completed, completed_needed: Math.max(0, nextLevel.completed - counted), record_ok: cleanRecord(h) }
      : null,
  };
}
