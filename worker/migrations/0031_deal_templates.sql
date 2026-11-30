-- Link templates: a seller's saved item, price, pickup, who-pays and timing choices, with their own
-- copy of the photos. Each use creates a new link (its own token and reference); editing a template
-- changes only links made after the edit. Never any buyer details.
CREATE TABLE IF NOT EXISTS deal_templates (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  name TEXT NOT NULL,
  fields TEXT NOT NULL,            -- JSON: the form values a new link starts from
  photo_count INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS deal_templates_seller ON deal_templates(seller_id, deleted_at);

CREATE TABLE IF NOT EXISTS template_photos (
  template_id INTEGER NOT NULL REFERENCES deal_templates(id),
  position INTEGER NOT NULL,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  sha256 TEXT,
  bytes INTEGER,
  phash TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (template_id, position)
);

-- Where a link came from: a template, or a copy of another link (for the seller's own records).
ALTER TABLE deals ADD COLUMN template_id INTEGER;
ALTER TABLE deals ADD COLUMN copied_from_deal_id INTEGER;
