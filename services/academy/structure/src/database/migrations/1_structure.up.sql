-- structure: organizations, branches, regions, seasons, registration windows, age rules.
-- Tenant isolation: every table has tenant_id, RLS ENABLE + FORCE and a policy on
-- app.tenant_id (template: @academorix/db tenantTableSql). Scoped tables carry
-- scope_id + scope_path (GiST) and follow `scope-changed` moves.

CREATE EXTENSION IF NOT EXISTS ltree;

-- Regions: tax/currency zones within a tenant.
CREATE TABLE structure_regions (
  tenant_id   uuid NOT NULL,
  id          uuid PRIMARY KEY,               -- public id reg_…
  name        text NOT NULL,
  currency    text NOT NULL,                 -- ISO 4217
  tax_rate    integer NOT NULL,              -- basis points (1500 = 15%)
  countries   text[] NOT NULL DEFAULT '{}',  -- ISO 3166-1 alpha-2
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX structure_regions_tenant_idx ON structure_regions (tenant_id);

-- Organizations: multi-academy groups (or the default org).
CREATE TABLE structure_organizations (
  tenant_id           uuid NOT NULL,
  scope_id            uuid PRIMARY KEY,      -- = the organization's scope node id
  scope_path          ltree NOT NULL,
  name                text NOT NULL,
  is_default          boolean NOT NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL
);
CREATE INDEX structure_organizations_tenant_idx ON structure_organizations (tenant_id);
CREATE INDEX structure_organizations_scope_path_gist ON structure_organizations USING GIST (scope_path);

-- Branches: locations offering classes.
CREATE TABLE structure_branches (
  tenant_id             uuid NOT NULL,
  scope_id              uuid PRIMARY KEY,    -- = the branch's scope node id
  scope_path            ltree NOT NULL,
  organization_scope_id uuid NOT NULL,        -- the parent organization
  region_id             uuid NOT NULL,
  name                  text NOT NULL,
  address               text NOT NULL,
  city                  text NOT NULL,
  sports                text[] NOT NULL,
  capacity              integer NULL,          -- max athletes across all teams
  facilities            text[] NOT NULL DEFAULT '{}',
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL
);
CREATE INDEX structure_branches_tenant_idx ON structure_branches (tenant_id);
CREATE INDEX structure_branches_scope_path_gist ON structure_branches USING GIST (scope_path);
CREATE INDEX structure_branches_organization_idx ON structure_branches (tenant_id, organization_scope_id);

-- Seasons: containers for teams under an organization.
CREATE TABLE structure_seasons (
  tenant_id             uuid NOT NULL,
  id                    uuid PRIMARY KEY,     -- public id sea_…
  organization_scope_id uuid NOT NULL,
  name                  text NOT NULL,
  status                text NOT NULL,         -- upcoming | active | closed | archived
  starts_on             date NOT NULL,
  ends_on               date NOT NULL,
  age_cutoff            date NOT NULL,         -- for age eligibility
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL
);
CREATE INDEX structure_seasons_tenant_idx ON structure_seasons (tenant_id);
CREATE INDEX structure_seasons_organization_idx ON structure_seasons (tenant_id, organization_scope_id);

-- Registration windows: open periods for enrollment.
CREATE TABLE structure_registration_windows (
  tenant_id   uuid NOT NULL,
  id          uuid PRIMARY KEY,               -- public id win_…
  season_id   uuid NOT NULL,
  team_id     uuid NULL,                      -- null = season-wide
  name        text NOT NULL,
  opens_at    timestamptz NOT NULL,
  closes_at   timestamptz NOT NULL,
  capacity    integer NULL,                   -- null = uncapped
  registered  integer NOT NULL DEFAULT 0,
  scope       text NOT NULL,                  -- team | season
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX structure_registration_windows_tenant_idx ON structure_registration_windows (tenant_id);
CREATE INDEX structure_registration_windows_season_idx ON structure_registration_windows (tenant_id, season_id);

-- Age rules: eligibility cut-offs per age group per season.
CREATE TABLE structure_age_rules (
  tenant_id   uuid NOT NULL,
  id          uuid PRIMARY KEY,               -- public id agr_…
  season_id   uuid NOT NULL,
  age_group   text NOT NULL,                  -- e.g. "U10"
  cutoff      date NOT NULL,
  min_age     integer NULL,
  max_age     integer NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX structure_age_rules_tenant_idx ON structure_age_rules (tenant_id);
CREATE INDEX structure_age_rules_season_idx ON structure_age_rules (tenant_id, season_id);
CREATE UNIQUE INDEX structure_age_rules_one_per_group ON structure_age_rules (season_id, lower(age_group));

-- Team profiles: local read model (the authoritative team scope node is in tenancy).
CREATE TABLE structure_team_profiles (
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,
  scope_path  ltree NOT NULL,
  team_id     uuid PRIMARY KEY,               -- = the team's scope node id
  season_id   uuid NULL,
  name        text NOT NULL,
  sport_key   text NOT NULL,
  age_group   text NOT NULL,
  level       text NOT NULL,
  capacity    integer NOT NULL,
  status      text NOT NULL,
  coaches     jsonb NOT NULL DEFAULT '[]',    -- [{staffId, role}]
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX structure_team_profiles_tenant_idx ON structure_team_profiles (tenant_id);
CREATE INDEX structure_team_profiles_scope_path_gist ON structure_team_profiles USING GIST (scope_path);
CREATE INDEX structure_team_profiles_season_idx ON structure_team_profiles (tenant_id, season_id);

-- RLS (tenantTableSql output per tenant-owned table)

ALTER TABLE structure_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_regions FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_regions_tenant_isolation ON structure_regions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_regions_migration_bypass ON structure_regions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_organizations_tenant_isolation ON structure_organizations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_organizations_migration_bypass ON structure_organizations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_branches FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_branches_tenant_isolation ON structure_branches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_branches_migration_bypass ON structure_branches
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_seasons FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_seasons_tenant_isolation ON structure_seasons
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_seasons_migration_bypass ON structure_seasons
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_registration_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_registration_windows FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_registration_windows_tenant_isolation ON structure_registration_windows
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_registration_windows_migration_bypass ON structure_registration_windows
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_age_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_age_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_age_rules_tenant_isolation ON structure_age_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_age_rules_migration_bypass ON structure_age_rules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_team_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_team_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_team_profiles_tenant_isolation ON structure_team_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_team_profiles_migration_bypass ON structure_team_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
