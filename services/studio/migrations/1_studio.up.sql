-- studio: boards, drills, session plans, lineups (archived, never deleted), and the coach-safe
-- medical status read model. Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE studio_boards (
  id                    uuid PRIMARY KEY,           -- brd_…
  tenant_id             uuid NOT NULL,
  team_id               text NULL,                  -- tea_…; null = the owner's personal board
  scope_path            text NULL,                  -- the team node
  title                 text NOT NULL,
  sport_key             text NOT NULL,
  owner_user_id         uuid NOT NULL,
  content               jsonb NOT NULL,             -- BoardContent (schemaVersion 1, zod-validated)
  athlete_ids           jsonb NOT NULL,             -- athletes with a token (My role)
  shared_with_athletes  boolean NOT NULL,
  drill_id              text NULL,                  -- set when the board is a drill's diagram
  version               int NOT NULL,               -- optimistic lock
  updated_at            timestamptz NOT NULL,
  archived_at           timestamptz NULL
);
CREATE INDEX studio_boards_team_idx ON studio_boards (tenant_id, team_id);

CREATE TABLE drills (
  id              uuid PRIMARY KEY,                 -- drl_…
  tenant_id       uuid NOT NULL,
  sport_key       text NOT NULL,
  source          text NOT NULL,                    -- own | academy | template
  owner_user_id   text NULL,                        -- own drills
  board_id        text NULL,                        -- the diagram
  title           text NOT NULL,
  category        text NOT NULL,
  draft           jsonb NOT NULL,                   -- objective, duration, intensity, players, lists
  version         int NOT NULL,
  updated_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL
);

CREATE TABLE session_plans (
  id              uuid PRIMARY KEY,                 -- spl_…
  tenant_id       uuid NOT NULL,
  team_id         text NULL,
  scope_path      text NULL,
  title           text NOT NULL,
  sport_key       text NOT NULL,
  event_id        text NULL,                        -- the attached session (scheduling)
  owner_user_id   uuid NOT NULL,
  content         jsonb NOT NULL,                   -- PlanContent (objectives, blocks)
  version         int NOT NULL,
  updated_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL
);
CREATE INDEX session_plans_team_idx ON session_plans (tenant_id, team_id);

CREATE TABLE lineups (
  id                    uuid PRIMARY KEY,           -- lnp_…
  tenant_id             uuid NOT NULL,
  team_id               text NOT NULL,
  scope_path            text NOT NULL,
  title                 text NOT NULL,
  sport_key             text NOT NULL,
  event_id              text NULL,
  surface_id            text NULL,
  owner_user_id         uuid NOT NULL,
  content               jsonb NOT NULL,             -- LineupContent (slots, bench, captain, set pieces)
  athlete_ids           jsonb NOT NULL,             -- starters + bench (My role)
  shared_with_athletes  boolean NOT NULL,
  version               int NOT NULL,
  updated_at            timestamptz NOT NULL,
  archived_at           timestamptz NULL
);
CREATE INDEX lineups_team_idx ON lineups (tenant_id, team_id);

CREATE TABLE athlete_medical_status (
  athlete_id    uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  status        text NOT NULL,                      -- available | injured | cleared
  status_note   text NULL,                          -- coach-safe words, never a diagnosis (special)
  clearance     text NOT NULL,                      -- valid | expired | unknown
  updated_at    timestamptz NOT NULL
);

-- studio_boards: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS studio_boards_tenant_idx ON studio_boards (tenant_id);
ALTER TABLE studio_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_boards FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_boards_tenant_isolation ON studio_boards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY studio_boards_migration_bypass ON studio_boards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- drills: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS drills_tenant_idx ON drills (tenant_id);
ALTER TABLE drills ENABLE ROW LEVEL SECURITY;
ALTER TABLE drills FORCE ROW LEVEL SECURITY;
CREATE POLICY drills_tenant_isolation ON drills
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY drills_migration_bypass ON drills
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- session_plans: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS session_plans_tenant_idx ON session_plans (tenant_id);
ALTER TABLE session_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY session_plans_tenant_isolation ON session_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_plans_migration_bypass ON session_plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- lineups: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS lineups_tenant_idx ON lineups (tenant_id);
ALTER TABLE lineups ENABLE ROW LEVEL SECURITY;
ALTER TABLE lineups FORCE ROW LEVEL SECURITY;
CREATE POLICY lineups_tenant_isolation ON lineups
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY lineups_migration_bypass ON lineups
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- athlete_medical_status: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS athlete_medical_status_tenant_idx ON athlete_medical_status (tenant_id);
ALTER TABLE athlete_medical_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_medical_status FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_medical_status_tenant_isolation ON athlete_medical_status
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_medical_status_migration_bypass ON athlete_medical_status
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

