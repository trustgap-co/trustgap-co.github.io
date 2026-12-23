-- Buyer referrals (core/buyer-referrals.js): a buyer's personal invite code, who they invited (a buyer
-- or a seller), and the rewards they earned (50% off their share of the TrustGap fee on one order).
CREATE TABLE IF NOT EXISTS buyer_codes (
  phone TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS buyer_referrals (
  id INTEGER PRIMARY KEY,
  referrer_phone TEXT NOT NULL,
  kind TEXT NOT NULL,
  referred_phone TEXT,
  referred_seller_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  order_id INTEGER,
  note TEXT,
  rewarded_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS buyer_referrals_buyer ON buyer_referrals(referred_phone) WHERE referred_phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS buyer_referrals_seller ON buyer_referrals(referred_seller_id) WHERE referred_seller_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS buyer_referrals_referrer ON buyer_referrals(referrer_phone);
CREATE TABLE IF NOT EXISTS buyer_credits (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL,
  referral_id INTEGER,
  used_order_id INTEGER,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS buyer_credits_phone ON buyer_credits(phone, expires_at);
