-- Photos the seller takes of the item and its packaging before the courier is booked: what actually
-- went into the box, to compare with the listing photos and with any problem the buyer reports.
-- Private evidence, served like dispute photos (signed links that expire).
CREATE TABLE IF NOT EXISTS dispatch_photos (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT,
  stamp_code TEXT,
  captured_at TEXT,
  phash TEXT,
  flags TEXT,
  in_r2 INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (order_id, position)
);
-- The decision log: why each dispute was decided the way it was, as fixed fields, so patterns can be
-- found and repeated decisions turned into rules later.
--   finding      what the evidence showed (a code from FINDINGS in core/common.js)
--   automatable  1 if the decider thinks a rule could have made this call, 0 if it needed judgement
ALTER TABLE disputes ADD COLUMN finding TEXT;
ALTER TABLE disputes ADD COLUMN automatable INTEGER;
