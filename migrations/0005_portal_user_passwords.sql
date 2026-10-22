-- Password login for the isolated preview user registry only.
-- Existing email-only demo identities remain passwordless and must register a new account.
ALTER TABLE portal_users ADD COLUMN password_hash TEXT;
