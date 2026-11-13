-- Skills challenges counted from a phone video (AI scope wave 2; flag video.skillsChallenges).
-- A coach sets a challenge for a team (a catalogue kind: keep-ups, wall passes in 30 s, cone
-- dribble, bounces in 30 s); a guardian or an adult athlete records a clip of up to 60 s; the
-- worker counts or times it from body keypoints and the ball; the result counts on progress and
-- the team leaderboard. Numbers only: NO frames, keypoints, images, face data or video here — the
-- clip is a private `skill_clip` file slot in services/platform/files, referenced by file id and
-- object key (never a URL), and purged after scoring (skill_attempts.retention_until, the
-- academy's setting, 30 days at most). Results are kept.
-- Numbered from 30 (wave 2 lane rule): a later merge may renumber it.
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql).

CREATE TABLE skill_challenges (
  id          uuid PRIMARY KEY,                       -- skc_…
  tenant_id   uuid NOT NULL,
  team_id     uuid NOT NULL,                          -- tea_…
  sport_key   text NOT NULL,                          -- the team's sport (the catalogue comes from it)
  kind        text NOT NULL,                          -- a SKILL_CHALLENGE_KINDS key
  note        text NULL,                              -- the coach's short instruction (≤ 200 chars)
  status      text NOT NULL,                          -- open | closed
  closes_at   timestamptz NULL,                       -- attempts accepted until then (null = until closed)
  created_by  uuid NOT NULL,                          -- usr_… the coach
  created_at  timestamptz NOT NULL,
  closed_at   timestamptz NULL,
  CONSTRAINT skill_challenges_kind_chk
    CHECK (kind IN ('keepups', 'wall_passes_30s', 'cone_dribble', 'bounces_30s')),
  CONSTRAINT skill_challenges_status_chk CHECK (status IN ('open', 'closed'))
);
CREATE INDEX skill_challenges_team_idx ON skill_challenges (tenant_id, team_id, created_at);

CREATE TABLE skill_attempts (
  id               uuid PRIMARY KEY,                  -- ska_…
  tenant_id        uuid NOT NULL,
  challenge_id     uuid NOT NULL REFERENCES skill_challenges (id) ON DELETE CASCADE,
  athlete_id       uuid NOT NULL,                     -- ath_… only a video-analysis-consented athlete
  recorded_by      uuid NOT NULL,                     -- usr_… the guardian or the adult athlete
  status           text NOT NULL,                     -- awaiting_upload | processing | scored | needs_review | rejected | failed
  clip_state       text NOT NULL,                     -- none | stored | purged
  file_id          uuid NULL,                         -- file_… the private skill_clip slot
  object_key       text NULL,                         -- its object key (never a URL); NULL once purged
  runner           text NULL,                         -- fake (the only runner before the video DPIA) | batch
  value            double precision NULL,             -- the count or the time in seconds
  confidence       double precision NULL,
  flags            text[] NOT NULL DEFAULT '{}',      -- SKILL_RESULT_FLAGS: why the result is uncertain
  events           integer NOT NULL DEFAULT 0,        -- how many moments the worker counted
  duration_s       double precision NULL,
  gpu_seconds      integer NOT NULL DEFAULT 0,
  credits          integer NOT NULL DEFAULT 0,        -- AI credits metered (ai.meterExternal)
  error_code       text NULL,                         -- a stable code, never a stack or a frame
  created_at       timestamptz NOT NULL,
  uploaded_at      timestamptz NULL,
  scored_at        timestamptz NULL,
  reviewed_by      uuid NULL,                         -- usr_… the coach who accepted or rejected it
  reviewed_at      timestamptz NULL,
  retention_until  timestamptz NULL,                  -- raw clip purge date (scored_at + the academy's days)
  CONSTRAINT skill_attempts_status_chk CHECK (status IN
    ('awaiting_upload', 'processing', 'scored', 'needs_review', 'rejected', 'failed')),
  CONSTRAINT skill_attempts_clip_state_chk CHECK (clip_state IN ('none', 'stored', 'purged')),
  CONSTRAINT skill_attempts_counts_chk
    CHECK (events >= 0 AND gpu_seconds >= 0 AND credits >= 0)
);
CREATE INDEX skill_attempts_challenge_idx ON skill_attempts (challenge_id, status);
CREATE INDEX skill_attempts_athlete_idx ON skill_attempts (tenant_id, athlete_id);
CREATE INDEX skill_attempts_retention_idx ON skill_attempts (retention_until)
  WHERE clip_state = 'stored';

-- skill_challenges: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS skill_challenges_tenant_idx ON skill_challenges (tenant_id);
ALTER TABLE skill_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE skill_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY skill_challenges_tenant_isolation ON skill_challenges
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY skill_challenges_migration_bypass ON skill_challenges
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- skill_attempts: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS skill_attempts_tenant_idx ON skill_attempts (tenant_id);
ALTER TABLE skill_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE skill_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY skill_attempts_tenant_isolation ON skill_attempts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY skill_attempts_migration_bypass ON skill_attempts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
