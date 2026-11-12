-- video-analysis, AI scope wave 2 (slice w2-studio-moment-ask): sampled positions per track and
-- for the ball, for "Open this moment in Coach Studio". Numbered from 30 upward (lane rule: a
-- later merge renumbers it).
-- Positions only: NO frames, images, crops, face data or video. One row per track (or the ball,
-- track_id 'ball'): a position every step_ms from the start of the video, as flat x, y pairs in
-- metres with a null pair while unseen. No athlete id: who a track is stays in
-- video_track_identities (coach-confirmed, consent-checked).
-- Behind video.studioMoment (off everywhere): the worker is not asked for paths and any a result
-- carries are dropped at ingest while it is off. Deleted with the match (cascade).
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE; template tenantTableSql).

CREATE TABLE video_track_paths (
  id          uuid PRIMARY KEY,                      -- vtp_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,                         -- vjb_…
  track_id    text NOT NULL,                         -- the worker's track id (t1 …) or 'ball'
  step_ms     integer NOT NULL,                      -- one sample every step_ms from 0
  xy          jsonb NOT NULL,                        -- [x0, y0, x1, y1, …] metres, null pairs while unseen
  CONSTRAINT video_track_paths_step_chk CHECK (step_ms BETWEEN 500 AND 60000)
);
CREATE UNIQUE INDEX video_track_paths_uidx ON video_track_paths (match_id, track_id);

-- video_track_paths: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_track_paths_tenant_idx ON video_track_paths (tenant_id);
ALTER TABLE video_track_paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_track_paths FORCE ROW LEVEL SECURITY;
CREATE POLICY video_track_paths_tenant_isolation ON video_track_paths
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_track_paths_migration_bypass ON video_track_paths
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
