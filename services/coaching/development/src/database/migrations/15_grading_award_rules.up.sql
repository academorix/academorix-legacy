-- development: gradings and automatic award grants (row 2.34).
--
-- A grading session tests a team's students for their next grade; a pass writes the card
-- through the assessment writer and issues the grading certificate (an award). Award templates
-- gain an automatic rule (attendance streak, goal achieved, grade passed); an automatic grant
-- carries the trigger's own key, unique per template and athlete, so a redelivered event grants
-- nothing twice.

ALTER TABLE award_templates
  ADD COLUMN auto_rule jsonb NULL;                 -- { trigger, sessions? , grade? } | null

ALTER TABLE awards
  ADD COLUMN auto_key text NULL;                   -- streak:<event> | goal:<goal> | grading:<candidate>
-- An automatic grant (an attendance streak) has no person issuing it: issued_by_name says
-- "Automatic" and issued_by stays null.
ALTER TABLE awards
  ALTER COLUMN issued_by DROP NOT NULL;
CREATE UNIQUE INDEX awards_auto_once_idx
  ON awards (tenant_id, template_id, athlete_id, auto_key)
  WHERE auto_key IS NOT NULL;

CREATE TABLE grading_sessions (
  id               uuid PRIMARY KEY,               -- gds_…
  tenant_id        uuid NOT NULL,
  team_id          uuid NOT NULL,
  sport_key        text NOT NULL,
  title            text NOT NULL,
  held_on          text NOT NULL,                  -- YYYY-MM-DD
  examiner_name    text NOT NULL,
  status           text NOT NULL,                  -- planned | completed | cancelled
  created_by       uuid NOT NULL,                  -- usr_…
  created_by_name  text NOT NULL,
  created_at       timestamptz NOT NULL,
  completed_at     timestamptz NULL,
  version          int NOT NULL
);
CREATE INDEX grading_sessions_team_idx ON grading_sessions (team_id, held_on DESC);

CREATE TABLE grading_candidates (
  id               uuid PRIMARY KEY,               -- gdc_…
  tenant_id        uuid NOT NULL,
  session_id       uuid NOT NULL,
  enrollment_id    uuid NOT NULL,
  athlete_id       uuid NOT NULL,
  team_id          uuid NOT NULL,
  from_grade       text NOT NULL,
  from_stripes     int NOT NULL,
  outcome          text NOT NULL,                  -- pending | passed | failed | absent
  to_grade         text NULL,
  note             text NULL,
  assessment_id    uuid NULL,                      -- asm_… the card write of a pass
  award_id         uuid NULL,                      -- awd_… the grading certificate
  decided_by       uuid NULL,
  decided_by_name  text NULL,
  decided_at       timestamptz NULL
);
CREATE UNIQUE INDEX grading_candidates_once_idx ON grading_candidates (session_id, enrollment_id);
CREATE INDEX grading_candidates_athlete_idx ON grading_candidates (athlete_id);

-- grading_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS grading_sessions_tenant_idx ON grading_sessions (tenant_id);
ALTER TABLE grading_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY grading_sessions_tenant_isolation ON grading_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY grading_sessions_migration_bypass ON grading_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- grading_candidates: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS grading_candidates_tenant_idx ON grading_candidates (tenant_id);
ALTER TABLE grading_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_candidates FORCE ROW LEVEL SECURITY;
CREATE POLICY grading_candidates_tenant_isolation ON grading_candidates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY grading_candidates_migration_bypass ON grading_candidates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
