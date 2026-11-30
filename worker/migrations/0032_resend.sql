-- Emails sent through Resend: Resend's id for each one (Admin → Messages).
ALTER TABLE outbox ADD COLUMN email_ref TEXT;
