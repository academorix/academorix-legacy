-- Tenant erasure (docs/policies/tenant-erasure.md): template versions and signatures stay
-- append-only in a live academy (a signature is immutable once signed), but the erasure path
-- hard-deletes them — documents are the academy's files, with no statutory carve-out once the
-- academy is gone. Same shape as settings' 2_erasure.up.sql: DELETE only, transaction-local
-- `app.erasing`, row tenant must be the transaction's.
CREATE OR REPLACE FUNCTION template_versions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'template_versions is append-only';
END $$;

CREATE OR REPLACE FUNCTION signatures_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'signatures is append-only';
END $$;
