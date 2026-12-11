// Link templates (Step 3). A seller who sells the same item again and again saves it once: the item,
// photos, price, pickup, who pays what, and the timings. Using a template opens the new-link form
// already filled in; the seller adds the buyer's address and sends a brand-new link (its own token and
// reference). Templates never hold buyer details, and editing one changes only links made afterwards:
// a link copies everything when it is created and never looks at its template again.
import { all, first, insert, run, stmt, update } from '../lib/db.js';
import { parsePhotos } from '../lib/photos.js';
import { nairaToKobo } from '../lib/money.js';
import { normaliseState } from '../lib/states.js';
import { UserError, CONDITIONS, EXPIRY_OPTIONS, INSPECTION_OPTIONS, iso, str, requireLength } from './common.js';
import { photoDataUrl, photoKeys, dropUnusedPhotos } from '../lib/photo-store.js';

export const MAX_TEMPLATES = 50;
const PAYERS = ['buyer', 'seller', 'split'];


// The form values a template keeps. Checked here as a new link would check them, so a template can't
// hold something the form would refuse later.
function templateFields(ctx, input) {
  const itemPrice = nairaToKobo(input.item_price);
  if (itemPrice == null || itemPrice < 500 * 100) throw new UserError('Price must be at least ₦500.');
  const itemCondition = str(input.item_condition);
  if (!CONDITIONS.includes(itemCondition)) throw new UserError('Choose the item condition.');
  const quantity = Number(input.quantity || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new UserError('Quantity must be 1 to 100.');
  const pickupState = normaliseState(input.pickup_state);
  if (!pickupState) throw new UserError('Enter the state you ship from (one of the 36 states or FCT).');
  const weightKg = Math.ceil(Number(input.weight_kg ?? 1));
  if (!Number.isFinite(weightKg) || weightKg < 1 || weightKg > 100) throw new UserError('Parcel weight must be 1 to 100 kg.');
  const deliveryDays = Number(input.delivery_days || 2);
  if (!Number.isInteger(deliveryDays) || deliveryDays < 1 || deliveryDays > 7) throw new UserError('Ship-within must be 1 to 7 days.');
  const inspectionHours = Number(input.inspection_hours || ctx.config.inspectionHours);
  if (!INSPECTION_OPTIONS.includes(inspectionHours)) throw new UserError('Choose how long the buyer has to check the item.');
  const expiresHours = Number(input.expires_hours || 24);
  if (!EXPIRY_OPTIONS.includes(expiresHours)) throw new UserError('Choose when the link expires.');
  const deliveryPayer = str(input.delivery_payer);
  const feePayer = str(input.fee_payer);
  if (!PAYERS.includes(deliveryPayer)) throw new UserError('Choose who pays for delivery.');
  if (!PAYERS.includes(feePayer)) throw new UserError('Choose who pays the TrustGap fee.');
  return {
    item_title: requireLength(input.item_title, 'Item name', 3, 120),
    item_description: requireLength(input.item_description, 'Description', 10, 1000),
    item_condition: itemCondition,
    quantity,
    item_price: itemPrice / 100, // naira, as the form shows it
    pickup_address: requireLength(input.pickup_address, 'Pickup address', 10, 300),
    pickup_state: pickupState,
    weight_kg: weightKg,
    fragile: input.fragile === true || input.fragile === 'yes' || input.fragile === 'on',
    delivery_days: deliveryDays,
    inspection_hours: inspectionHours,
    expires_hours: expiresHours,
    delivery_payer: deliveryPayer,
    fee_payer: feePayer,
  };
}

const view = (t, photos) => {
  const fields = JSON.parse(t.fields);
  return {
    id: t.id,
    name: t.name,
    ...fields,
    photo_count: t.photo_count,
    used_count: t.used_count,
    last_used_at: t.last_used_at,
    created_at: t.created_at,
    updated_at: t.updated_at,
    ...(photos ? { photos } : {}),
  };
};

async function ownTemplate(ctx, seller, id) {
  const t = await first(ctx.env, 'SELECT * FROM deal_templates WHERE id = ? AND seller_id = ? AND deleted_at IS NULL', Number(id), seller.id);
  if (!t) throw new UserError('Template not found.', 404);
  return t;
}

export async function listTemplates(ctx, seller) {
  const rows = await all(ctx.env, 'SELECT * FROM deal_templates WHERE seller_id = ? AND deleted_at IS NULL ORDER BY COALESCE(last_used_at, updated_at) DESC', seller.id);
  const out = [];
  for (const t of rows) {
    const thumb = await first(ctx.env, 'SELECT mime, data, sha256, in_r2 FROM template_photos WHERE template_id = ? ORDER BY position LIMIT 1', t.id);
    out.push({ ...view(t), thumb: thumb ? await photoDataUrl(ctx.env, thumb) : null });
  }
  return out;
}

// With its photos as data URLs (the form shows them; they're only sent back if replaced).
export async function getTemplate(ctx, seller, id) {
  const t = await ownTemplate(ctx, seller, id);
  const rows = await all(ctx.env, 'SELECT mime, data, sha256, in_r2 FROM template_photos WHERE template_id = ? ORDER BY position', t.id);
  const photos = (await Promise.all(rows.map((r) => photoDataUrl(ctx.env, r)))).filter(Boolean);
  return view(t, photos);
}

// New, or from one of the seller's links (`from_deal`: its details and photos, never the buyer's).
// Updating (`id`) keeps the photos unless new ones are sent.
export async function saveTemplate(ctx, seller, input, id = null) {
  const existing = id ? await ownTemplate(ctx, seller, id) : null;
  let source = input;
  let fromDeal = null;
  if (!existing && input.from_deal) {
    fromDeal = await first(ctx.env, 'SELECT * FROM deals WHERE id = ? AND seller_id = ?', Number(input.from_deal), seller.id);
    if (!fromDeal) throw new UserError('Link not found.', 404);
    source = {
      ...fromDeal,
      item_price: fromDeal.item_price / 100,
      inspection_hours: fromDeal.inspection_hours,
      expires_hours: Math.max(...EXPIRY_OPTIONS.filter((h) => h <= Math.round((new Date(fromDeal.expires_at) - new Date(fromDeal.created_at)) / 3_600_000)), EXPIRY_OPTIONS[0]),
    };
  }
  const fields = templateFields(ctx, source);
  const name = str(input.name).slice(0, 60) || fields.item_title.slice(0, 60);
  if (name.length < 2) throw new UserError('Give the template a short name.');
  const photos = await parsePhotos(input.photos);
  const now = iso(ctx.now());

  if (!existing) {
    const count = (await first(ctx.env, 'SELECT COUNT(*) n FROM deal_templates WHERE seller_id = ? AND deleted_at IS NULL', seller.id)).n;
    if (count >= MAX_TEMPLATES) throw new UserError(`You can keep up to ${MAX_TEMPLATES} templates. Delete one you no longer use first.`);
  }
  const photoCount = photos.length || existing?.photo_count
    || (fromDeal ? (await first(ctx.env, 'SELECT COUNT(*) n FROM deal_photos WHERE deal_id = ?', fromDeal.id)).n : 0);
  if (!photoCount) {
    throw new UserError(fromDeal ? 'That link’s photos are no longer kept (unpaid links lose them after a while). Add photos to save it as a template.'
      : 'Add at least one photo of the item.');
  }

  let templateId = existing?.id;
  if (existing) {
    await update(ctx.env, 'deal_templates', existing.id, { name, fields: JSON.stringify(fields), photo_count: photoCount, updated_at: now });
  } else {
    templateId = await insert(ctx.env, 'deal_templates', { seller_id: seller.id, name, fields: JSON.stringify(fields), photo_count: photoCount, created_at: now, updated_at: now });
  }
  if (photos.length) {
    const old = await photoKeys(ctx.env, 'SELECT sha256, in_r2 FROM template_photos WHERE template_id = ?', templateId);
    await ctx.env.DB.batch([
      stmt(ctx.env, 'DELETE FROM template_photos WHERE template_id = ?', templateId),
      ...photos.map((ph, i) => stmt(ctx.env,
        'INSERT INTO template_photos (template_id, position, mime, data, sha256, bytes, phash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        templateId, i + 1, ph.mime, ph.data, ph.sha256, ph.bytes, ph.phash, now)),
    ]);
    await dropUnusedPhotos(ctx.env, old);
  } else if (fromDeal) {
    await run(ctx.env, `INSERT INTO template_photos (template_id, position, mime, data, sha256, bytes, phash, in_r2, created_at)
      SELECT ?, position, mime, data, sha256, bytes, phash, in_r2, ? FROM deal_photos WHERE deal_id = ?`, templateId, now, fromDeal.id);
  }
  return getTemplate(ctx, seller, templateId);
}

export async function deleteTemplate(ctx, seller, id) {
  const t = await ownTemplate(ctx, seller, id);
  const old = await photoKeys(ctx.env, 'SELECT sha256, in_r2 FROM template_photos WHERE template_id = ?', t.id);
  await ctx.env.DB.batch([
    stmt(ctx.env, 'UPDATE deal_templates SET deleted_at = ? WHERE id = ?', iso(ctx.now()), t.id),
    stmt(ctx.env, 'DELETE FROM template_photos WHERE template_id = ?', t.id),
  ]);
  await dropUnusedPhotos(ctx.env, old);
  return { ok: true };
}

// For createDeal: where a new link's photos come from when the seller added none (a template, or the
// link being copied). Returns { sql, args } to copy them in the same batch as the new link.
export async function photoSource(ctx, seller, input) {
  if (input.template_id) {
    const t = await ownTemplate(ctx, seller, input.template_id);
    return { templateId: t.id, count: t.photo_count, from: 'template_photos', where: 'template_id', id: t.id };
  }
  if (input.copy_of) {
    const d = await first(ctx.env, 'SELECT id FROM deals WHERE id = ? AND seller_id = ?', Number(input.copy_of), seller.id);
    if (!d) throw new UserError('The link you are copying was not found.', 404);
    const n = (await first(ctx.env, 'SELECT COUNT(*) n FROM deal_photos WHERE deal_id = ?', d.id)).n;
    return { copiedFrom: d.id, count: n, from: 'deal_photos', where: 'deal_id', id: d.id };
  }
  return null;
}
