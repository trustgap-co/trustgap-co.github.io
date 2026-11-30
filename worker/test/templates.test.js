import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, onboardSeller, createDeal, DEAL, PHOTO, SELLER } from './helpers.js';

// Step 3: templates (saved item details, never buyer details) and duplicating a link. Each use makes a
// new link with its own token and reference; editing a template changes only later links.

const { delivery_address, delivery_landmark, delivery_state, condition_confirmed, photos, ...ITEM } = DEAL;
const BUYER_PART = { delivery_address, delivery_landmark, delivery_state, condition_confirmed };

test('save a template, use it twice: two separate links, the template’s photos, no buyer details kept', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const saved = await t.post('/api/seller/templates', { ...ITEM, ...BUYER_PART, name: 'Tech Fleece 42', photos: [PHOTO] }, seller);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const tpl = saved.data.template;
  assert.equal(tpl.name, 'Tech Fleece 42');
  assert.equal(tpl.item_price, 45000);
  assert.equal(tpl.inspection_hours, 24);
  assert.equal(tpl.photos.length, 1);
  assert.match(tpl.photos[0], /^data:image\/jpeg;base64,/);
  for (const k of ['delivery_address', 'delivery_landmark', 'delivery_state']) assert.equal(tpl[k], undefined, `${k} is not kept`);

  const list = (await t.get('/api/seller/templates', seller)).data.templates;
  assert.equal(list.length, 1);
  assert.match(list[0].thumb, /^data:image\/jpeg/);
  assert.equal(list[0].photos, undefined, 'the list sends a thumbnail only');

  // Use it: the form sends the template's values plus the buyer's part, and no new photos.
  const use = (address) => t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, delivery_address: address, template_id: tpl.id }, seller);
  const a = await use('5 Admiralty Way, Lekki Phase 1, Lagos');
  const b = await use('22 Awolowo Road, Ikoyi, Lagos');
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.notEqual(a.data.deal.link, b.data.deal.link);
  assert.equal(a.data.deal.photos.length, 1);
  assert.equal(a.data.deal.template_id, tpl.id);
  const used = (await t.get(`/api/seller/templates/${tpl.id}`, seller)).data.template;
  assert.equal(used.used_count, 2);
  assert.ok(used.last_used_at);
});

test('editing a template changes only links made afterwards', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const tpl = (await t.post('/api/seller/templates', { ...ITEM, photos: [PHOTO] }, seller)).data.template;
  assert.equal(tpl.name, ITEM.item_title.slice(0, 60), 'named after the item when no name is given');
  const before = (await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, template_id: tpl.id }, seller)).data.deal;
  const edited = await t.post(`/api/seller/templates/${tpl.id}`, { ...ITEM, item_price: '52,000', inspection_hours: 48, name: 'Fleece (new price)' }, seller);
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal(edited.data.template.photos.length, 1, 'photos kept when none are sent');
  const after = (await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, item_price: '52,000', inspection_hours: 48, template_id: tpl.id }, seller)).data.deal;
  const old = (await t.get(`/api/seller/deals/${before.id}`, seller)).data.deal;
  assert.equal(old.price.itemPrice, 4500000, 'the earlier link is unchanged');
  assert.equal(old.inspection_hours, 24);
  assert.equal(after.price.itemPrice, 5200000);
  assert.equal(after.inspection_hours, 48);
});

test('save an existing link as a template (without its buyer), and duplicate a link for another buyer', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  const deal = await createDeal(t, seller, { ...DEAL, inspection_hours: 72, expires_hours: 72 });
  const fromLink = await t.post('/api/seller/templates', { from_deal: deal.id, name: 'From my link' }, seller);
  assert.equal(fromLink.status, 200, JSON.stringify(fromLink.data));
  assert.equal(fromLink.data.template.inspection_hours, 72);
  assert.equal(fromLink.data.template.expires_hours, 72);
  assert.equal(fromLink.data.template.photos.length, 1);
  assert.equal(fromLink.data.template.delivery_address, undefined);

  const copy = await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, delivery_address: '9 Ring Road, Ibadan, Oyo', delivery_state: 'Oyo', copy_of: deal.id }, seller);
  assert.equal(copy.status, 200, JSON.stringify(copy.data));
  assert.equal(copy.data.deal.photos.length, 1, 'the original link’s photos');
  assert.notEqual(copy.data.deal.id, deal.id);
  assert.equal((await t.one('SELECT copied_from_deal_id FROM deals WHERE id = ?', copy.data.deal.id)).copied_from_deal_id, deal.id);
  assert.equal((await t.one('SELECT status FROM deals WHERE id = ?', deal.id)).status, 'open', 'a copy doesn’t replace the original');
});

test('another seller can’t see, use or copy your templates and links; deleted templates are gone', async () => {
  const t = boot();
  const mine = await onboardSeller(t);
  const tpl = (await t.post('/api/seller/templates', { ...ITEM, photos: [PHOTO] }, mine)).data.template;
  const deal = await createDeal(t, mine);
  const other = await onboardSeller(t, { ...SELLER, phone: '0805 555 1234', email: 'other@example.com' });
  assert.equal((await t.get(`/api/seller/templates/${tpl.id}`, other)).status, 404);
  assert.equal((await t.get('/api/seller/templates', other)).data.templates.length, 0);
  assert.equal((await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, template_id: tpl.id }, other)).status, 404);
  assert.equal((await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, copy_of: deal.id }, other)).status, 404);
  assert.equal((await t.post('/api/seller/templates', { from_deal: deal.id }, other)).status, 404);

  assert.equal((await t.post(`/api/seller/templates/${tpl.id}/delete`, {}, mine)).status, 200);
  assert.equal((await t.get('/api/seller/templates', mine)).data.templates.length, 0);
  assert.equal((await t.post('/api/seller/deals', { ...ITEM, ...BUYER_PART, template_id: tpl.id }, mine)).status, 404);
  assert.equal((await t.one('SELECT COUNT(*) n FROM template_photos')).n, 0, 'its photos are deleted too');
});

test('a template is checked like a link: bad values are refused', async () => {
  const t = boot();
  const seller = await onboardSeller(t);
  assert.match((await t.post('/api/seller/templates', { ...ITEM, item_price: '200', photos: [PHOTO] }, seller)).data.error, /at least ₦500/);
  assert.match((await t.post('/api/seller/templates', { ...ITEM, inspection_hours: 5, photos: [PHOTO] }, seller)).data.error, /check the item/);
  assert.match((await t.post('/api/seller/templates', { ...ITEM }, seller)).data.error, /photo/);
});
