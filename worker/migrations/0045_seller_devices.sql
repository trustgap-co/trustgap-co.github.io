-- The phones and browsers a seller has logged in on (a random ID the website keeps, stored hashed), so
-- TrustGap can tell them when someone logs in on a new one.
CREATE TABLE IF NOT EXISTS seller_devices (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL,
  device_hash TEXT NOT NULL,
  label TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_devices_unique ON seller_devices (seller_id, device_hash);
