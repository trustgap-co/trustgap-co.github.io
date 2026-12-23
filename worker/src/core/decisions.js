// The dispute decision log, for spotting patterns: every decided dispute as one row of fixed fields
// (what was reported, what evidence there was, what the decider found, who was at fault, the money,
// and whether a rule could have made the call). Admin → Orders → "Decision log".
// Repeated, consistent decisions (the same report and finding ending the same way) are candidates
// for automatic rules later; this only reports them, it decides nothing.
import { all } from '../lib/db.js';
import { DISPUTE_CATEGORIES, FINDINGS, caseRef } from './common.js';

const DECIDED = "d.status IN ('resolved', 'awaiting_return')";

async function decidedRows(ctx) {
  return all(ctx.env, `
    SELECT d.*, o.ref AS order_ref, o.amount AS order_amount, o.delivered_at, o.inspection_ends_at, dl.inspection_hours,
      (SELECT COUNT(*) FROM deal_photos p WHERE p.deal_id = o.deal_id) AS listing_photos,
      (SELECT COUNT(*) FROM dispatch_photos p WHERE p.order_id = o.id) AS dispatch_photos,
      (SELECT COUNT(*) FROM dispute_photos p WHERE p.dispute_id = d.id AND p.statement_id IS NULL) AS report_photos,
      (SELECT COUNT(*) FROM dispute_photos p WHERE p.dispute_id = d.id AND p.flags IS NOT NULL AND p.flags NOT IN ('', '[]')) AS flagged_photos,
      (SELECT COUNT(*) FROM dispute_statements s WHERE s.dispute_id = d.id) AS statements,
      (SELECT MIN(e.created_at) FROM order_events e WHERE e.order_id = o.id AND e.type IN ('dispute_resolved', 'dispute_decided_after_return')) AS decided_at
    FROM disputes d JOIN orders o ON o.id = d.order_id JOIN deals dl ON dl.id = o.deal_id
    WHERE ${DECIDED} ORDER BY d.id`);
}

const naira = (k) => (k == null ? '' : (k / 100).toFixed(2));
const outcomeOf = (d) => (d.buyer_refund > 0 && d.seller_payout > 0 ? 'split' : d.buyer_refund > 0 ? 'refund' : d.seller_payout > 0 ? 'payout' : 'nothing_moved');

export const LOG_COLUMNS = [
  'case_ref', 'order_ref', 'opened_at', 'decided_at', 'hours_to_decide', 'opened_by', 'reason_code', 'reason', 'parcel_location',
  'order_amount_naira', 'inspection_hours', 'listing_photos', 'dispatch_photos', 'report_photos', 'flagged_photos', 'statements',
  'finding_code', 'finding', 'fault', 'outcome', 'buyer_refund_naira', 'seller_payout_naira', 'seller_charge_naira', 'dispute_fee_naira',
  'automatable', 'decided_by', 'status', 'decision_note',
];

/** The decided disputes as rows (objects keyed by LOG_COLUMNS). */
export async function decisionLog(ctx) {
  return (await decidedRows(ctx)).map((d) => {
    const decidedAt = d.decided_at || d.resolved_at;
    return {
      case_ref: caseRef({ ref: d.order_ref }, d), order_ref: d.order_ref, opened_at: d.created_at, decided_at: decidedAt || '',
      hours_to_decide: decidedAt ? Math.round((new Date(decidedAt) - new Date(d.created_at)) / 36e5 * 10) / 10 : '',
      opened_by: d.opened_by, reason_code: d.category, reason: DISPUTE_CATEGORIES[d.category] || d.category, parcel_location: d.parcel_location || '',
      order_amount_naira: naira(d.order_amount), inspection_hours: d.inspection_hours,
      listing_photos: d.listing_photos, dispatch_photos: d.dispatch_photos, report_photos: d.report_photos, flagged_photos: d.flagged_photos, statements: d.statements,
      finding_code: d.finding || '', finding: d.finding ? FINDINGS[d.finding] || d.finding : '(not recorded)',
      fault: d.fault || '', outcome: outcomeOf(d),
      buyer_refund_naira: naira(d.buyer_refund), seller_payout_naira: naira(d.seller_payout), seller_charge_naira: naira(d.seller_charge), dispute_fee_naira: naira(d.dispute_fee),
      automatable: d.automatable == null ? '' : d.automatable ? 'yes' : 'no', decided_by: d.decided_by || '', status: d.status, decision_note: d.resolution_note || '',
    };
  });
}

const cell = (v) => {
  const s = String(v ?? '');
  // Quoted when needed; a leading =, +, - or @ is defused so a spreadsheet never runs it as a formula.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The decision log as a CSV file (opens in Google Sheets or Excel). */
export async function decisionLogCsv(ctx) {
  const rows = await decisionLog(ctx);
  const body = [LOG_COLUMNS.join(','), ...rows.map((r) => LOG_COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n');
  return new Response(`﻿${body}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="trustgap-dispute-decisions-${ctx.now().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

// A pattern is ready to consider as a rule when there are enough decisions and nearly all of them
// ended the same way (the same fault and the same outcome).
export const RULE_MIN_DECISIONS = 20;
export const RULE_CONSISTENCY = 0.95;

/** Decisions grouped by reason and finding: how often each ended the same way. */
export async function decisionPatterns(ctx) {
  const groups = new Map();
  for (const r of await decisionLog(ctx)) {
    if (!r.finding_code) continue;
    const key = `${r.reason_code}|${r.finding_code}`;
    const g = groups.get(key) || { reason_code: r.reason_code, reason: r.reason, finding_code: r.finding_code, finding: r.finding, decisions: 0, endings: new Map(), automatable_yes: 0 };
    g.decisions++;
    const ending = `${r.fault || 'none'}|${r.outcome}`;
    g.endings.set(ending, (g.endings.get(ending) || 0) + 1);
    if (r.automatable === 'yes') g.automatable_yes++;
    groups.set(key, g);
  }
  const patterns = [...groups.values()].map((g) => {
    const [ending, count] = [...g.endings.entries()].sort((a, b) => b[1] - a[1])[0];
    const [fault, outcome] = ending.split('|');
    const consistency = count / g.decisions;
    return {
      reason_code: g.reason_code, reason: g.reason, finding_code: g.finding_code, finding: g.finding, decisions: g.decisions,
      usual_fault: fault, usual_outcome: outcome, consistency: Math.round(consistency * 1000) / 1000,
      automatable_share: Math.round((g.automatable_yes / g.decisions) * 1000) / 1000,
      rule_candidate: g.decisions >= RULE_MIN_DECISIONS && consistency >= RULE_CONSISTENCY,
    };
  }).sort((a, b) => b.decisions - a.decisions);
  const total = (await all(ctx.env, `SELECT COUNT(*) AS n, SUM(CASE WHEN d.finding IS NULL THEN 1 ELSE 0 END) AS unlogged FROM disputes d WHERE ${DECIDED}`))[0];
  return { decided: total.n || 0, without_finding: total.unlogged || 0, min_decisions: RULE_MIN_DECISIONS, consistency_needed: RULE_CONSISTENCY, patterns };
}
