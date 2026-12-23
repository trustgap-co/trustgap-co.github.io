import { photosToReview, reviewSellerPhoto } from '../core/seller-photos.js';
import { lockedBuyers, resetBuyerChecks } from '../core/buyers.js';
import { clearTestData, testDataCounts } from '../core/testdata.js';
import { recentQuestions } from '../assistant/assistant.js';
import { sequenceOverview, saveStep, deleteStep, moveStep, testStep } from '../core/sequence.js';
import { crmDashboard, sellerPipeline, listContacts, contactDetail, addNote, setTags, addFollowUp, completeFollowUp, emailContact, previewGroupEmail, sendGroupEmail, grantEarlyAccess, mergeContacts, stopSequence } from '../core/crm.js';
import { topReferrers } from '../core/referrals.js';
import { topBuyerInviters } from '../core/buyer-referrals.js';
import { topEarlyInviters, importMembers } from '../core/early-access.js';
import { deliveryEstimate } from '../lib/eta.js';
import { first, all, update, insert } from '../lib/db.js';
import { nairaToKobo, formatNaira } from '../lib/money.js';
import { UserError, notFound } from '../lib/http.js';
import { verifyLink } from '../lib/crypto.js';
import { requireAccess } from '../core/access.js';
import { DISPUTE_CATEGORIES, FINDINGS, getOrder, getDeal, getSeller, trackUrl, iso, str } from '../core/common.js';
import { adminLogin, authenticate } from '../core/sellers.js';
import { decisionLogCsv, decisionPatterns } from '../core/decisions.js';
import { resolveDispute, dispatchPhotoDetails, sendTransfer, applyDeliveryUpdate, verifyDeliveryPin, syncCourierStatus, evidenceDetails, revealCourierCode, DELIVERY_LABELS } from '../core/orders.js';
import { runJobs } from '../core/jobs.js';
import { suspendSeller, unsuspendSeller, sellerHistory } from '../core/suspension.js';
import { healthReport } from './public.js';
import { createContext } from '../context.js';
import { settingsCheck } from '../lib/settings-check.js';
import { addStatement, openCase, caseView } from '../core/statements.js';
import { activeReturn, isOpenReturn, returnView, verifyReturnPin, applyReturnUpdate, receiveReturn, cancelReturn, syncReturnStatus, bookPickupReturn, RETURN_LABELS } from '../core/returns.js';
import { dealPhotos } from '../core/deals.js';
import { syncSheets } from '../providers/sheets.js';
import { hit } from '../lib/limits.js';
import { resolvePaymentReview, reviewList } from '../core/transfers.js';
import { previewAnnouncement, sendAnnouncement, testAnnouncement, listAnnouncements, stopAnnouncement, sendQueued, AUDIENCES, CHANNELS } from '../core/announcements.js';
import { alertPaymentDecision } from '../core/alerts.js';
import { kudiConfigured, balance as kudiBalance, sendSms as kudiSend } from '../providers/notify/kudisms.js';
import { saveBalance } from '../providers/notify/make.js';
import { normalisePhone } from '../core/common.js';


// A rider link is either a delivery ("rider-<order id>") or a pickup return ("return-<return id>").
async function riderJob(ctx, token) {
  const data = await verifyLink(ctx.config.appSecret, token, ctx.now());
  const invalid = () => new UserError('This rider link is invalid or has expired.', 404);
  if (data?.startsWith('return-')) {
    const ret = await first(ctx.env, 'SELECT * FROM returns WHERE id = ?', Number(data.slice(7)));
    if (!ret) throw invalid();
    return { order: await getOrder(ctx, ret.order_id), ret };
  }
  const id = data?.startsWith('rider-') ? Number(data.slice(6)) : null;
  const order = id && (await getOrder(ctx, id));
  if (!order) throw invalid();
  return { order, ret: null };
}
async function riderOrder(ctx, token) {
  const { order, ret } = await riderJob(ctx, token);
  if (ret) throw new UserError('This is a return link.');
  return order;
}


// Date filters for the admin lists: ?from=YYYY-MM-DD&to=YYYY-MM-DD (Lagos days, both included) and
// ?order=oldest (newest first otherwise). Returns SQL bits for a table alias's created_at.
function dateRange(url, col) {
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
  const from = day(url.searchParams.get('from'));
  const to = day(url.searchParams.get('to'));
  const start = from ? new Date(`${from}T00:00:00+01:00`).toISOString() : '0000';
  const end = to ? new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 86_400_000).toISOString() : '9999';
  const dir = url.searchParams.get('order') === 'oldest' ? 'ASC' : 'DESC';
  return { where: `${col} >= ? AND ${col} < ?`, args: [start, end], order: `${col} ${dir}, ${col.split('.')[0]}.id ${dir}`, from, to };
}

export function riderRoutes(r) {
  r.get('/api/rider/:token', async ({ ctx, params }) => {
    const { order: o, ret: returnJob } = await riderJob(ctx, params.token);
    const d = await getDeal(ctx, o.deal_id);
    const s = await getSeller(ctx, o.seller_id);
    const seller = { name: s.business_name, phone: s.phone, address: d.pickup_address };
    const buyer = { name: o.buyer_name, phone: o.buyer_phone, address: o.delivery_address, landmark: o.delivery_landmark };
    // On a delivery link, a door refusal turns the job into taking the parcel back to the seller.
    const ret = returnJob || (await activeReturn(ctx, o.id));
    const doorReturn = !returnJob && ret?.kind === 'door' ? await returnView(ctx, ret) : null;
    return {
      order: {
        mode: returnJob ? 'return' : 'delivery',
        // An open case the rider can add their account to (e.g. the buyer reported the refusal first).
        case: !returnJob && (await openCase(ctx, o.id)) ? { open: true, mine: (await caseView(ctx, await openCase(ctx, o.id), { viewer: 'rider' })).statements.filter((x) => x.party === 'rider') } : null,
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
        dropoff: returnJob ? seller : buyer,
      },
    };
  });
  r.post('/api/rider/:token/status', async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    if (ret) await applyReturnUpdate(ctx, ret, { status: body.status, note: body.note, actor: 'rider' });
    else if (body.status === 'refused' && order.status === 'disputed' && (await openCase(ctx, order.id))) {
      // The buyer already reported it: the rider's refusal is their side of the same case.
      await addStatement(ctx, order, { party: 'rider', body: str(body.note) || 'Buyer refused the parcel at the door.', parcel: 'rider' });
      return { ok: true, added_to_case: true };
    } else await applyDeliveryUpdate(ctx, order, { status: body.status, note: body.note, actor: 'rider' });
    return { ok: true };
  });
  r.post('/api/rider/:token/statement', async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    if (ret) throw new UserError('Use the delivery link to add your account.');
    await addStatement(ctx, order, { party: 'rider', body: body.body, parcel: body.parcel || null });
    return { ok: true };
  });
  // The seller's return PIN, entered by the rider when handing the item back.
  r.post('/api/rider/:token/return-pin', async ({ ctx, params, body }) => {
    const { order, ret } = await riderJob(ctx, params.token);
    const job = ret || (await activeReturn(ctx, order.id));
    if (!isOpenReturn(job)) throw new UserError('There is no return to confirm on this link.');
    await verifyReturnPin(ctx, job, body.pin, 'rider');
    return { ok: true };
  });
  r.post('/api/rider/:token/pin', async ({ ctx, params, body }) => {
    await verifyDeliveryPin(ctx, await riderOrder(ctx, params.token), body.pin, 'rider');
    return { ok: true };
  });
}

// The ledger's segments (kinds of entry), for Admin → Ledger.
const PROBLEM_STATUSES = "('failed', 'held', 'needs_attention', 'owed')";
export const LEDGER_SEGMENTS = {
  in: { label: 'Money in', note: 'Buyer payments received', kinds: ['collected'] },
  out: { label: 'Paid out', note: 'Seller payouts and buyer refunds', kinds: ['seller_payout', 'buyer_refund'] },
  revenue: { label: 'TrustGap revenue', note: 'TrustGap fees, delivery margin, dispute fees', kinds: ['platform_fee', 'delivery_margin', 'dispute_fee'] },
  costs: { label: 'Costs', note: 'Courier (delivery and returns), payment processing and identity checks', kinds: ['delivery_cost', 'return_cost', 'processing_fee', 'id_check'] },
  giveaways: { label: 'Giveaways', note: 'TrustGap fee discounts: referral half-fee deals and early-access codes', kinds: ['fee_waived'] },
  other: { label: 'Other', note: 'Kept from dispute decisions, refund transfer fees, and seller debts recovered', kinds: ['platform_retained', 'debt_recovered', 'refund_fee'] },
  problems: { label: 'Needs attention', note: 'Failed, held or owed entries', kinds: [] },
};

export function adminRoutes(r) {
  r.post('/api/admin/login', ({ ctx, body }) => adminLogin(ctx, body));

  // The admin's pages and actions. Those marked { cr: true } are also open to the Customer Relations
  // Admin (see core/access.js); `who` says who is acting, for the records.
  const admin = (handler, opts = {}) => async (args) => handler({ ...args, who: await requireAccess(args.ctx, args.request, opts) });

  r.get('/api/admin/me', admin(async ({ who }) => ({ role: who.role, name: who.name }), { cr: true }));

  r.get('/api/admin/orders', admin(async ({ ctx, url }) => {
    const status = url.searchParams.get('status') || '';
    const range = dateRange(url, 'o.created_at');
    const orders = await all(
      ctx.env,
      `SELECT o.id, o.ref, o.status, o.amount, o.buyer_name, o.created_at, o.payment_review IS NOT NULL AS to_check, d.item_title, s.business_name
       FROM orders o JOIN deals d ON d.id = o.deal_id JOIN sellers s ON s.id = o.seller_id
       WHERE ((? = '' AND o.status != 'cancelled') OR o.status = ? OR (? = 'payment_review' AND o.payment_review IS NOT NULL)) AND ${range.where} ORDER BY ${range.order} LIMIT 500`,
      status,
      status,
      status,
      ...range.args,
    );
    const counts = Object.fromEntries((await all(ctx.env, 'SELECT status, COUNT(*) n FROM orders GROUP BY status')).map((x) => [x.status, x.n]));
    counts.payment_review = (await first(ctx.env, 'SELECT COUNT(*) n FROM orders WHERE payment_review IS NOT NULL')).n;
    return { orders, counts };
  }, { cr: true }));

  r.get('/api/admin/orders/:id', admin(async ({ ctx, params, who }) => {
    const o = await getOrder(ctx, Number(params.id));
    if (!o) throw notFound('Order not found.');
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
        payment_review: reviewList(o),
      },
      // Bank transfer account numbers given for this order (newest first).
      transfer_accounts: await all(ctx.env, 'SELECT bank_name, account_number, account_name, amount, status, expires_at, created_at FROM transfer_accounts WHERE order_id = ? ORDER BY id DESC', o.id),
      deal: d,
      photos: await dealPhotos(ctx, d),
      // What the seller photographed going into the box, to compare with the listing and the buyer's photos.
      dispatch_photos: await dispatchPhotoDetails(ctx, o.id),
      findings: FINDINGS,
      seller: {
        id: s.id, business_name: s.business_name, full_name: s.full_name, phone: s.phone, email: s.email,
        payout_bank_name: s.payout_bank_name,
        // The Customer Relations Admin sees only the last 4 digits.
        payout_account_number: who.role === 'admin' ? s.payout_account_number : s.payout_account_number && `••••${s.payout_account_number.slice(-4)}`,
        identity_verified: Boolean(s.identity_verified_at), amount_owed: s.amount_owed,
      },
      disputes: await Promise.all((await all(ctx.env, 'SELECT * FROM disputes WHERE order_id = ? ORDER BY id', o.id)).map(async (x) => ({
        ...x,
        category_label: DISPUTE_CATEGORIES[x.category] || x.category,
        photos: await evidenceDetails(ctx, x.id),
        case: await caseView(ctx, x),
      }))),
      return: await (async () => {
        const ret = await activeReturn(ctx, o.id);
        return ret && {
          ...(await returnView(ctx, ret)),
          courier: ret.courier, delivery_ref: ret.delivery_ref, rider_url: ret.rider_url, courier_status: ret.courier_status,
          pin_attempts: ret.pin_attempts, cost: ret.cost,
          overdue: Boolean(ret.deadline_at && ['booked', 'attempt_failed'].includes(ret.status) && new Date(ret.deadline_at) < ctx.now()),
        };
      })(),
      ledger: await all(ctx.env, 'SELECT * FROM ledger WHERE order_id = ? ORDER BY id', o.id),
      events: await all(ctx.env, 'SELECT * FROM order_events WHERE order_id = ? ORDER BY id', o.id),
      messages: await all(ctx.env, 'SELECT * FROM outbox WHERE order_id = ? ORDER BY id', o.id),
    };
  }, { cr: true }));

  // The decision log (core/decisions.js): every decided dispute as fixed fields, as a CSV file, and the
  // patterns in it (which report + finding nearly always ends the same way).
  r.get('/api/admin/disputes/decisions.csv', admin(({ ctx }) => decisionLogCsv(ctx), { cr: true }));
  r.get('/api/admin/disputes/patterns', admin(({ ctx }) => decisionPatterns(ctx), { cr: true }));

  // The admin and the Customer Relations Admin decide any dispute, whatever the amount; recorded under their name.
  r.post('/api/admin/disputes/:id/resolve', admin(async ({ ctx, params, body, who }) =>
    ({ ok: true, ...(await resolveDispute(ctx, Number(params.id), body, { by: who.actor })) }), { cr: true }));

  const adminReturn = async (ctx, id) => {
    const ret = await first(ctx.env, 'SELECT * FROM returns WHERE id = ?', Number(id));
    if (!ret) throw notFound('Return not found.');
    return ret;
  };
  // For when the seller has the item but no PIN was entered (e.g. they confirmed by phone).
  // A payment that didn't fit (wrong amount, or paid twice): accept it (covers the deal; extra refunded) or refund it.
  r.post('/api/admin/orders/:id/payment-review', admin(async ({ ctx, params, body, who }) => {
    const by = who.role === 'admin' ? 'admin' : `team:${who.name || who.role}`;
    const result = await resolvePaymentReview(ctx, Number(params.id), { tx_ref: body.tx_ref, action: body.action }, by);
    await alertPaymentDecision(ctx, result.order, { by, action: body.action });
    return { order_status: result.order.status, payment_review: reviewList(result.order) };
  }, { cr: true }));
  r.post('/api/admin/returns/:id/received', admin(async ({ ctx, params }) => {
    if (!(await receiveReturn(ctx, await adminReturn(ctx, params.id), 'admin'))) throw new UserError('This return is already closed.');
    return { ok: true };
  }, { cr: true }));
  // Staff book a collection from the buyer by hand (e.g. the buyer still has a refused parcel and no
  // return was started, or a courier error stopped the automatic booking).
  r.post('/api/admin/orders/:id/book-return', admin(async ({ ctx, params }) => {
    const order = await getOrder(ctx, Number(params.id));
    if (!order) throw notFound('Order not found.');
    if (!['disputed', 'shipping'].includes(order.status) || !order.dispatched_at) throw new UserError('A return can only be booked for a shipped order under review.');
    const ret = await bookPickupReturn(ctx, order, { parcelWithBuyer: true });
    return { ok: true, return_id: ret.id };
  }, { cr: true }));
  r.post('/api/admin/returns/:id/cancel', admin(async ({ ctx, params, body }) => {
    await cancelReturn(ctx, await adminReturn(ctx, params.id), body.note);
    return { ok: true };
  }, { cr: true }));
  r.post('/api/admin/returns/:id/sync-courier', admin(async ({ ctx, params }) => {
    const st = await syncReturnStatus(ctx, await adminReturn(ctx, params.id));
    return { status: st?.raw || 'no update' };
  }, { cr: true }));

  r.get('/api/admin/disputes', admin(async ({ ctx, url }) => ({
    disputes: (await all(
      ctx.env,
      `SELECT x.*, o.ref FROM disputes x JOIN orders o ON o.id = x.order_id WHERE ${dateRange(url, 'x.created_at').where}
       ORDER BY ${dateRange(url, 'x.created_at').order} LIMIT 500`, ...dateRange(url, 'x.created_at').args,
    )).map((x) => ({ ...x, category_label: DISPUTE_CATEGORIES[x.category] || x.category })),
  }), { cr: true }));

  r.get('/api/admin/sellers', admin(async ({ ctx, url }) => ({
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
       FROM sellers s WHERE ${dateRange(url, 's.created_at').where} ORDER BY ${dateRange(url, 's.created_at').order} LIMIT 500`,
      iso(ctx.now()), ...dateRange(url, 's.created_at').args,
    )).map(async (s) => ({ ...s, history: await sellerHistory(ctx, s.id) }))),
    top_referrers: await topReferrers(ctx),
    top_buyer_inviters: await topBuyerInviters(ctx),
    top_early_inviters: await topEarlyInviters(ctx),
  }), { cr: true }));

  r.post('/api/admin/sellers/:id', admin(async ({ ctx, params, body, who }) => {
    const id = Number(params.id);
    if (body.action === 'suspend') return { ok: true, ...(await suspendSeller(ctx, id, { reason: body.reason, by: who.role === 'admin' ? 'admin' : who.name })) };
    // The Customer Relations Admin may suspend in an emergency; everything else here is the admin's.
    if (who.role !== 'admin') throw new UserError('Only the admin can do this. You can suspend a seller; the admin lifts it.', 403);
    if (body.action === 'unsuspend') return { ok: true, ...(await unsuspendSeller(ctx, id, { reason: body.reason })) };
    // A higher deal limit for one seller (a high-value deal arranged through support). Empty resets it.
    if (body.action === 'limit') {
      if (!(await getSeller(ctx, id))) throw notFound('Seller not found.');
      const limit = body.limit === '' || body.limit == null ? null : nairaToKobo(body.limit);
      if (limit !== null && (!limit || limit <= ctx.config.maxDealKobo)) throw new UserError(`Enter an amount above the normal limit of ${formatNaira(ctx.config.maxDealKobo)}, or leave it empty to go back to it.`);
      await update(ctx.env, 'sellers', id, { deal_limit: limit });
      await insert(ctx.env, 'seller_actions', { seller_id: id, action: 'limit', reason: limit ? `Deals up to ${formatNaira(limit)}${body.reason ? ` · ${String(body.reason).slice(0, 300)}` : ''}` : 'Back to the normal limit', actor: 'admin', created_at: iso(ctx.now()) });
      return { ok: true };
    }
    const fields = {
      verify: { identity_verified_at: iso(ctx.now()), id_type: 'manual' },
      settled: { amount_owed: 0 },
      // Three more identity checks (each one costs TrustGap a fee).
      reset_attempts: { id_attempts: 0 },
    }[body.action];
    if (!fields) throw new UserError('Unknown action.');
    if (body.action === 'verify' && ctx.config.identityProvider === 'escrowpay') {
      throw new UserError('With EscrowPay, every seller must be verified by EscrowPay itself. Ask the seller to verify in Settings, and give them more tries (Reset ID attempts) if they have run out.');
    }
    if (!(await getSeller(ctx, id))) throw notFound('Seller not found.');
    await update(ctx.env, 'sellers', id, fields);
    return { ok: true };
  }, { cr: true }));

  // Seller profile photos waiting to be checked (the admin and the Customer Relations Admin).
  r.get('/api/admin/seller-photos', admin(({ ctx }) => photosToReview(ctx), { cr: true }));
  r.post('/api/admin/seller-photos/:id', admin(({ ctx, params, body, who }) => reviewSellerPhoto(ctx, params.id, { approve: body.approve === true, reason: body.reason }, who), { cr: true }));

  r.get('/api/admin/outbox', admin(async ({ ctx, url }) => {
    const range = dateRange(url, 'm.created_at');
    return { messages: await all(ctx.env, `SELECT m.* FROM outbox m WHERE ${range.where} ORDER BY ${range.order} LIMIT 500`, ...range.args) };
  }, { cr: true }));

  // The ledger, in segments (?segment=…): what came in, what went out, what TrustGap earned, what it
  // cost, what it gave away, and entries that need attention. Each segment's total covers the chosen
  // dates (all time when none), counting only money that actually moved or is due.
  r.get('/api/admin/ledger', admin(async ({ ctx, url }) => {
    const range = dateRange(url, 'l.created_at');
    const seg = LEDGER_SEGMENTS[url.searchParams.get('segment')] ? url.searchParams.get('segment') : 'all';
    const segWhere = seg === 'all' ? '1 = 1' : seg === 'problems' ? `l.status IN ${PROBLEM_STATUSES}` : `l.kind IN (${LEDGER_SEGMENTS[seg].kinds.map((k) => `'${k}'`).join(', ')})`;
    const counted = "l.status NOT IN ('failed', 'cancelled')";
    const segmentTotals = await Promise.all(Object.entries(LEDGER_SEGMENTS).map(async ([key, s]) => {
      const where = key === 'problems' ? `l.status IN ${PROBLEM_STATUSES}` : `l.kind IN (${s.kinds.map((k) => `'${k}'`).join(', ')}) AND ${counted}`;
      const r = await first(ctx.env, `SELECT COALESCE(SUM(l.amount), 0) total, COUNT(*) n FROM ledger l WHERE ${where} AND ${range.where}`, ...range.args);
      return { key, label: s.label, note: s.note, total: r.total, count: r.n };
    }));
    return {
    held: (await first(ctx.env, "SELECT COALESCE(SUM(amount),0) t FROM orders WHERE status IN ('paid','shipping','delivered','disputed')")).t,
    segment: seg,
    segments: segmentTotals,
    // Totals for the chosen dates (all time when no dates are chosen), in this segment.
    totals: await all(ctx.env, `SELECT l.kind, l.status, SUM(l.amount) total FROM ledger l WHERE ${segWhere} AND ${range.where} GROUP BY l.kind, l.status ORDER BY l.kind`, ...range.args),
    entries: await all(ctx.env, `SELECT l.*, o.ref FROM ledger l LEFT JOIN orders o ON o.id = l.order_id WHERE ${segWhere} AND ${range.where} ORDER BY ${range.order} LIMIT 1000`, ...range.args),
    sheets_synced_at: (await first(ctx.env, "SELECT value FROM meta WHERE key = 'sheets_synced_at'"))?.value || null,
    };
  }));

  r.post('/api/admin/ledger/:id/retry', admin(async ({ ctx, params }) => ({ entry: await sendTransfer(ctx, Number(params.id), { manual: true }) })));
  r.post('/api/admin/orders/:id/sync-courier', admin(async ({ ctx, params }) => {
    const o = await getOrder(ctx, Number(params.id));
    if (!o) throw notFound('Order not found.');
    const st = await syncCourierStatus(ctx, o);
    return { status: st ? st.raw : 'No courier status (manual rider, or not booked yet).' };
  }, { cr: true }));

  // Tells Fez where to send parcel status updates (Fez → POST /webhooks/store).
  r.post('/api/admin/courier/register-webhook', admin(async ({ ctx }) => {
    if (!ctx.logistics.registerWebhook) throw new UserError('Webhooks are only needed with LOGISTICS_PROVIDER=fez.');
    const url = `${ctx.config.apiUrl}/webhooks/fez`;
    await ctx.logistics.registerWebhook(url);
    return { registered: url };
  }));

  r.post('/api/admin/jobs', admin(async ({ ctx }) => ({ result: await runJobs(ctx) })));
  // Test mode only: what test data there is, and clearing it before launch (core/testdata.js).
  r.get('/api/admin/test-data', admin(async ({ ctx }) => ({ can_clear: ctx.config.testMode && (ctx.payments.name === 'mock' || ctx.payments.isTest), ...(await testDataCounts(ctx)) })));
  r.post('/api/admin/test-data/clear', admin(({ ctx, body }) => clearTestData(ctx, { confirm: body.confirm, sellers: body.sellers === true })));
  // Full health details and risky settings (the public /api/health only says ok or not).
  r.get('/api/admin/health', admin(async ({ ctx }) => {
    let warnings;
    try {
      warnings = settingsCheck(createContext(ctx.env));
    } catch (err) {
      warnings = [{ level: 'danger', text: err.message }];
    }
    return { ...(await healthReport(ctx)), warnings };
  }));
  // KudiSMS credit left (Admin → Messages). Low credit means texts stop going out.
  r.get('/api/admin/sms-balance', admin(async ({ ctx }) => {
    if (!kudiConfigured(ctx.env)) return { configured: false, via: ctx.env.MAKE_WEBHOOK_URL ? 'make' : null };
    const base = { configured: true, via: 'kudisms', route: String(ctx.env.KUDISMS_ROUTE || 'corporate').toLowerCase(), sender_id: ctx.env.KUDISMS_SENDER_ID || 'TrustGap' };
    const lastSeen = JSON.parse((await first(ctx.env, "SELECT value FROM meta WHERE key = 'kudisms_balance'"))?.value || 'null');
    const result = (balanceText, extra = {}) => {
      const amount = balanceText == null ? null : Number(String(balanceText).replace(/[^\d.]/g, ''));
      // KudiSMS can send long decimals (983.3499999999999): show naira and kobo only.
      const shown = amount == null || Number.isNaN(amount) ? balanceText : amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return { ...base, balance: shown, amount: amount == null ? null : Math.round(amount * 100) / 100, low: amount != null && amount < 2000, ...extra };
    };
    try {
      const b = await kudiBalance(ctx.env);
      if (b.balance != null) return result(b.balance, { live: true });
      // The balance reply had no balance we could read: use the one from the last SMS sent.
      return lastSeen ? result(lastSeen.balance, { as_of: lastSeen.at, fields: b.fields, said: b.said }) : result(null, { fields: b.fields, said: b.said });
    } catch (err) {
      return lastSeen ? result(lastSeen.balance, { as_of: lastSeen.at, error: err.message }) : { ...base, error: err.message };
    }
  }, { cr: true }));
  // A test SMS sent straight away, showing KudiSMS's exact reply (to find why codes aren't arriving).
  r.post('/api/admin/sms-test', admin(async ({ ctx, body }) => {
    if (!kudiConfigured(ctx.env)) throw new UserError('KudiSMS isn’t connected (KUDISMS_API_KEY is missing).');
    const phone = normalisePhone(body.phone);
    try {
      const sent = await kudiSend(ctx.env, phone, 'TrustGap test message. If you got this, SMS is working.');
      if (sent.balance) await saveBalance(ctx.env, sent.balance, ctx.now()).catch(() => {});
      return { ok: true, phone, cost: sent.cost, balance: sent.balance, reply: sent.reply };
    } catch (err) {
      return { ok: false, phone, error: err.message };
    }
  }, { cr: true }));
  // Announcements to sellers, buyers and team members (the admin and the Customer Relations Admin).
  r.get('/api/admin/announcements', admin(async ({ ctx }) => ({ announcements: await listAnnouncements(ctx), audiences: AUDIENCES, channels: CHANNELS }), { cr: true }));
  // ---------------------------------------------------------------- CRM (core/crm.js)
  // The admin and the Customer Relations Admin; group emails are the admin's only.
  const crm = { cr: true };
  r.get('/api/admin/crm', admin(({ ctx }) => crmDashboard(ctx), crm));
  r.get('/api/admin/crm/pipeline', admin(({ ctx }) => sellerPipeline(ctx), crm));
  r.get('/api/admin/crm/contacts', admin(({ ctx, url }) => listContacts(ctx, Object.fromEntries(url.searchParams)), crm));
  r.get('/api/admin/crm/contact', admin(({ ctx, url }) => contactDetail(ctx, url.searchParams.get('key')), crm));
  r.post('/api/admin/crm/contact/note', admin(({ ctx, body, who }) => addNote(ctx, body.key, body, who), crm));
  r.post('/api/admin/crm/contact/tags', admin(({ ctx, body }) => setTags(ctx, body.key, body), crm));
  r.post('/api/admin/crm/contact/follow-up', admin(({ ctx, body, who }) => addFollowUp(ctx, body.key, body, who), crm));
  r.post('/api/admin/crm/contact/follow-up/done', admin(({ ctx, body, who }) => completeFollowUp(ctx, body.key, body.task_id, who), crm));
  r.post('/api/admin/crm/contact/email', admin(async ({ ctx, body, who }) => {
    if (!(await hit(ctx, `crm-email:${who.actor}`, 100, 86_400))) throw new UserError('That’s 100 emails today. Try again tomorrow.', 429);
    return emailContact(ctx, body.key, body, who);
  }, crm));
  // Buyers who used up today's identity checks (core/buyers.js), and resetting a phone number.
  // What people ask the assistant (masked), newest first.
  r.get('/api/admin/assistant', admin(async ({ ctx }) => ({ enabled: ctx.config.assistant.enabled, model: ctx.config.assistant.model, questions: await recentQuestions(ctx) }), crm));
  r.get('/api/admin/buyer-checks', admin(async ({ ctx }) => ({ buyers: await lockedBuyers(ctx) }), crm));
  r.post('/api/admin/buyer-checks/reset', admin(({ ctx, body }) => resetBuyerChecks(ctx, body.phone), crm));
  // Soft launch: only the admin lets people in.
  // Duplicates on the early-access list, and the email sequence (core/sequence.js).
  r.post('/api/admin/crm/import', admin(async ({ ctx, body }) => {
    if (!(await hit(ctx, 'crm-import', 600, 86_400))) throw new UserError('That’s enough importing for today. Try again tomorrow.', 429);
    return importMembers(ctx, body.rows, { dryRun: body.dry_run === true });
  }));
  r.post('/api/admin/crm/merge', admin(({ ctx, body, who }) => mergeContacts(ctx, body.keep, body.drop, who), crm));
  r.post('/api/admin/crm/contact/sequence', admin(({ ctx, body, who }) => stopSequence(ctx, body.key, body.stop === true, who), crm));
  r.get('/api/admin/crm/sequence', admin(({ ctx }) => sequenceOverview(ctx), crm));
  r.post('/api/admin/crm/sequence/steps', admin(({ ctx, body, who }) => saveStep(ctx, null, body, who)));
  r.post('/api/admin/crm/sequence/steps/:id', admin(({ ctx, params, body, who }) => saveStep(ctx, params.id, body, who)));
  r.post('/api/admin/crm/sequence/steps/:id/delete', admin(({ ctx, params }) => deleteStep(ctx, params.id)));
  r.post('/api/admin/crm/sequence/steps/:id/move', admin(({ ctx, params, body }) => moveStep(ctx, params.id, body.dir)));
  r.post('/api/admin/crm/sequence/test', admin(async ({ ctx, body }) => {
    if (!(await hit(ctx, 'ea-sequence-test', 20, 86_400))) throw new UserError('That’s 20 test emails today. Try again tomorrow.', 429);
    return testStep(ctx, body);
  }));
  r.post('/api/admin/crm/contact/early-access-grant', admin(({ ctx, body, who }) => grantEarlyAccess(ctx, body.key, who)));
  r.post('/api/admin/crm/group-email/preview', admin(({ ctx, body }) => previewGroupEmail(ctx, body)));
  r.post('/api/admin/crm/group-email', admin(async ({ ctx, body, who }) => {
    if (!(await hit(ctx, 'crm-group-email', 5, 86_400))) throw new UserError('That’s 5 group emails today. Try again tomorrow.', 429);
    return sendGroupEmail(ctx, body, who);
  }));

  r.post('/api/admin/announcements/preview', admin(async ({ ctx, body }) => ({ preview: await previewAnnouncement(ctx, body) }), { cr: true }));
  r.post('/api/admin/announcements/test', admin(async ({ ctx, body, who }) => ({ test: await testAnnouncement(ctx, body, who) }), { cr: true }));
  r.post('/api/admin/announcements', admin(async ({ ctx, body, who }) => {
    if (!(await hit(ctx, 'announce-send', 10, 86_400))) throw new UserError('That’s 10 announcements today. Try again tomorrow.', 429);
    return sendAnnouncement(ctx, body, who.actor);
  }, { cr: true }));
  // The next batch of waiting texts and emails now, without waiting for the 5-minute timer.
  r.post('/api/admin/announcements/send-now', admin(async ({ ctx }) => {
    const sent = await sendQueued(ctx);
    const left = await first(ctx.env, "SELECT COUNT(*) n FROM outbox WHERE status = 'queued'");
    return { sent, waiting: left.n };
  }, { cr: true }));
  r.post('/api/admin/announcements/:id/stop', admin(async ({ ctx, params }) => stopAnnouncement(ctx, params.id), { cr: true }));
  r.post('/api/admin/sync-sheets', admin(async ({ ctx }) => ({ result: await syncSheets(ctx) })));
}
