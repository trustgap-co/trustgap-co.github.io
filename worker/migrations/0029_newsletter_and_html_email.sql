-- HTML emails (the founder's welcome emails) and the newsletter (sign-up on the "Is it safe?" pages).
ALTER TABLE outbox ADD COLUMN email_html TEXT;

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,            -- buyer | seller | both
  source TEXT,                   -- check | quiz
  lang TEXT,
  consent_at TEXT NOT NULL,      -- when they ticked "I agree to receive TrustGap news and tips"
  unsubscribed_at TEXT,
  welcomed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_email ON newsletter_subscribers(email);
