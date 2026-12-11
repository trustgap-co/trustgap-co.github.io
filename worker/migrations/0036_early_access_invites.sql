-- Early-access members and who invited whom (the Google Sheet still gets every sign-up).
CREATE TABLE IF NOT EXISTS early_access (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT,
  role TEXT,
  phone TEXT UNIQUE,
  email TEXT,
  referred_by INTEGER REFERENCES early_access(id),
  verified_at TEXT, -- when this person verified their phone on TrustGap (seller account or a paid order)
  seller_rewards INTEGER NOT NULL DEFAULT 0, -- half-fee deals already given for their invites
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS early_access_email ON early_access(email);
CREATE INDEX IF NOT EXISTS early_access_referred ON early_access(referred_by, verified_at);
