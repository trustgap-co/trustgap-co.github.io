// Where photo bytes live. The database (D1) is small, so when an R2 bucket is bound to the Worker as
// PHOTOS, the cron job moves photos there in small batches (movePhotosToR2): the row stays in D1 with
// its details and checks, `in_r2` = 1 and an empty `data`, and the picture becomes the R2 object
// photos/<sha256>. The same picture used twice (a copied link, a template) is stored once.
// Without the binding, photos stay in D1 exactly as before.
import { all, first, run } from './db.js';

export const PHOTO_TABLES = ['deal_photos', 'dispute_photos', 'dispatch_photos', 'template_photos', 'seller_photos'];
const key = (sha256) => `photos/${sha256}`;
// Per table, per cron run. Each photo is at most a few hundred KB.
const BATCH = 10;

/** The bytes of a photo row (it must include data, sha256 and in_r2). Null if it's missing. */
export async function photoBytes(env, row) {
  if (!row) return null;
  if (!row.in_r2) return row.data;
  const obj = await env.PHOTOS?.get(key(row.sha256));
  return obj ? obj.arrayBuffer() : null;
}

/** A row's photo as a data: URL (for the seller's forms and the team's review list). */
export async function photoDataUrl(env, row) {
  const bytes = await photoBytes(env, row);
  if (!bytes) return null;
  const u = new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return `data:${row.mime};base64,${btoa(s)}`;
}

/** Moves up to BATCH photos per table from D1 to R2. Returns how many moved. */
export async function movePhotosToR2(env) {
  if (!env.PHOTOS) return 0;
  let moved = 0;
  for (const table of PHOTO_TABLES) {
    const rows = await all(env, `SELECT rowid AS rid, mime, data, sha256 FROM ${table} WHERE in_r2 = 0 AND sha256 IS NOT NULL AND length(data) > 0 LIMIT ${BATCH}`);
    for (const r of rows) {
      await env.PHOTOS.put(key(r.sha256), r.data, { httpMetadata: { contentType: r.mime } });
      // Only now does the database copy go: a failed upload leaves the row as it was.
      await run(env, `UPDATE ${table} SET data = X'', in_r2 = 1 WHERE rowid = ? AND in_r2 = 0`, r.rid);
      moved++;
    }
  }
  return moved;
}

/** The sha256 of photos about to be deleted, so their R2 objects can be cleaned up afterwards. */
export async function photoKeys(env, sql, ...args) {
  if (!env.PHOTOS) return [];
  return (await all(env, sql, ...args)).filter((r) => r.in_r2).map((r) => r.sha256);
}

/** Deletes the R2 objects for these pictures, unless another row still uses the same picture (in R2,
 * or still in D1 on its way there). */
export async function dropUnusedPhotos(env, shas) {
  if (!env.PHOTOS) return 0;
  let dropped = 0;
  for (const sha of new Set(shas.filter(Boolean))) {
    const used = await first(env, PHOTO_TABLES.map((t) => `SELECT 1 FROM ${t} WHERE sha256 = ?`).join(' UNION ALL ') + ' LIMIT 1',
      ...PHOTO_TABLES.map(() => sha));
    if (!used) { await env.PHOTOS.delete(key(sha)); dropped++; }
  }
  return dropped;
}
