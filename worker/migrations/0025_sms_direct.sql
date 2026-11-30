-- SMS sent straight to KudiSMS (emails still through Make.com): each channel is marked when it goes
-- out, so a retry never sends the same SMS twice. provider_ref is KudiSMS's message id, cost its charge.
ALTER TABLE outbox ADD COLUMN sms_sent_at TEXT;
ALTER TABLE outbox ADD COLUMN email_sent_at TEXT;
ALTER TABLE outbox ADD COLUMN provider_ref TEXT;
ALTER TABLE outbox ADD COLUMN cost TEXT;
