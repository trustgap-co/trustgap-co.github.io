// "Most-met this week" for the deal safety check: a count per character per week, nothing else.
// The page sends only the character's id after a risky result; no text, phone or IP is stored.
import { all, first } from '../lib/db.js';
import { UserError } from '../lib/http.js';

export const CHARACTERS = new Set(['pay_first', 'deposit', 'too_cheap', 'pressure', 'no_video', 'name_mismatch', 'new_page', 'no_reviews', 'no_refund',
  'fake_alert', 'overpay', 'ship_first', 'otp', 'pending', 's_pressure', 'address', 'new_account', 'smooth']);

// Monday of this week in Lagos (UTC+1), as YYYY-MM-DD.
export function weekOf(now) {
  const lagos = new Date(now.getTime() + 3_600_000);
  const day = (lagos.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() - day)).toISOString().slice(0, 10);
}

export async function recordMet(ctx, villain) {
  const id = String(villain || '');
  if (!CHARACTERS.has(id)) throw new UserError('Unknown character.');
  await first(ctx.env, `INSERT INTO check_stats (week, villain, count) VALUES (?, ?, 1)
    ON CONFLICT(week, villain) DO UPDATE SET count = count + 1 RETURNING count`, weekOf(ctx.now()), id);
  return { ok: true };
}

export async function topMet(ctx, limit = 3) {
  const week = weekOf(ctx.now());
  const rows = await all(ctx.env, 'SELECT villain, count FROM check_stats WHERE week = ? ORDER BY count DESC, villain LIMIT ?', week, limit);
  const total = (await first(ctx.env, 'SELECT COALESCE(SUM(count), 0) n FROM check_stats WHERE week = ?', week)).n;
  return { week, total, top: rows };
}
