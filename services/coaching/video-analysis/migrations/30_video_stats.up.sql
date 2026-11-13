-- video-analysis, AI scope wave 2 (slice w2-detector-stats; ADR 0041 / 0042): player heat maps
-- and venue pitch calibrations. Numbered from 30 (lane rule: a later merge renumbers it).
-- Positions and numbers only: NO frames, images, crops, face data or video. A heat map is a grid
-- of per-mille shares of a track's time; a calibration is the landmarks a coach marked as shares
-- of the video frame (u, v in 0..1), never the frame itself.
-- Both behind flags (off everywhere): video.analysis.playerStats (heat maps are dropped at ingest
-- while it is off) and video.analysis.calibration (no calibration is saved or sent while off).
-- Tenant isolation: both tables tenant-owned (RLS ENABLE + FORCE; template tenantTableSql).

CREATE TABLE video_track_heatmaps (
  id          uuid PRIMARY KEY,                      -- vhm_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,                         -- vjb_…
  track_id    text NOT NULL,                         -- the worker's track id (t1 …)
  grid_cols   integer NOT NULL,                      -- cells along the pitch length
  grid_rows   integer NOT NULL,                      -- cells across the width
  cells       jsonb NOT NULL,                        -- grid_cols x grid_rows integers 0..1000 (per mille), row-major
  CONSTRAINT video_track_heatmaps_grid_chk CHECK (grid_cols BETWEEN 2 AND 24 AND grid_rows BETWEEN 2 AND 16)
);
CREATE UNIQUE INDEX video_track_heatmaps_uidx ON video_track_heatmaps (match_id, track_id);

CREATE TABLE video_venue_calibrations (
  id           uuid PRIMARY KEY,                     -- vcl_…
  tenant_id    uuid NOT NULL,
  venue_key    text NOT NULL,                        -- the fixture venue, normalised (videoVenueKey)
  venue_label  text NOT NULL,                        -- the venue as the fixture names it
  sport_key    text NOT NULL,                        -- landmarks are the sport's (sportVideo)
  points       jsonb NOT NULL,                       -- [{ landmark, u, v }] u / v = shares of the video frame
  pitch_length_m double precision NOT NULL,          -- the pitch the landmarks were measured on
  pitch_width_m  double precision NOT NULL,
  set_by       uuid NOT NULL,                        -- usr_… the coach
  set_at       timestamptz NOT NULL
);
CREATE UNIQUE INDEX video_venue_calibrations_uidx
  ON video_venue_calibrations (tenant_id, venue_key, sport_key);

-- video_track_heatmaps: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_track_heatmaps_tenant_idx ON video_track_heatmaps (tenant_id);
ALTER TABLE video_track_heatmaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_track_heatmaps FORCE ROW LEVEL SECURITY;
CREATE POLICY video_track_heatmaps_tenant_isolation ON video_track_heatmaps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_track_heatmaps_migration_bypass ON video_track_heatmaps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_venue_calibrations: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_venue_calibrations_tenant_idx ON video_venue_calibrations (tenant_id);
ALTER TABLE video_venue_calibrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_venue_calibrations FORCE ROW LEVEL SECURITY;
CREATE POLICY video_venue_calibrations_tenant_isolation ON video_venue_calibrations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_venue_calibrations_migration_bypass ON video_venue_calibrations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
