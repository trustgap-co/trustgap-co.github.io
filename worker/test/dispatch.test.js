import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, buyerPays, adminLogin, DEAL, PHOTO } from './helpers.js';

const LISTING_HASH = 'f0f0f0f0f0f0f0f0';
const book = (t, seller, order, photos) => t.post(`/api/seller/orders/${order.id}/book`, { packing_note: 'Blue sneakers size 42, in a sealed box', photos }, seller);

async function paidOrder(env = {}) {
  const t = boot({ DISPATCH_PHOTOS: '2', ...env });
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller, { ...DEAL, photos: [{ data: PHOTO, phash: LISTING_HASH }] });
  await buyerPays(t, deal.token);
  return { t, seller, order: await t.one('SELECT * FROM orders') };
}

// The buyer refuses at the door, so a dispute is open for the admin to decide.
async function openDisputeAfterBooking(t, seller, order) {
  const rt = new URL((await t.one('SELECT rider_url FROM orders')).rider_url).searchParams.get('t');
  await t.post(`/api/rider/${rt}/status`, { status: 'out_for_delivery' });
  await t.post(`/api/rider/${rt}/status`, { status: 'refused', note: 'Wrong size' });
  return t.one('SELECT * FROM disputes');
}

describe('dispatch photos', () => {
  test('the courier can’t be booked without the required photos; with them, they’re saved and checked', async () => {
    const { t, seller, order } = await paidOrder();
    assert.match((await book(t, seller, order, [])).data.error, /at least 2 photos/);
    assert.match((await book(t, seller, order, [PHOTO])).data.error, /at least 2 photos/);
    assert.match((await book(t, seller, order, [PHOTO, PHOTO, PHOTO, PHOTO])).data.error, /up to 3/);
    assert.equal((await t.one('SELECT status FROM orders')).status, 'paid', 'nothing was booked');

    const r = await book(t, seller, order, [{ data: PHOTO, source: 'upload', phash: LISTING_HASH }, PHOTO]);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const rows = await t.db('SELECT position, flags FROM dispatch_photos WHERE order_id = ? ORDER BY position', order.id);
    assert.equal(rows.length, 2);
    assert.ok(JSON.parse(rows[0].flags).includes('matches_listing:1'), 'the listing photo sent again is flagged');
    assert.ok(JSON.parse(rows[1].flags).includes('not_camera'));
    assert.equal(JSON.parse((await t.one("SELECT detail FROM order_events WHERE type = 'pickup_booked'")).detail).photos, 2);

    // The seller sees their own photos; staff see them with the checks; the links serve the picture.
    const mine = (await t.get(`/api/seller/orders/${order.id}`, seller)).data.order;
    assert.equal(mine.dispatch_photos.length, 2);
    const admin = await adminLogin(t);
    const staff = (await t.get(`/api/admin/orders/${order.id}`, admin)).data.dispatch_photos;
    assert.match(staff[0].warnings.join(' '), /listing photo 1/);
    const img = await t.call('GET', staff[1].url);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('Content-Type'), 'image/jpeg');
  });

  test('DISPATCH_PHOTOS = 0 keeps booking with a packing note only', async () => {
    const { t, seller, order } = await paidOrder({ DISPATCH_PHOTOS: '0' });
    assert.equal((await book(t, seller, order, [])).status, 200);
    assert.equal((await t.db('SELECT id FROM dispatch_photos')).length, 0);
  });

  test('a failed courier booking can be tried again with new photos', async () => {
    const { t, seller, order } = await paidOrder();
    await t.env.DB.prepare('INSERT INTO dispatch_photos (order_id, position, mime, data, sha256, bytes, created_at) VALUES (?, 1, ?, ?, ?, 1, ?)')
      .bind(order.id, 'image/jpeg', new Uint8Array([1]), 'old', new Date().toISOString()).run();
    assert.equal((await book(t, seller, order, [PHOTO, PHOTO])).status, 200);
    assert.deepEqual((await t.db('SELECT sha256 FROM dispatch_photos ORDER BY position')).map((r) => r.sha256 === 'old'), [false, false], 'the earlier attempt’s photos are replaced');
  });
});

describe('decision log', () => {
  test('a decision needs a finding and a yes/no; both are saved and exported', async () => {
    const { t, seller, order } = await paidOrder();
    await book(t, seller, order, [PHOTO, PHOTO]);
    const dispute = await openDisputeAfterBooking(t, seller, order);
    const admin = await adminLogin(t);
    const base = { buyer_refund: '50025', seller_payout: '0', seller_charge: '0', fault: 'seller', note: '=HYPERLINK("x") seller sent size 40, listing says 42.' };
    assert.match((await t.post(`/api/admin/disputes/${dispute.id}/resolve`, base, admin)).data.error, /what the evidence showed/);
    assert.match((await t.post(`/api/admin/disputes/${dispute.id}/resolve`, { ...base, finding: 'nonsense' }, admin)).data.error, /what the evidence showed/);
    assert.match((await t.post(`/api/admin/disputes/${dispute.id}/resolve`, { ...base, finding: 'differs_from_listing' }, admin)).data.error, /fixed rule/);
    assert.equal((await t.one('SELECT status FROM disputes')).status, 'open', 'nothing decided yet');

    const ok = await t.post(`/api/admin/disputes/${dispute.id}/resolve`, { ...base, finding: 'differs_from_listing', automatable: 'yes' }, admin);
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual({ ...(await t.one('SELECT finding, automatable FROM disputes')) }, { finding: 'differs_from_listing', automatable: 1 });

    const csv = await t.get('/api/admin/disputes/decisions.csv', admin);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('Content-Type'), /text\/csv/);
    const [head, row] = csv.data.replace(/^﻿/, '').trim().split('\r\n');
    const cols = head.split(',');
    assert.ok(cols.includes('finding_code') && cols.includes('dispatch_photos') && cols.includes('automatable'));
    assert.match(row, /differs_from_listing/);
    assert.match(row, /,refused_at_door,/);
    assert.match(row, /"'=HYPERLINK\(""x""\)/, 'a note that looks like a formula is defused');
    assert.equal((await t.get('/api/admin/disputes/decisions.csv')).status, 401, 'staff only');

    const p = (await t.get('/api/admin/disputes/patterns', admin)).data;
    assert.equal(p.decided, 1);
    assert.deepEqual(
      { reason: p.patterns[0].reason_code, finding: p.patterns[0].finding_code, n: p.patterns[0].decisions, fault: p.patterns[0].usual_fault, candidate: p.patterns[0].rule_candidate },
      { reason: 'refused_at_door', finding: 'differs_from_listing', n: 1, fault: 'seller', candidate: false },
    );
  });
});
