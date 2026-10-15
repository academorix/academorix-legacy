-- Template versions: append-only history with current pointer
-- Design: template_versions carries the history; templates.version points to the current one

-- Add version column to templates (current version pointer)
ALTER TABLE templates ADD COLUMN version integer NOT NULL DEFAULT 1;

-- Create template_versions table (append-only history)
CREATE TABLE template_versions (
  template_id uuid NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  version integer NOT NULL,
  name text NOT NULL,
  channels text[] NOT NULL,
  content jsonb NOT NULL,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (template_id, version)
);

-- RLS on template_versions (same tenant isolation as templates)
ALTER TABLE template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_versions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON template_versions
  USING (template_id IN (SELECT id FROM templates WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid));

CREATE POLICY template_versions_migration_bypass ON template_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Append-only trigger: prevent UPDATE and DELETE on template_versions
CREATE OR REPLACE FUNCTION enforce_append_only_template_versions()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'template_versions is append-only (UPDATE prohibited)';
  ELSIF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'template_versions is append-only (DELETE prohibited)';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_versions_append_only
  BEFORE UPDATE OR DELETE ON template_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only_template_versions();

-- Backfill existing templates to version 1 (FORCE RLS: needs the bypass clause)
SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO template_versions (template_id, version, name, channels, content, updated_by, updated_at)
SELECT id, 1, name, channels, content, updated_by, updated_at
FROM templates;
SELECT set_config('app.bypass_rls', '', false);

-- Drop DEFAULT from templates.version after backfill (entity expects no default)
ALTER TABLE templates ALTER COLUMN version DROP DEFAULT;

-- Index for efficient version lookups
CREATE INDEX idx_template_versions_template ON template_versions(template_id);
