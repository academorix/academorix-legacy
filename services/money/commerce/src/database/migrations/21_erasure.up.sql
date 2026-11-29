-- Tenant erasure (docs/policies/tenant-erasure.md): the versioned pricing / entitlement config
-- and the session-entitlement + fx records stay append-only in a live academy; the erasure path
-- hard-deletes the erased academy's rows (operational data — the statutory record is the
-- invoice / ledger, untouched here). DELETE only, transaction-local `app.erasing`, row tenant
-- must be the transaction's (settings' 2_erasure.up.sql shape). The double-entry ledger
-- (ledger_transactions / ledger_entries / credit_allocations) keeps its triggers unchanged:
-- statutory, pseudonymous, never edited.
CREATE OR REPLACE FUNCTION commerce_version_archive_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL
     AND to_jsonb(NEW) - 'archived_at' = to_jsonb(OLD) - 'archived_at' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only (archive once, never edit)', TG_TABLE_NAME;
END $$;

CREATE OR REPLACE FUNCTION entitlement_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;

CREATE OR REPLACE FUNCTION fx_conversions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'fx_conversions is append-only (a frozen rate is never edited)';
END $$;
