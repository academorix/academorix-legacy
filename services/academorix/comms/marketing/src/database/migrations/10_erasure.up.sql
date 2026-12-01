-- Tenant erasure (docs/policies/tenant-erasure.md): the consent ledger and template versions
-- stay append-only in a live academy, but the erasure path hard-deletes them — consents are
-- personal data and templates the academy's own content. consent_records carries tenant_id, so
-- the exception also checks the row's tenant; template_versions has none (a child of templates,
-- reached by its cascade), so its exception keys on `app.erasing` alone. DELETE only; the
-- setting is transaction-local and only services/platform/service-kit/tenant-erasure.ts sets it.
CREATE OR REPLACE FUNCTION consent_records_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'consent_records is append-only';
END $$;

CREATE OR REPLACE FUNCTION enforce_append_only_template_versions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.erasing', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'template_versions is append-only (UPDATE prohibited)';
  ELSIF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'template_versions is append-only (DELETE prohibited)';
  END IF;
  RETURN NULL;
END $$;
