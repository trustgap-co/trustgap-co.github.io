// Admin → Orders → "Clear test data": removes the test orders, links and payments so TrustGap can start
// clean before launch. Only while TEST_MODE is on and no live payment key is in use, only for the admin
// (not the Customer Relations Admin), and only with the exact confirmation text. It never touches
// EscrowPay: the sandbox keeps its own test records.
//
// Kept: settings, team accounts and tasks not about an order, announcements, newsletter subscribers,
// the early-access list, CRM notes and tags, check statistics. Seller accounts are kept too, unless
// `sellers` is ticked. Then early-access members' half-fee rewards are counted as not yet given, so a
// member who signs up again gets them back.
import { all } from '../lib/db.js';
import { PHOTO_TABLES, photoKeys, dropUnusedPhotos } from '../lib/photo-store.js';
import { UserError } from './common.js';

export const CLEAR_CONFIRMATION = 'CLEAR TEST DATA';

// Child tables first, so nothing is left pointing at a removed row.
const TRANSACTIONS = [
  'DELETE FROM dispute_photos',
  'DELETE FROM dispatch_photos',
  'DELETE FROM dispute_statements',
  'DELETE FROM disputes',
  'DELETE FROM returns',
  'DELETE FROM order_events',
  'DELETE FROM ledger',
  'DELETE FROM transfer_accounts',
  'DELETE FROM task_notes WHERE task_id IN (SELECT id FROM tasks WHERE order_id IS NOT NULL)',
  'DELETE FROM tasks WHERE order_id IS NOT NULL',
  'DELETE FROM outbox WHERE order_id IS NOT NULL',
  'UPDATE referrals SET order_id = NULL',
  'UPDATE free_deals SET used_on_deal_id = NULL',
  'DELETE FROM orders',
  'DELETE FROM deal_requests',
  'DELETE FROM checkouts',
  'DELETE FROM deal_photos',
  'UPDATE deals SET replaces_deal_id = NULL, copied_from_deal_id = NULL',
  'DELETE FROM deals',
  'DELETE FROM debt_payments',
  'DELETE FROM mock_transactions',
  'DELETE FROM escrow_buyers',
  'DELETE FROM escrowpay_events',
  "DELETE FROM rate_limits WHERE key LIKE 'buyer-id:%'",
  'UPDATE sellers SET amount_owed = 0',
];
const SELLERS = [
  'DELETE FROM template_photos',
  'DELETE FROM seller_photos',
  'DELETE FROM deal_templates',
  'DELETE FROM notifications WHERE seller_id IS NOT NULL',
  'DELETE FROM seller_actions',
  'UPDATE early_access SET seller_rewards = 0',
  'DELETE FROM free_deals',
  'DELETE FROM referrals',
  'DELETE FROM sessions WHERE seller_id IS NOT NULL',
  'DELETE FROM seller_devices',
  'DELETE FROM sellers',
];

export async function testDataCounts(ctx) {
  const n = async (table) => (await all(ctx.env, `SELECT COUNT(*) n FROM ${table}`))[0].n;
  return { orders: await n('orders'), deals: await n('deals'), ledger: await n('ledger'), sellers: await n('sellers') };
}

export async function clearTestData(ctx, { confirm, sellers = false } = {}) {
  if (!ctx.config.testMode) throw new UserError('Test data can only be cleared while TEST_MODE is on.', 403);
  if (ctx.payments.name !== 'mock' && !ctx.payments.isTest) throw new UserError('A live payment key is in use, so nothing can be cleared.', 403);
  if (String(confirm || '').trim() !== CLEAR_CONFIRMATION) throw new UserError(`Type ${CLEAR_CONFIRMATION} to confirm.`);
  const before = await testDataCounts(ctx);
  const sql = [...TRANSACTIONS, ...(sellers ? SELLERS : [])];
  // Pictures in R2 (PHOTOS) are deleted too, once no remaining row uses them.
  const shas = (await Promise.all(PHOTO_TABLES.map((t) => photoKeys(ctx.env, `SELECT sha256, in_r2 FROM ${t}`)))).flat();
  await ctx.env.DB.batch(sql.map((s) => ctx.env.DB.prepare(s)));
  await dropUnusedPhotos(ctx.env, shas);
  return { cleared: before, sellers_removed: Boolean(sellers) };
}
