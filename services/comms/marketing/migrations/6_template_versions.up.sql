-- marketing template versions (spec 048): an append-only history of every saved template, with
-- `templates.version` pointing at the current one. A restore appends a new version (it never
-- rewinds history).
-- Tenant isolation: tenant_id on every row, RLS ENABLE + FORCE and a policy on app.tenant_id
-- (template: @academorix/db tenantTableSql).
-- PII: none beyond the template copy (allow-listed placeholders, never a child's name) and the id
-- of the member who saved the version.

ALTER TABLE templates ADD COLUMN version int NOT NULL DEFAULT 1;  -- the current version number

CREATE TABLE template_versions (
  template_id uuid NOT NULL REFERENCES templates (id),  -- mtp_… (templates are archived, never deleted)
  tenant_id   uuid NOT NULL,
  version     int NOT NULL,                              -- 1, 2, 3 … per template
  name        text NOT NULL,
  channels    text[] NOT NULL,
  content     jsonb NOT NULL,                            -- MarketingContent as saved in this version
  updated_by  uuid NOT NULL,                             -- who saved (or restored) this version
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (template_id, version)
);
CREATE INDEX template_versions_tenant_idx ON template_versions (tenant_id);

-- Version 1 for every template that exists today.
INSERT INTO template_versions (template_id, tenant_id, version, name, channels, content, updated_by, updated_at)
SELECT id, tenant_id, 1, name, channels, content, updated_by, updated_at FROM templates;

-- The history is append-only: the trigger refuses UPDATE and DELETE.
CREATE FUNCTION template_versions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'template_versions is append-only';
END;
$$;
CREATE TRIGGER template_versions_no_update BEFORE UPDATE OR DELETE ON template_versions
  FOR EACH ROW EXECUTE FUNCTION template_versions_append_only();

-- template_versions: RLS (tenantTableSql)
ALTER TABLE template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY template_versions_tenant_isolation ON template_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY template_versions_migration_bypass ON template_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
