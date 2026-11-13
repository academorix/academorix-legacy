-- Trial-day assessment from video (AI scope wave 2, flag video.trialDay; renumbered from 31 at
-- the merge, after 4_highlights). An academy films a trial session; trialists (children invited to a
-- trial, not yet members) whose guardian (or who, as adults) recorded a video consent on the trial
-- registration get clips and video stats next to the coach's outcome. Only registrations.review
-- staff at the trial's team see them. Everyone else in the picture is blurred and gets nothing.
-- Structured rows only: NO video, frames, images, crops, face data or names in the database. The
-- raw video is a private `match_video` file slot owned by the session (purged 30 days after
-- upload); clips are private `trial_clip` file slots owned by the assessment (file id, never a URL).
-- Trialists are people's trial candidates (tcd_…), referenced by id only.
-- Tenant isolation: every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id).

CREATE TABLE video_trial_sessions (
  id               uuid PRIMARY KEY,                 -- vts_…
  tenant_id        uuid NOT NULL,
  slot_id          uuid NOT NULL,                    -- tsl_… people's trial session
  team_id          uuid NOT NULL,                    -- team_… the trial's team
  sport_key        text NOT NULL,
  starts_at        timestamptz NOT NULL,             -- the trial session's start (purge maths)
  status           text NOT NULL,                    -- awaiting_upload | analysing | review | failed
  video_state      text NOT NULL,                    -- none | stored | purged
  file_id          uuid NULL,                        -- file_… the raw video (match_video slot)
  object_key       text NULL,                        -- private object key, never a URL
  duration_s       integer NULL,
  runner           text NULL,                        -- fake (the only runner before the DPIA) | batch
  gpu_seconds      integer NOT NULL DEFAULT 0,
  credits          integer NOT NULL DEFAULT 0,
  error_code       text NULL,                        -- a stable code, never a stack or a frame
  moments          jsonb NOT NULL,                   -- [{ kind, tMs, trackId, confidence }]: no position, no person
  uploaded_at      timestamptz NULL,
  retention_until  timestamptz NULL,                 -- raw video: 30 days after upload
  created_by       uuid NOT NULL,                    -- usr_…
  created_at       timestamptz NOT NULL,
  CONSTRAINT video_trial_sessions_status_chk CHECK (status IN
    ('awaiting_upload', 'analysing', 'review', 'failed')),
  CONSTRAINT video_trial_sessions_video_chk CHECK (video_state IN ('none', 'stored', 'purged'))
);
CREATE UNIQUE INDEX video_trial_sessions_slot_uidx ON video_trial_sessions (tenant_id, slot_id);

CREATE TABLE video_trial_tracks (
  id                 uuid PRIMARY KEY,               -- vtk_…
  tenant_id          uuid NOT NULL,
  session_id         uuid NOT NULL REFERENCES video_trial_sessions (id) ON DELETE CASCADE,
  track_id           text NOT NULL,                  -- t1 …
  role               text NOT NULL,                  -- player | goalkeeper | referee
  bib_number         integer NULL,                   -- the bib / shirt number read by OCR
  number_confidence  double precision NOT NULL,
  candidate_id       uuid NULL,                      -- tcd_… the trialist staff linked (consented only)
  linked_by          uuid NULL,
  linked_at          timestamptz NULL
);
CREATE UNIQUE INDEX video_trial_tracks_uidx ON video_trial_tracks (session_id, track_id);
CREATE UNIQUE INDEX video_trial_tracks_candidate_uidx ON video_trial_tracks (session_id, candidate_id)
  WHERE candidate_id IS NOT NULL;
CREATE INDEX video_trial_tracks_candidate_idx ON video_trial_tracks (tenant_id, candidate_id);

CREATE TABLE video_trial_metrics (
  id          uuid PRIMARY KEY,                      -- vtm_…
  tenant_id   uuid NOT NULL,
  session_id  uuid NOT NULL REFERENCES video_trial_sessions (id) ON DELETE CASCADE,
  track_id    text NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  confidence  double precision NOT NULL
);
CREATE INDEX video_trial_metrics_track_idx ON video_trial_metrics (session_id, track_id);

CREATE TABLE video_trial_assessments (
  id              uuid PRIMARY KEY,                  -- vta_…
  tenant_id       uuid NOT NULL,
  session_id      uuid NOT NULL REFERENCES video_trial_sessions (id) ON DELETE CASCADE,
  candidate_id    uuid NOT NULL,                     -- tcd_… the trialist (consented)
  track_id        text NOT NULL,
  status          text NOT NULL,                     -- cutting | ready | failed
  runner          text NOT NULL,
  clip_count      integer NOT NULL DEFAULT 0,
  blurred_tracks  integer NOT NULL DEFAULT 0,        -- people blurred across the clips
  error_code      text NULL,
  purge_at        timestamptz NOT NULL,              -- when the clips and stats go (retention)
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT video_trial_assessments_status_chk CHECK (status IN ('cutting', 'ready', 'failed')),
  CONSTRAINT video_trial_assessments_counts_chk CHECK (clip_count >= 0 AND blurred_tracks >= 0)
);
CREATE UNIQUE INDEX video_trial_assessments_uidx ON video_trial_assessments (session_id, candidate_id);
CREATE INDEX video_trial_assessments_purge_idx ON video_trial_assessments (tenant_id, purge_at);

CREATE TABLE video_trial_clips (
  id                  uuid PRIMARY KEY,              -- vtc_…
  tenant_id           uuid NOT NULL,
  assessment_id       uuid NOT NULL REFERENCES video_trial_assessments (id) ON DELETE CASCADE,
  ord                 integer NOT NULL,
  kind                text NOT NULL,                 -- goal | save | shot | touch | run
  event_t_ms          integer NOT NULL,
  start_ms            integer NOT NULL,
  end_ms              integer NOT NULL,
  file_id             uuid NULL,                     -- file_… the blurred clip (trial_clip slot)
  blurred_tracks      integer NOT NULL DEFAULT 0,
  untracked_blurred   integer NOT NULL DEFAULT 0,
  whole_blurs         integer NOT NULL DEFAULT 0,
  CONSTRAINT video_trial_clips_kind_chk CHECK (kind IN ('goal', 'save', 'shot', 'touch', 'run')),
  CONSTRAINT video_trial_clips_window_chk CHECK (start_ms >= 0 AND end_ms > start_ms)
);
CREATE INDEX video_trial_clips_assessment_idx ON video_trial_clips (assessment_id, ord);

-- The academy's retention for a closed trial's clips and stats (days; default 30, 1–90).
CREATE TABLE video_trial_settings (
  tenant_id       uuid PRIMARY KEY,
  retention_days  integer NOT NULL,
  updated_by      uuid NOT NULL,
  updated_at      timestamptz NOT NULL,
  CONSTRAINT video_trial_settings_days_chk CHECK (retention_days BETWEEN 1 AND 90)
);

-- video_trial_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_trial_sessions_tenant_idx ON video_trial_sessions (tenant_id);
ALTER TABLE video_trial_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_sessions_tenant_isolation ON video_trial_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_sessions_migration_bypass ON video_trial_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_trial_tracks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_trial_tracks_tenant_idx ON video_trial_tracks (tenant_id);
ALTER TABLE video_trial_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_tracks FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_tracks_tenant_isolation ON video_trial_tracks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_tracks_migration_bypass ON video_trial_tracks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_trial_metrics: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_trial_metrics_tenant_idx ON video_trial_metrics (tenant_id);
ALTER TABLE video_trial_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_metrics_tenant_isolation ON video_trial_metrics
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_metrics_migration_bypass ON video_trial_metrics
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_trial_assessments: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_trial_assessments_tenant_idx ON video_trial_assessments (tenant_id);
ALTER TABLE video_trial_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_assessments_tenant_isolation ON video_trial_assessments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_assessments_migration_bypass ON video_trial_assessments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_trial_clips: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_trial_clips_tenant_idx ON video_trial_clips (tenant_id);
ALTER TABLE video_trial_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_clips FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_clips_tenant_isolation ON video_trial_clips
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_clips_migration_bypass ON video_trial_clips
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_trial_settings: RLS (tenantTableSql)
ALTER TABLE video_trial_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_trial_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY video_trial_settings_tenant_isolation ON video_trial_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_trial_settings_migration_bypass ON video_trial_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
