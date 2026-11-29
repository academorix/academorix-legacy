-- Audit retention (docs/policies/tenant-erasure.md): the audit log outlives an erased academy for
-- retention.audit.years, then the daily retention sweep (retention.ts) purges it.
--
-- The log stays append-only for every other path. The one exception is a DELETE inside the
-- sweep's transaction: transaction-local `app.audit_purge = 'on'` and the row's tenant must be
-- the transaction's own tenant (the same shape as settings' / safety's erasure triggers).
-- UPDATE and TRUNCATE stay refused, always.
--
-- The purge removes only the OLDEST contiguous prefix of a tenant's chain and records where it
-- ended on the head (`anchor_seq`, `anchor_hash`), so verification starts from that anchor: the
-- remaining chain still verifies link by link, and a deleted middle or tail is still caught.
CREATE OR REPLACE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.audit_purge', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events is append-only';
END $$;

ALTER TABLE audit_heads
  ADD COLUMN anchor_seq  bigint NOT NULL DEFAULT 0,   -- last purged seq (0 = nothing purged)
  ADD COLUMN anchor_hash text NULL;                   -- hash of that event; null = genesis
