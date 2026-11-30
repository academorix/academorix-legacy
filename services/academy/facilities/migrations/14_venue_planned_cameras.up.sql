-- facilities: camera planning on the venue plan (LV13, ACA-1499), behind the flag facilities.cameraPlan (off
-- everywhere: every camera-plan endpoint answers not_found and nothing is stored).
--
-- venue_planned_cameras: a camera an academy plans on one venue's published plan: where it would stand (plan metres
-- from the plan's left and top edges), how high, which way it would look (degrees clockwise from the plan's up), how
-- far it is tilted down, the lens's horizontal angle, the plan space it is meant for (a model space id, not a
-- schedule id), how its picture would travel once it is real (recorder | own_stream | phone) and an optional note on
-- what it would be mounted on. Planning only: nothing records, connects or holds a picture, and no row holds a person
-- (updated_by / created_by are member ids for the history). What each camera would see is worked out at read time
-- from the latest published plan; a space removed by a later plan leaves the camera listed without coverage.
--
-- New table only. Kept apart from any real camera: planning a camera never makes one.

CREATE TABLE venue_planned_cameras (
  id           uuid PRIMARY KEY,                -- fpc_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,                   -- the venue's branch node
  scope_path   ltree NOT NULL,
  venue_id     uuid NOT NULL,                   -- the scheduling resource of kind venue (res_…)
  name         text NOT NULL,                   -- the academy's own name for it ("Pitch 1 north")
  space_id     text NOT NULL,                   -- a space id of the venue model
  x_m          double precision NOT NULL,       -- from the plan's left edge, metres
  y_m          double precision NOT NULL,       -- from the plan's top edge, metres
  height_m     double precision NOT NULL,
  tilt_deg     double precision NOT NULL,       -- down from level
  heading_deg  double precision NOT NULL,       -- clockwise from the plan's up
  lens_deg     double precision NOT NULL,       -- horizontal angle of view
  feed         text NOT NULL,
  mounted_on   text,
  version      int NOT NULL,                    -- optimistic lock
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_by   uuid NOT NULL,
  updated_at   timestamptz NOT NULL,
  CONSTRAINT venue_planned_cameras_name_check CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT venue_planned_cameras_space_check CHECK (space_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  CONSTRAINT venue_planned_cameras_position_check CHECK (x_m BETWEEN 0 AND 2000 AND y_m BETWEEN 0 AND 2000),
  CONSTRAINT venue_planned_cameras_height_check CHECK (height_m BETWEEN 0.5 AND 40),
  CONSTRAINT venue_planned_cameras_tilt_check CHECK (tilt_deg BETWEEN 0 AND 90),
  CONSTRAINT venue_planned_cameras_heading_check CHECK (heading_deg >= 0 AND heading_deg < 360),
  CONSTRAINT venue_planned_cameras_lens_check CHECK (lens_deg BETWEEN 20 AND 170),
  CONSTRAINT venue_planned_cameras_feed_check CHECK (feed IN ('recorder', 'own_stream', 'phone')),
  CONSTRAINT venue_planned_cameras_mounted_on_check CHECK (mounted_on IS NULL OR char_length(mounted_on) BETWEEN 1 AND 160),
  CONSTRAINT venue_planned_cameras_version_check CHECK (version >= 1)
);
-- One name per venue, whatever the case: the plan and the list name a camera by it.
CREATE UNIQUE INDEX venue_planned_cameras_name_unique ON venue_planned_cameras (tenant_id, venue_id, lower(name));
CREATE INDEX venue_planned_cameras_venue_idx ON venue_planned_cameras (tenant_id, venue_id);

-- venue_planned_cameras: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_planned_cameras_tenant_idx ON venue_planned_cameras (tenant_id);
CREATE INDEX IF NOT EXISTS venue_planned_cameras_scope_path_gist ON venue_planned_cameras USING GIST (scope_path);
ALTER TABLE venue_planned_cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_planned_cameras FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_planned_cameras_tenant_isolation ON venue_planned_cameras
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_planned_cameras_migration_bypass ON venue_planned_cameras
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
