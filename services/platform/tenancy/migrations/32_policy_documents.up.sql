-- The academy's own policy texts (terms, refund, privacy): one working draft per kind and an
-- append-only list of published versions (who, when). Raw tables like scope_settings: tenancy
-- reads and writes them in policies.ts only. The author's display name is a snapshot taken at
-- write time (as in audit trails), so history stays readable after a member leaves.
CREATE TABLE policy_drafts (
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('terms', 'refund', 'privacy')),
  body        text NOT NULL CHECK (length(body) <= 50000),
  -- 'blank' = typed by the academy, 'starter' = began from the platform starter text.
  origin      text NOT NULL DEFAULT 'blank' CHECK (origin IN ('blank', 'starter')),
  updated_by  text NOT NULL,                 -- usr_…
  updated_by_name text NOT NULL DEFAULT '',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind)
);

CREATE TABLE policy_versions (
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('terms', 'refund', 'privacy')),
  version     integer NOT NULL CHECK (version >= 1),
  body        text NOT NULL CHECK (length(body) <= 50000),
  origin      text NOT NULL DEFAULT 'blank' CHECK (origin IN ('blank', 'starter')),
  published_by text NOT NULL,                -- usr_…
  published_by_name text NOT NULL DEFAULT '',
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, version)
);

ALTER TABLE policy_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY policy_drafts_tenant_isolation ON policy_drafts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY policy_drafts_migration_bypass ON policy_drafts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY policy_versions_tenant_isolation ON policy_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY policy_versions_migration_bypass ON policy_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
