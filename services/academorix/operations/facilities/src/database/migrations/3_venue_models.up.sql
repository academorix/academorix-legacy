-- facilities: the venue's shape (Venue in 3D, ADR 0058, D1 to D8).
--
-- One JSON document per venue (@academorix/venue-geometry VenueModel, schema 1): the plot, buildings with their
-- levels, spaces with kind / position / size / rotation / level (each names the scheduling resource it
-- draws), paths, gates and fixtures. Places only: no person, booking or count is ever stored here (D7).
--
-- venue_models: the draft of each venue (one row per venue resource), with an optimistic version.
-- venue_versions: every published version, append-only; the live page reads the latest. Restoring a
-- version publishes it again as a new version (D5).

CREATE TABLE venue_models (
  venue_id          uuid PRIMARY KEY,             -- the scheduling resource of kind venue (res_…)
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,                -- the venue's branch node
  scope_path        ltree NOT NULL,
  draft             jsonb NOT NULL,               -- VenueModel, validated by @academorix/venue-geometry
  draft_version     int NOT NULL,                 -- optimistic lock on the draft
  published_version int NULL,                     -- latest venue_versions.version, null = never published
  updated_by        uuid NOT NULL,
  updated_at        timestamptz NOT NULL
);

CREATE TABLE venue_versions (
  venue_id      uuid NOT NULL,
  version       int NOT NULL,
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  model         jsonb NOT NULL,
  note          text NULL,                        -- "Restored version 3", or what changed (no personal data)
  restored_from int NULL,
  published_by  uuid NOT NULL,
  published_at  timestamptz NOT NULL,
  PRIMARY KEY (venue_id, version)
);

-- venue_models: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_models_tenant_idx ON venue_models (tenant_id);
CREATE INDEX IF NOT EXISTS venue_models_scope_path_gist ON venue_models USING GIST (scope_path);
ALTER TABLE venue_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_models FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_models_tenant_isolation ON venue_models
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_models_migration_bypass ON venue_models
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- venue_versions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_versions_tenant_idx ON venue_versions (tenant_id);
CREATE INDEX IF NOT EXISTS venue_versions_scope_path_gist ON venue_versions USING GIST (scope_path);
ALTER TABLE venue_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_versions_tenant_isolation ON venue_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_versions_migration_bypass ON venue_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
