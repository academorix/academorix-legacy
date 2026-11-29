-- Ledger retention (docs/policies/tenant-erasure.md): the double-entry ledger is a statutory
-- carve-out of tenant erasure. It stays append-only — never edited, never deleted by the
-- erasure path (`app.erasing` does NOT admit it) — until the academy's retention.financial.years
-- period has ended (10 years minimum). Then the daily retention sweep (retention.ts) deletes it.
--
-- The one exception to append-only is a DELETE inside that sweep's transaction: transaction-local
-- `app.retention_purge = 'on'` and the row's tenant must be the transaction's own tenant (the
-- shape of 21_erasure.up.sql). UPDATE and TRUNCATE stay refused, always.
CREATE OR REPLACE FUNCTION ledger_transactions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.retention_purge', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ledger_transactions is append-only';
END $$;

CREATE OR REPLACE FUNCTION ledger_entries_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.retention_purge', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ledger_entries is append-only';
END $$;

CREATE OR REPLACE FUNCTION credit_allocations_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.retention_purge', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'credit_allocations is append-only';
END $$;
