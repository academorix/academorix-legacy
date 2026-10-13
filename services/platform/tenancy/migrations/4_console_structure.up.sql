-- Console structure (BE-2, 2026-09-30): what the structure / seasons / regions / sports screens
-- need beyond the scope tree and structure_{seasons,teams,staff}.
--
--   structure_regions  the academy's commercial regions (currency, tax, locale, time zone) —
--                      the billing side of a branch; one derived from the tenant until saved.
--   structure_nodes    profiles of branch / organization scope nodes (address, city, sports,
--                      capacity, facilities, pin; organization default + accent colour).
-- Public business data only (no personal data). RLS ENABLE + FORCE, tenant policy + the
-- migration bypass clause, like every tenant-owned table here.

CREATE TABLE structure_regions (
  tenant_id  uuid NOT NULL,
  region_id  uuid NOT NULL,                      -- public id reg_…
  profile    jsonb NOT NULL,                     -- Region (name, currency, locale, timezone, taxBps, countries)
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, region_id)
);

CREATE TABLE structure_nodes (
  tenant_id  uuid NOT NULL,
  scope_id   uuid NOT NULL,                      -- the branch / organization scope node
  kind       text NOT NULL,                      -- branch | organization
  profile    jsonb NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, scope_id)
);

ALTER TABLE structure_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_regions FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_regions_tenant_isolation ON structure_regions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_regions_migration_bypass ON structure_regions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_nodes FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_nodes_tenant_isolation ON structure_nodes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_nodes_migration_bypass ON structure_nodes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
