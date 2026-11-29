-- forms (row 12.37, ADR 0027): academy-authored form documents, one row per version.
-- A published row is never changed again; at most one draft per form key.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   form_definitions

CREATE TABLE form_definitions (
  id             uuid PRIMARY KEY,                 -- fdf_…
  tenant_id      uuid NOT NULL,
  form_key       text NOT NULL,                    -- stable within the academy (`registration`)
  version        integer NOT NULL,                 -- draft = highest published + 1
  status         text NOT NULL,
  document       jsonb NOT NULL,                   -- @academorix/forms StoredForm, validated on write
  submit_target  text NOT NULL,                    -- closed list in domain.ts
  created_by     uuid NOT NULL,                    -- usr_…
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  published_by   uuid NULL,                        -- usr_…
  published_at   timestamptz NULL,
  CONSTRAINT form_definitions_status_chk CHECK (status IN ('draft','published')),
  CONSTRAINT form_definitions_version_chk CHECK (version >= 1),
  CONSTRAINT form_definitions_version_uq UNIQUE (tenant_id, form_key, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS form_definitions_one_draft_uq
  ON form_definitions (tenant_id, form_key) WHERE status = 'draft';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['form_definitions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;
