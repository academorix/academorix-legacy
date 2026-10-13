-- development: athlete goals (skill / performance / commitment / milestone), their check-ins
-- and guardians' cheers, the academy's development settings (the active-goal limit) and the
-- read-model columns goals need (team coaches for proposal notifications, the season end for
-- the default due date).
-- Tenant isolation: RLS ENABLE + FORCE on every tenant table, policy on app.tenant_id
-- (template: @academorix/db tenantTableSql). `known_tenants` is global by design (ids only):
-- the daily goals job iterates it.

ALTER TABLE dev_teams ADD COLUMN coach_user_ids text[] NOT NULL DEFAULT '{}';  -- usr_…; goal-proposed → coaches
ALTER TABLE dev_teams ADD COLUMN season_ends_on text NULL;                    -- default goal due date

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE dev_settings (
  tenant_id               uuid PRIMARY KEY,
  goal_limit              integer NOT NULL,              -- active goals per athlete (1–10)
  hide_numbers_under_age  integer NULL,                   -- card setting mirrored for goals' junior privacy
  updated_at              timestamptz NOT NULL
);

CREATE TABLE goals (
  id              uuid PRIMARY KEY,               -- gol_…
  tenant_id       uuid NOT NULL,
  athlete_id      uuid NOT NULL,
  team_id         uuid NULL,
  sport_key       text NOT NULL,
  type            text NOT NULL,                  -- skill | performance | commitment | milestone
  title           text NOT NULL,
  description     text NULL,
  status          text NOT NULL,                  -- proposed | active | achieved | missed | dropped | declined
  source          text NOT NULL,                  -- coach | athlete | guardian | suggested
  target          jsonb NOT NULL,                 -- GoalTarget (flat)
  created_by      uuid NOT NULL,
  created_by_name text NOT NULL,
  role            text NOT NULL,                  -- coach | athlete | guardian
  approved_by     uuid NULL,
  approved_by_name text NULL,
  started_on      text NOT NULL,                  -- the window start (approval / creation)
  due_date        text NOT NULL,
  created_at      timestamptz NOT NULL,
  achieved_at     timestamptz NULL,
  reason          text NULL,                      -- decline / drop reason
  milestone_done  boolean NOT NULL,
  due_soon_sent   boolean NOT NULL,               -- goal-due-soon published once
  timeline        jsonb NOT NULL,                -- [{ at, kind, by, byName, note }]
  updated_at      timestamptz NOT NULL
);
CREATE INDEX goals_athlete_idx ON goals (athlete_id);
CREATE INDEX goals_status_due_idx ON goals (status, due_date);

CREATE TABLE goal_check_ins (
  id            uuid PRIMARY KEY,                 -- gck_…
  tenant_id     uuid NOT NULL,
  goal_id       uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  date          text NOT NULL,
  value         double precision NULL,
  note          text NULL,
  by_user_id    uuid NOT NULL,
  by_name       text NOT NULL,
  by_role       text NOT NULL,                    -- athlete | coach
  created_at    timestamptz NOT NULL
);
CREATE INDEX goal_check_ins_goal_idx ON goal_check_ins (goal_id);

CREATE TABLE goal_cheers (
  id            uuid PRIMARY KEY,                 -- gch_…
  tenant_id     uuid NOT NULL,
  goal_id       uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  message       text NOT NULL,                    -- ≤ 140 chars, guardians only
  by_user_id    uuid NOT NULL,
  by_name       text NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE INDEX goal_cheers_goal_idx ON goal_cheers (goal_id);

-- goals: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS goals_tenant_idx ON goals (tenant_id);
ALTER TABLE goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE goals FORCE ROW LEVEL SECURITY;
CREATE POLICY goals_tenant_isolation ON goals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY goals_migration_bypass ON goals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- goal_check_ins: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS goal_check_ins_tenant_idx ON goal_check_ins (tenant_id);
ALTER TABLE goal_check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE goal_check_ins FORCE ROW LEVEL SECURITY;
CREATE POLICY goal_check_ins_tenant_isolation ON goal_check_ins
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY goal_check_ins_migration_bypass ON goal_check_ins
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- goal_cheers: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS goal_cheers_tenant_idx ON goal_cheers (tenant_id);
ALTER TABLE goal_cheers ENABLE ROW LEVEL SECURITY;
ALTER TABLE goal_cheers FORCE ROW LEVEL SECURITY;
CREATE POLICY goal_cheers_tenant_isolation ON goal_cheers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY goal_cheers_migration_bypass ON goal_cheers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- dev_settings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS dev_settings_tenant_idx ON dev_settings (tenant_id);
ALTER TABLE dev_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY dev_settings_tenant_isolation ON dev_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dev_settings_migration_bypass ON dev_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

