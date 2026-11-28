-- Background jobs: one job per idempotency key (an import's replay answers the first job).
--   idempotency_key   a hash of the caller and the client's key (never the key itself); NULL for
--                     jobs started without one. The same key in an academy and kind is the same
--                     job, running or finished, so a replay can never open a second one.
-- Strictly additive. Tenant isolation: unchanged (RLS ENABLE + FORCE from 7_background_jobs).
ALTER TABLE background_jobs ADD COLUMN idempotency_key text NULL;

CREATE UNIQUE INDEX background_jobs_idempotency_uq ON background_jobs (tenant_id, kind, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
