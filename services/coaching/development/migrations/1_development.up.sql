-- development: read models (teams, athletes, enrollments, guardian links, attendance marks,
-- academy name), the player card (current values + append-only assessments), the card
-- suggestion queue, performance tests, pathways, scouting (restricted) and awards.
-- Tenant isolation: RLS ENABLE + FORCE on every table, policy on app.tenant_id
-- (template: @academorix/db tenantTableSql). No global-by-design tables.

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE dev_teams (
  id                uuid PRIMARY KEY,              -- tea_…; the same UUID as the team's scope node
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,
  scope_path        ltree NOT NULL,                -- rewritten on scope-changed (moved)
  name              text NOT NULL,
  sport_key         text NOT NULL,
  age_group         text NOT NULL,                 -- "U10": picks the test battery
  level             text NOT NULL,                 -- grassroots | development | elite …
  season_id         text NULL,
  season_name       text NULL,
  season_starts_on  text NULL,                     -- orders card history
  status            text NOT NULL,                 -- active | archived
  updated_at        timestamptz NOT NULL
);

CREATE TABLE dev_athletes (
  id              uuid PRIMARY KEY,                -- ath_…
  tenant_id       uuid NOT NULL,
  first_name      text NOT NULL,                   -- PII
  last_name       text NOT NULL,                   -- PII
  date_of_birth   text NOT NULL,                   -- PII; age for norms, the minors share rule
  gender          text NULL,                       -- male | female; norms (null = no percentile)
  photo_consent   boolean NOT NULL,                -- guardian's effective photo consent
  self_user_id    uuid NULL,                       -- the athlete's own login (self)
  status          text NOT NULL,                   -- active | archived
  updated_at      timestamptz NOT NULL
);

CREATE TABLE dev_enrollments (
  id           uuid PRIMARY KEY,                   -- enr_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,                      -- the team node
  scope_path   ltree NOT NULL,
  athlete_id   uuid NOT NULL,
  team_id      uuid NOT NULL,
  sport_key    text NOT NULL,
  season_id    text NULL,
  started_on   text NOT NULL,
  ended_on     text NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX dev_enrollments_athlete_idx ON dev_enrollments (athlete_id);
CREATE INDEX dev_enrollments_team_idx ON dev_enrollments (team_id) WHERE ended_on IS NULL;

CREATE TABLE dev_guardians (
  user_id     uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, athlete_id)
);

CREATE TABLE dev_attendance_marks (
  event_id    uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  attended    boolean NOT NULL,                    -- present / late (absent = false)
  at          timestamptz NOT NULL,                -- when the register was submitted
  PRIMARY KEY (event_id, athlete_id)
);
CREATE INDEX dev_attendance_marks_athlete_idx ON dev_attendance_marks (athlete_id, at);

CREATE TABLE dev_tenant (
  tenant_id     uuid PRIMARY KEY,
  academy_name  text NOT NULL,                     -- printed on certificates
  updated_at    timestamptz NOT NULL
);

CREATE TABLE cards (
  enrollment_id          uuid PRIMARY KEY,         -- enr_…: a card per placement
  tenant_id              uuid NOT NULL,
  athlete_id             uuid NOT NULL,
  team_id                uuid NOT NULL,
  sport_key              text NOT NULL,
  season_id              text NULL,
  card_values            jsonb NOT NULL,           -- AttributeValues (the current card)
  attribute_set_version  int NOT NULL,
  version                int NOT NULL,             -- optimistic lock on assessments
  updated_at             timestamptz NOT NULL
);
CREATE INDEX cards_athlete_idx ON cards (athlete_id);

CREATE TABLE assessments (
  id                uuid PRIMARY KEY,              -- asm_…; append-only history
  tenant_id         uuid NOT NULL,
  enrollment_id     uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  team_id           uuid NOT NULL,
  sport_key         text NOT NULL,
  season_id         text NULL,
  season_name       text NULL,
  season_starts_on  text NULL,
  card_values       jsonb NOT NULL,                -- the full card after this assessment
  changed           text[] NOT NULL DEFAULT '{}',  -- attribute keys this assessment moved
  note              text NULL,                     -- coach's note (staff-only)
  assessed_by       uuid NOT NULL,
  assessed_by_name  text NOT NULL,
  assessed_at       timestamptz NOT NULL
);
CREATE INDEX assessments_athlete_idx ON assessments (athlete_id, assessed_at);

CREATE TABLE card_suggestions (
  id                uuid PRIMARY KEY,              -- sug_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  enrollment_id     uuid NOT NULL,
  team_id           uuid NOT NULL,
  source            text NOT NULL,                 -- test | gala | wearable
  test_key          text NULL,
  value             double precision NULL,         -- the measured value (PB time / sprint)
  attribute         text NOT NULL,
  from_value        double precision NULL,
  to_value          double precision NOT NULL,
  basis             text NOT NULL,                 -- plain words ("New PB 3.41 s (was 3.55 s)")
  status            text NOT NULL,                 -- pending | approved | rejected
  created_at        timestamptz NOT NULL,
  decided_by        uuid NULL,
  decided_by_name   text NULL,
  decided_at        timestamptz NULL,
  note              text NULL,
  applied_at        timestamptz NULL               -- the assessment that saved it
);
CREATE INDEX card_suggestions_enrollment_idx ON card_suggestions (enrollment_id, status);

CREATE TABLE test_sessions (
  id                uuid PRIMARY KEY,              -- tss_…
  tenant_id         uuid NOT NULL,
  team_id           uuid NOT NULL,
  title             text NOT NULL,
  tested_on         text NOT NULL,
  test_keys         text[] NOT NULL DEFAULT '{}',
  source            text NOT NULL,                 -- test | gala
  recorded_by       uuid NOT NULL,
  recorded_by_name  text NOT NULL,
  created_at        timestamptz NOT NULL
);
CREATE INDEX test_sessions_team_idx ON test_sessions (team_id, tested_on);

CREATE TABLE test_results (
  id           uuid PRIMARY KEY,                   -- tsr_…
  tenant_id    uuid NOT NULL,
  session_id   uuid NOT NULL,
  athlete_id   uuid NOT NULL,
  test_key     text NOT NULL,
  value        double precision NOT NULL,          -- in the test's unit, rounded to its precision
  recorded_at  timestamptz NOT NULL,
  pb           boolean NOT NULL,
  baseline     boolean NOT NULL,                   -- first result for this test
  improvement  double precision NULL
);
CREATE INDEX test_results_athlete_idx ON test_results (athlete_id, test_key, recorded_at);
CREATE INDEX test_results_session_idx ON test_results (session_id);

CREATE TABLE pathways (
  id          uuid PRIMARY KEY,                    -- pwy_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  sport_key   text NOT NULL,
  stages      jsonb NOT NULL,                      -- PathwayStage[] (teams + criteria)
  updated_at  timestamptz NOT NULL
);

CREATE TABLE pathway_recommendations (
  pathway_id      uuid NOT NULL,
  athlete_id      uuid NOT NULL,
  tenant_id       uuid NOT NULL,
  recommended_by  uuid NOT NULL,
  at              timestamptz NOT NULL,
  PRIMARY KEY (pathway_id, athlete_id)
);

CREATE TABLE promotions (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL,
  pathway_id       uuid NOT NULL,
  athlete_id       uuid NOT NULL,
  enrollment_id    uuid NOT NULL,                  -- the placement being moved
  to_team_id       uuid NOT NULL,
  transfer_id      text NOT NULL,                  -- trf_… in people
  override_reason  text NULL,
  created_by       uuid NOT NULL,
  created_at       timestamptz NOT NULL
);
CREATE INDEX promotions_athlete_idx ON promotions (athlete_id);

CREATE TABLE prospects (
  id             uuid PRIMARY KEY,                 -- psp_…
  tenant_id      uuid NOT NULL,
  first_name     text NOT NULL,                    -- PII (restricted: scouting)
  last_name      text NOT NULL,                    -- PII
  birth_year     int NULL,                         -- year only, never a full date of birth
  sport_key      text NOT NULL,
  current_club   text NULL,
  position       text NULL,
  contact_name   text NULL,                        -- PII: parent / guardian
  contact_email  text NULL,                        -- PII
  created_at     timestamptz NOT NULL,
  created_by     uuid NOT NULL,
  invited_at     timestamptz NULL,
  trial_on       text NULL,
  lead_id        text NULL                         -- led_… in people's CRM
);

CREATE TABLE scouting_notes (
  id              uuid PRIMARY KEY,                -- sct_…
  tenant_id       uuid NOT NULL,
  subject_kind    text NOT NULL,                   -- athlete | prospect
  subject_id      text NOT NULL,                   -- ath_… / psp_…
  author_user_id  uuid NOT NULL,
  author_name     text NOT NULL,
  visibility      text NOT NULL,                   -- private | coaches | panel
  rating          int NOT NULL,                    -- 1–5 potential
  tags            text[] NOT NULL DEFAULT '{}',
  body            text NOT NULL,                   -- restricted: never audited, never to families
  context         text NULL,
  created_at      timestamptz NOT NULL
);
CREATE INDEX scouting_notes_subject_idx ON scouting_notes (subject_kind, subject_id);

CREATE TABLE watch_lists (
  id              uuid PRIMARY KEY,                -- wtl_…
  tenant_id       uuid NOT NULL,
  name            text NOT NULL,
  sport_key       text NULL,
  owner_user_id   uuid NOT NULL,
  owner_name      text NOT NULL,
  visibility      text NOT NULL,                   -- private | coaches
  entries         jsonb NOT NULL,                  -- { subject, addedBy, addedByName, addedAt, note }[]
  updated_at      timestamptz NOT NULL
);

CREATE TABLE award_templates (
  id                uuid PRIMARY KEY,              -- awt_…
  tenant_id         uuid NOT NULL,
  kind              text NOT NULL,
  name              text NOT NULL,
  description       text NOT NULL,
  sport_key         text NULL,
  levels            text[] NOT NULL DEFAULT '{}',
  once_per_period   boolean NOT NULL,
  certificate       jsonb NOT NULL,                -- { title, body, accent }
  active            boolean NOT NULL,
  updated_at        timestamptz NOT NULL
);

CREATE TABLE awards (
  id               uuid PRIMARY KEY,               -- awd_…
  tenant_id        uuid NOT NULL,
  template_id      uuid NOT NULL,
  athlete_id       uuid NOT NULL,
  team_id          uuid NULL,
  level            text NULL,
  period           text NULL,
  reason           text NULL,
  issued_at        timestamptz NOT NULL,
  issued_by        uuid NOT NULL,
  issued_by_name   text NOT NULL,
  revoked_at       timestamptz NULL,
  revoked_reason   text NULL
);
CREATE INDEX awards_athlete_idx ON awards (athlete_id);

-- dev_teams: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_teams_tenant_idx ON dev_teams (tenant_id);
CREATE INDEX IF NOT EXISTS dev_teams_scope_path_gist ON dev_teams USING GIST (scope_path);
ALTER TABLE dev_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_teams_tenant_isolation ON dev_teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_teams_migration_bypass ON dev_teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_athletes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_athletes_tenant_idx ON dev_athletes (tenant_id);
ALTER TABLE dev_athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_athletes_tenant_isolation ON dev_athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_athletes_migration_bypass ON dev_athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_enrollments: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_enrollments_tenant_idx ON dev_enrollments (tenant_id);
CREATE INDEX IF NOT EXISTS dev_enrollments_scope_path_gist ON dev_enrollments USING GIST (scope_path);
ALTER TABLE dev_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_enrollments_tenant_isolation ON dev_enrollments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_enrollments_migration_bypass ON dev_enrollments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_guardians: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_guardians_tenant_idx ON dev_guardians (tenant_id);
ALTER TABLE dev_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_guardians_tenant_isolation ON dev_guardians
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_guardians_migration_bypass ON dev_guardians
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_attendance_marks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_attendance_marks_tenant_idx ON dev_attendance_marks (tenant_id);
ALTER TABLE dev_attendance_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_attendance_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_attendance_marks_tenant_isolation ON dev_attendance_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_attendance_marks_migration_bypass ON dev_attendance_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_tenant: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_tenant_tenant_idx ON dev_tenant (tenant_id);
ALTER TABLE dev_tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_tenant_tenant_isolation ON dev_tenant
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_tenant_migration_bypass ON dev_tenant
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- cards: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS cards_tenant_idx ON cards (tenant_id);
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards FORCE ROW LEVEL SECURITY;
CREATE POLICY cards_tenant_isolation ON cards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY cards_migration_bypass ON cards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- assessments: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assessments_tenant_idx ON assessments (tenant_id);
ALTER TABLE assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY assessments_tenant_isolation ON assessments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assessments_migration_bypass ON assessments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- card_suggestions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS card_suggestions_tenant_idx ON card_suggestions (tenant_id);
ALTER TABLE card_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_suggestions FORCE ROW LEVEL SECURITY;
CREATE POLICY card_suggestions_tenant_isolation ON card_suggestions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY card_suggestions_migration_bypass ON card_suggestions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- test_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS test_sessions_tenant_idx ON test_sessions (tenant_id);
ALTER TABLE test_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY test_sessions_tenant_isolation ON test_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY test_sessions_migration_bypass ON test_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- test_results: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS test_results_tenant_idx ON test_results (tenant_id);
ALTER TABLE test_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_results FORCE ROW LEVEL SECURITY;
CREATE POLICY test_results_tenant_isolation ON test_results
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY test_results_migration_bypass ON test_results
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- pathways: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS pathways_tenant_idx ON pathways (tenant_id);
ALTER TABLE pathways ENABLE ROW LEVEL SECURITY;
ALTER TABLE pathways FORCE ROW LEVEL SECURITY;
CREATE POLICY pathways_tenant_isolation ON pathways
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pathways_migration_bypass ON pathways
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- pathway_recommendations: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS pathway_recommendations_tenant_idx ON pathway_recommendations (tenant_id);
ALTER TABLE pathway_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE pathway_recommendations FORCE ROW LEVEL SECURITY;
CREATE POLICY pathway_recommendations_tenant_isolation ON pathway_recommendations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pathway_recommendations_migration_bypass ON pathway_recommendations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- promotions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS promotions_tenant_idx ON promotions (tenant_id);
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotions FORCE ROW LEVEL SECURITY;
CREATE POLICY promotions_tenant_isolation ON promotions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY promotions_migration_bypass ON promotions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- prospects: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS prospects_tenant_idx ON prospects (tenant_id);
ALTER TABLE prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospects FORCE ROW LEVEL SECURITY;
CREATE POLICY prospects_tenant_isolation ON prospects
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY prospects_migration_bypass ON prospects
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- scouting_notes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS scouting_notes_tenant_idx ON scouting_notes (tenant_id);
ALTER TABLE scouting_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE scouting_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY scouting_notes_tenant_isolation ON scouting_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scouting_notes_migration_bypass ON scouting_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- watch_lists: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS watch_lists_tenant_idx ON watch_lists (tenant_id);
ALTER TABLE watch_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE watch_lists FORCE ROW LEVEL SECURITY;
CREATE POLICY watch_lists_tenant_isolation ON watch_lists
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY watch_lists_migration_bypass ON watch_lists
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- award_templates: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS award_templates_tenant_idx ON award_templates (tenant_id);
ALTER TABLE award_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE award_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY award_templates_tenant_isolation ON award_templates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY award_templates_migration_bypass ON award_templates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- awards: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS awards_tenant_idx ON awards (tenant_id);
ALTER TABLE awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE awards FORCE ROW LEVEL SECURITY;
CREATE POLICY awards_tenant_isolation ON awards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY awards_migration_bypass ON awards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

