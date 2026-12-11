-- A seller's profile photo or business logo (SELLER_PHOTOS = on). Every new photo is checked by the
-- TrustGap team before buyers see it; until then the seller's initial is shown.
CREATE TABLE IF NOT EXISTS seller_photos (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, rejected, replaced (a newer one was uploaded), removed
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  reject_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seller_photos_seller ON seller_photos (seller_id, status);
CREATE INDEX IF NOT EXISTS idx_seller_photos_status ON seller_photos (status, created_at);
-- The approved photo buyers see (seller_photos.id), or NULL.
ALTER TABLE sellers ADD COLUMN photo_id INTEGER;
