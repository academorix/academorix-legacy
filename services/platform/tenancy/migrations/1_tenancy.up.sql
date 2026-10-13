-- tenancy: accounts, tenants, business entities, scope levels and the scope tree.
-- accounts / tenants are the global registry (no tenant_id, no RLS): a tenant row IS the tenant.
-- Everything else: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE accounts (
  id         uuid PRIMARY KEY,                   -- UUIDv7; public id acc_…
  name       text NOT NULL,                      -- the customer's name ("Elite Group")
  created_at timestamptz NOT NULL
);

CREATE TABLE tenants (
  id                 uuid PRIMARY KEY,           -- UUIDv7; public id ten_… — the isolation key everywhere
  account_id         uuid NOT NULL REFERENCES accounts (id),
  slug               text NOT NULL UNIQUE,       -- workspace subdomain (a UI hint, never authority)
  name               text NOT NULL,
  business_type      text NOT NULL,
  logo_url           text NULL,
  brand_color        text NOT NULL,
  reporting_currency text NOT NULL,              -- ISO 4217
  sports             jsonb NOT NULL DEFAULT '[]',
  flags              jsonb NOT NULL DEFAULT '{}',
  status             text NOT NULL,              -- active | setup | suspended
  created_at         timestamptz NOT NULL
);
CREATE INDEX tenants_account_idx ON tenants (account_id);

-- Account-owned: visible from every academy of the same account.
CREATE TABLE business_entities (
  id                 uuid PRIMARY KEY,           -- public id ent_…
  tenant_id          uuid NOT NULL,              -- the academy it was created from
  account_id         uuid NOT NULL,
  legal_name         text NOT NULL,
  country            text NOT NULL,              -- ISO 3166-1 alpha-2
  type               text NOT NULL,              -- company | individual
  vat_number         text NULL,
  cr_number          text NULL,
  address            text NOT NULL,
  status             text NOT NULL,              -- active | archived
  assigned_scope_ids text[] NOT NULL DEFAULT '{}',
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL
);
CREATE INDEX business_entities_account_idx ON business_entities (account_id);
CREATE INDEX IF NOT EXISTS business_entities_tenant_idx ON business_entities (tenant_id);
ALTER TABLE business_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_entities FORCE ROW LEVEL SECURITY;
CREATE POLICY business_entities_account_isolation ON business_entities
  USING (account_id = (SELECT t.account_id FROM tenants t
                       WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (account_id = (SELECT t.account_id FROM tenants t
                            WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
              AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE scope_configs (
  tenant_id  uuid PRIMARY KEY,
  enabled    text[] NOT NULL,                    -- level keys in use (root + leaf always on)
  labels     jsonb NOT NULL DEFAULT '{}',        -- per-level label overrides
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS scope_configs_tenant_idx ON scope_configs (tenant_id);
ALTER TABLE scope_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE scope_configs FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_configs_tenant_isolation ON scope_configs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scope_configs_migration_bypass ON scope_configs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE scopes (
  id         uuid PRIMARY KEY,                   -- public id scp_…; this IS the scope_id
  tenant_id  uuid NOT NULL,
  type       text NOT NULL,                      -- scope-type key (academy, organization, region, branch, team)
  name       text NOT NULL,
  path       ltree NOT NULL,                     -- a grant on a path covers every descendant
  parent_id  uuid NULL REFERENCES scopes (id),
  status     text NOT NULL,                      -- provisioning | active | archived
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX scopes_tenant_path_live_key ON scopes (tenant_id, path) WHERE status <> 'archived';
CREATE INDEX scopes_provisioning_idx ON scopes (created_at) WHERE status = 'provisioning';
CREATE INDEX IF NOT EXISTS scopes_tenant_idx ON scopes (tenant_id);
CREATE INDEX IF NOT EXISTS scopes_path_gist ON scopes USING GIST (path);
ALTER TABLE scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE scopes FORCE ROW LEVEL SECURITY;
CREATE POLICY scopes_tenant_isolation ON scopes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scopes_migration_bypass ON scopes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
