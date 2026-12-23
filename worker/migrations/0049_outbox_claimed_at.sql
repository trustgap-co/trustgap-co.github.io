-- When the timer picked a queued announcement or sequence message up to send it. A row still waiting
-- (status 'pending') long after that was cut off before it was sent (e.g. the run hit a Cloudflare
-- limit), so it goes back in the queue.
ALTER TABLE outbox ADD COLUMN claimed_at TEXT;
CREATE INDEX IF NOT EXISTS outbox_status ON outbox(status, id);
