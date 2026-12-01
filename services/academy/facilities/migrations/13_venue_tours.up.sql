-- facilities: the virtual tour of a venue on the academy's website (LV9, ACA-1496), behind the flag
-- facilities.venueTour (off everywhere: every endpoint answers not_found, and the website gets no tour).
--
-- venue_tours: what an academy chose to show of one venue, one row per venue (no row = no tour). The tour is
-- built at read time from the venue's latest PUBLISHED model (venue_versions), and only from the model spaces
-- named in space_ids; a space removed by a later version simply drops out. Places only: no person, booking or
-- count is stored here, and the public read never carries a schedule link, a gate's note or a fixture's name.
-- show_location: whether the venue's map pin may be shown.
--
-- New table only.

CREATE TABLE venue_tours (
  venue_id      uuid PRIMARY KEY,               -- the scheduling resource of kind venue (res_…)
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                  -- the venue's branch node
  scope_path    ltree NOT NULL,
  published     boolean NOT NULL,               -- shown on the academy's website (with the flag on)
  space_ids     jsonb NOT NULL,                 -- model space ids to show, each once
  show_location boolean NOT NULL,
  version       int NOT NULL,                   -- optimistic lock
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL,
  CONSTRAINT venue_tours_space_ids_check CHECK (jsonb_typeof(space_ids) = 'array' AND jsonb_array_length(space_ids) <= 300),
  CONSTRAINT venue_tours_published_spaces_check CHECK (NOT published OR jsonb_array_length(space_ids) >= 1),
  CONSTRAINT venue_tours_version_check CHECK (version >= 1)
);

-- venue_tours: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_tours_tenant_idx ON venue_tours (tenant_id);
CREATE INDEX IF NOT EXISTS venue_tours_scope_path_gist ON venue_tours USING GIST (scope_path);
ALTER TABLE venue_tours ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_tours FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_tours_tenant_isolation ON venue_tours
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_tours_migration_bypass ON venue_tours
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
