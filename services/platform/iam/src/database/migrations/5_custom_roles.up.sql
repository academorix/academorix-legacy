-- iam: academy-defined roles (ADR 0032). A custom role is a named set of permissions built from
-- the permission groups scoped API keys use, never a restricted permission and never
-- iam.grants.manage. A grant gives it as role = 'custom:<rol_…>' and the resolver expands it
-- into plain permission grants, so AuthData never carries the role name.
--
--   groups       permission-group id -> 'full' | 'read' (what the author picked)
--   permissions  the expanded permission keys at the time of the last save: a catalog addition
--                never widens a role that already exists
--
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id.

CREATE TABLE custom_roles (
  id          uuid PRIMARY KEY,                  -- UUIDv7; public id rol_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  description text NULL,
  groups      jsonb NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  created_by  uuid NULL,
  updated_by  uuid NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE UNIQUE INDEX custom_roles_name_idx ON custom_roles (tenant_id, lower(name));
CREATE INDEX IF NOT EXISTS custom_roles_tenant_idx ON custom_roles (tenant_id);
ALTER TABLE custom_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY custom_roles_tenant_isolation ON custom_roles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY custom_roles_migration_bypass ON custom_roles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Find the holders of a role (edit bumps their versions; delete is refused while any exist).
CREATE INDEX grants_role_idx ON grants (tenant_id, role) WHERE role LIKE 'custom:%' AND revoked_at IS NULL;
