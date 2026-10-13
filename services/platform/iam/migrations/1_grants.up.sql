-- iam: grants on scope paths + the per-(tenant, user) grants version.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE grants (
  id              uuid PRIMARY KEY,              -- UUIDv7; public id grt_…
  tenant_id       uuid NOT NULL,                 -- owning academy
  scope_id        uuid NOT NULL,                 -- the scope node the grant is on (tenancy.scopes.id)
  scope_path      ltree NOT NULL,                -- denormalised node path; rewritten on scope moves
  subject_user_id uuid NOT NULL,                 -- who holds it (identity user)
  role            text NULL,                     -- @academorix/iam role key, or
  permission      text NULL,                     -- one permission key (exactly one of the two)
  conditions      text[] NOT NULL DEFAULT '{}',  -- narrowing conditions (own-teams, own-children, …)
  starts_at       timestamptz NULL,
  expires_at      timestamptz NULL,              -- exclusive
  note            text NULL,                     -- why it was given (Access UI + audit)
  created_by      uuid NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  revoked_at      timestamptz NULL,              -- revocation is soft: history stays
  revoked_by      uuid NULL,
  CONSTRAINT grants_role_xor_permission CHECK ((role IS NULL) <> (permission IS NULL))
);
CREATE INDEX grants_subject_idx ON grants (tenant_id, subject_user_id) WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS grants_tenant_idx ON grants (tenant_id);
CREATE INDEX IF NOT EXISTS grants_scope_path_gist ON grants USING GIST (scope_path);
ALTER TABLE grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE grants FORCE ROW LEVEL SECURITY;
CREATE POLICY grants_tenant_isolation ON grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY grants_migration_bypass ON grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE grant_versions (
  tenant_id uuid NOT NULL,
  user_id   uuid NOT NULL,
  version   bigint NOT NULL,                     -- bumped on every change to this user's grants here
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS grant_versions_tenant_idx ON grant_versions (tenant_id);
ALTER TABLE grant_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE grant_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY grant_versions_tenant_isolation ON grant_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY grant_versions_migration_bypass ON grant_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
