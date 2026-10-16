-- Template overrides: per-locale text replacements for notification kinds.
-- Versions are append-only; the published_version pointer moves on publish/revert.

CREATE TABLE template_overrides (
  id                 uuid PRIMARY KEY,                                    -- nov_…
  tenant_id          uuid NOT NULL,
  template_key       text NOT NULL,
  locale             text NOT NULL CHECK (locale IN ('en', 'ar', 'ru')),
  published_version  int NULL,
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  CONSTRAINT template_overrides_tenant_key_locale UNIQUE (tenant_id, template_key, locale)
);
CREATE INDEX IF NOT EXISTS template_overrides_tenant_idx ON template_overrides (tenant_id);
ALTER TABLE template_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY template_overrides_tenant_isolation ON template_overrides
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY template_overrides_migration_bypass ON template_overrides
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE template_override_versions (
  override_id  uuid NOT NULL REFERENCES template_overrides (id) ON DELETE CASCADE,
  version       int NOT NULL CHECK (version > 0),
  tenant_id     uuid NOT NULL,
  title         text NULL CHECK (title IS NULL OR (length(title) > 0 AND length(title) <= 120)),
  body          text NOT NULL CHECK (length(body) > 0 AND length(body) <= 1000),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL,
  PRIMARY KEY (override_id, version)
);
CREATE INDEX IF NOT EXISTS template_override_versions_tenant_idx ON template_override_versions (tenant_id);
ALTER TABLE template_override_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_override_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY template_override_versions_tenant_isolation ON template_override_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY template_override_versions_migration_bypass ON template_override_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Prevent UPDATE and DELETE on template_override_versions (append-only).
CREATE OR REPLACE FUNCTION enforce_append_only_versions()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'template_override_versions is append-only (UPDATE and DELETE are not allowed)';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER template_override_versions_append_only
  BEFORE UPDATE OR DELETE ON template_override_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only_versions();
