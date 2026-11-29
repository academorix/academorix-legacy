-- Announcements: a durable claim against a double submit, and the stuck-send sweeper's clock
-- (ACA-2120). RLS is the table's existing policy (ENABLE + FORCE, migration 1); nothing changes.
--
-- `idempotency_key` is the create request's Idempotency-Key. The partial unique index makes
-- "insert, or return the existing row" atomic: two concurrent requests with one key create one
-- announcement (the second waits for the first to commit, then gets its row), and only the request
-- that inserted publishes the fan-out. Older rows and any insert without a key stay NULL and are
-- left out of the index.
--
-- `sending_since` is when the fan-out was released (status `sending`); the sweeper gives up an
-- announcement still `sending` 30 minutes after it (or after its newest inbox row).
-- `announcements.status` is now scheduled | sending | sent | sent_with_failures (text; no check).
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS idempotency_key text NULL;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS sending_since timestamptz NULL;
CREATE UNIQUE INDEX IF NOT EXISTS announcements_idempotency_key_uq
  ON announcements (tenant_id, created_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
