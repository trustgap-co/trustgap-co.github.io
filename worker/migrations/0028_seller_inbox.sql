-- The seller's notifications (the bell on their pages): personal messages such as the welcome, plus
-- announcements for sellers. Read up to `notifications_seen_at`.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  kind TEXT NOT NULL,                 -- 'welcome', …
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_url TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_seller ON notifications(seller_id, id);
ALTER TABLE sellers ADD COLUMN notifications_seen_at TEXT;
