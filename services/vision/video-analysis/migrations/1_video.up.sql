-- video-analysis (phase 5a, ADR 0041; plan ai-full-scope §9): matches under analysis, their jobs,
-- tracked identities, detected events and per-player metrics. Structured numbers only: NO frames,
-- images, crops, face data, appearance embeddings or video in the database — the raw video is a
-- private `match_video` file slot in services/platform/files, referenced here by file id and
-- object key (never a URL) and purged after 30 days (video_matches.retention_until).
-- Identity is a shirt number read by OCR plus the coach's confirmation; only an athlete with a
-- current `video_analysis` consent can be linked (athlete_id), and withdrawing it unlinks the
-- tracks and deletes their metrics.
-- Tenant isolation: every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql).

CREATE TABLE video_matches (
  id               uuid PRIMARY KEY,                 -- vmt_…
  tenant_id        uuid NOT NULL,
  fixture_id       uuid NOT NULL,                    -- fxt_… (competition)
  team_id          uuid NOT NULL,                    -- tea_… the analysed team (ours)
  sport_key        text NOT NULL,
  team_side        text NOT NULL,                    -- home | away: our side in the fixture
  starts_at        timestamptz NOT NULL,             -- kick-off (the readings' measured_at)
  status           text NOT NULL,                    -- awaiting_upload | processing | review | approved | failed
  video_state      text NOT NULL,                    -- none | stored | purged
  file_id          uuid NULL,                        -- file_… the private match_video file slot
  object_key       text NULL,                        -- its object key (never a URL); NULL once purged
  duration_s       integer NULL,
  pitch_length_m   double precision NULL,            -- from the job's result (plan vs actual)
  pitch_width_m    double precision NULL,
  uploaded_at      timestamptz NULL,
  retention_until  timestamptz NULL,                 -- raw video purge date (uploaded_at + 30 days)
  created_by       uuid NOT NULL,                    -- usr_… the coach
  created_at       timestamptz NOT NULL,
  approved_by      uuid NULL,
  approved_at      timestamptz NULL,
  CONSTRAINT video_matches_status_chk
    CHECK (status IN ('awaiting_upload', 'processing', 'review', 'approved', 'failed')),
  CONSTRAINT video_matches_video_state_chk CHECK (video_state IN ('none', 'stored', 'purged')),
  CONSTRAINT video_matches_side_chk CHECK (team_side IN ('home', 'away'))
);
CREATE UNIQUE INDEX video_matches_fixture_uidx ON video_matches (tenant_id, fixture_id, team_id);
CREATE INDEX video_matches_retention_idx ON video_matches (retention_until)
  WHERE video_state = 'stored';

CREATE TABLE video_jobs (
  id           uuid PRIMARY KEY,                     -- vjb_…
  tenant_id    uuid NOT NULL,
  match_id     uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  stage        text NOT NULL,                        -- frames | detect | track | identity | pitch | events | metrics
  status       text NOT NULL,                        -- queued | running | succeeded | failed
  attempts     integer NOT NULL DEFAULT 0,
  runner       text NOT NULL,                        -- fake (the only runner before the video DPIA) | batch
  gpu_seconds  integer NOT NULL DEFAULT 0,
  credits      integer NOT NULL DEFAULT 0,           -- AI credits metered for it (ai.meterExternal)
  error_code   text NULL,                            -- a stable code, never a stack or a frame
  created_at   timestamptz NOT NULL,
  started_at   timestamptz NULL,
  finished_at  timestamptz NULL,
  CONSTRAINT video_jobs_status_chk CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  CONSTRAINT video_jobs_stage_chk
    CHECK (stage IN ('frames', 'detect', 'track', 'identity', 'pitch', 'events', 'metrics')),
  CONSTRAINT video_jobs_counts_chk CHECK (attempts >= 0 AND gpu_seconds >= 0 AND credits >= 0)
);
CREATE INDEX video_jobs_match_idx ON video_jobs (match_id);

CREATE TABLE video_track_identities (
  id                 uuid PRIMARY KEY,               -- vti_…
  tenant_id          uuid NOT NULL,
  match_id           uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  track_id           text NOT NULL,                  -- the worker's track id (t1 …)
  team_side          text NOT NULL,                  -- home | away | unknown
  role               text NOT NULL,                  -- player | goalkeeper | referee
  shirt_number       integer NULL,                   -- read by OCR; never a face
  number_confidence  double precision NOT NULL,
  avg_x_m            double precision NOT NULL,      -- average pitch position (plan vs actual)
  avg_y_m            double precision NOT NULL,
  athlete_id         uuid NULL,                      -- ath_… only a video-consented athlete, set by the coach
  suggested_athlete_id uuid NULL,                    -- the roster athlete with that shirt number (consented only)
  confirmed_by       uuid NULL,                      -- usr_…
  confirmed_at       timestamptz NULL
);
CREATE UNIQUE INDEX video_track_identities_track_uidx
  ON video_track_identities (match_id, track_id);
CREATE INDEX video_track_identities_athlete_idx
  ON video_track_identities (tenant_id, athlete_id) WHERE athlete_id IS NOT NULL;

CREATE TABLE video_events (
  id          uuid PRIMARY KEY,                      -- vme_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,                         -- vjb_…
  kind        text NOT NULL,                         -- sprint | pass | shot | possession | press
  t_ms        integer NOT NULL,
  track_id    text NULL,
  x_m         double precision NOT NULL,
  y_m         double precision NOT NULL,
  confidence  double precision NOT NULL
);
CREATE INDEX video_events_match_idx ON video_events (match_id, t_ms);

CREATE TABLE video_player_metrics (
  id          uuid PRIMARY KEY,                      -- vpm_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,                         -- vjb_…
  track_id    text NOT NULL,
  athlete_id  uuid NULL,                             -- set only while the track is linked to a consented athlete
  metric      text NOT NULL,                         -- a VIDEO_METRICS key (unit in the key)
  value       double precision NOT NULL,
  confidence  double precision NOT NULL
);
CREATE UNIQUE INDEX video_player_metrics_uidx ON video_player_metrics (match_id, track_id, metric);
CREATE INDEX video_player_metrics_athlete_idx
  ON video_player_metrics (tenant_id, athlete_id) WHERE athlete_id IS NOT NULL;

-- video_matches: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_matches_tenant_idx ON video_matches (tenant_id);
ALTER TABLE video_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_matches FORCE ROW LEVEL SECURITY;
CREATE POLICY video_matches_tenant_isolation ON video_matches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_matches_migration_bypass ON video_matches
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_jobs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_jobs_tenant_idx ON video_jobs (tenant_id);
ALTER TABLE video_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY video_jobs_tenant_isolation ON video_jobs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_jobs_migration_bypass ON video_jobs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_track_identities: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_track_identities_tenant_idx ON video_track_identities (tenant_id);
ALTER TABLE video_track_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_track_identities FORCE ROW LEVEL SECURITY;
CREATE POLICY video_track_identities_tenant_isolation ON video_track_identities
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_track_identities_migration_bypass ON video_track_identities
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_events: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_events_tenant_idx ON video_events (tenant_id);
ALTER TABLE video_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_events FORCE ROW LEVEL SECURITY;
CREATE POLICY video_events_tenant_isolation ON video_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_events_migration_bypass ON video_events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_player_metrics: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_player_metrics_tenant_idx ON video_player_metrics (tenant_id);
ALTER TABLE video_player_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_player_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY video_player_metrics_tenant_isolation ON video_player_metrics
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_player_metrics_migration_bypass ON video_player_metrics
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
-- known_tenants: which academies the raw video retention cron visits (written with each match).
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);
