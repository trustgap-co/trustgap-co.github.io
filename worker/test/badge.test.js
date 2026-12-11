import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeFor } from '../src/core/badge.js';

const cfg = { identityProvider: 'monnify' };
const verified = { identity_verified_at: '2026-01-01T00:00:00Z', seller_type: 'individual' };

test('badge: no badge until the identity is verified, or while suspended', () => {
  assert.equal(badgeFor(cfg, { seller_type: 'individual' }, { completed: 40 }).level, 0);
  assert.equal(badgeFor(cfg, { ...verified, suspended_at: '2026-02-01' }, { completed: 40 }).level, 0);
  // EscrowPay pays only people it verified itself.
  assert.equal(badgeFor({ identityProvider: 'escrowpay' }, verified, { completed: 9 }).level, 0);
});

test('badge: levels come from completed orders and a clean record', () => {
  const b = (completed, decided_against = 0) => badgeFor(cfg, verified, { completed, decided_against });
  assert.deepEqual([b(0).level, b(4).level, b(5).level, b(24).level, b(25).level], [1, 1, 2, 2, 3]);
  assert.equal(b(0).name, 'Verified seller');
  assert.deepEqual(b(3).next, { name: 'Trusted seller', completed_target: 5, completed_needed: 2, record_ok: true });
  assert.equal(b(25).next, null);
  // More than 1 lost dispute per 20 completed orders holds a seller at Verified.
  assert.equal(b(10, 1).level, 1);
  assert.equal(b(20, 1).level, 2);
  assert.equal(b(30, 2).level, 1); // 2 of 30 is over 5%
  assert.equal(b(40, 2).level, 3);
});

test('badge: a registered business shows its CAC name', () => {
  const b = badgeFor(cfg, { ...verified, seller_type: 'business', verified_business_name: 'ADA GADGETS LTD' }, { completed: 0 });
  assert.equal(b.verified_by, 'business');
  assert.equal(b.verified_business_name, 'ADA GADGETS LTD');
  assert.equal(badgeFor(cfg, verified, {}).verified_business_name, null);
});
