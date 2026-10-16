-- Tenant erasure (docs/policies/tenant-erasure.md, ADR 0013). Template versions and e-signatures go with the academy.
-- The append-only trigger functions are replaced (same names, so the existing triggers keep
-- calling them): UPDATE / DELETE / TRUNCATE are still refused, except a DELETE of a row of the
-- academy being erased, inside the transaction services/lib/tenant-erasure.ts opened with
-- `app.erasing_tenant` set to that academy (only after tenancy confirmed its 30-day grace period
-- is over). Generated from @academorix/db `erasableAppendOnlySql`.

CREATE OR REPLACE FUNCTION template_versions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'template_versions is append-only';
END $$;

CREATE OR REPLACE FUNCTION signatures_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'signatures is append-only';
END $$;
