-- competition: read models (teams, athletes, squads, guardian links), competitions, entries
-- and fixtures (results as JSON; standings are computed on read).
-- Tenant isolation: RLS ENABLE + FORCE on every table, policy on app.tenant_id
-- (template: @academorix/db tenantTableSql). No global-by-design tables.

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE comp_teams (
  id          uuid PRIMARY KEY,                    -- tea_…; the same UUID as the team's scope node
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,
  scope_path  ltree NOT NULL,                      -- rewritten on scope-changed (moved)
  name        text NOT NULL,
  sport_key   text NOT NULL,
  age_group   text NOT NULL,
  level       text NOT NULL,
  season_id   text NULL,
  status      text NOT NULL,                       -- active | archived
  updated_at  timestamptz NOT NULL
);

CREATE TABLE comp_athletes (
  id            uuid PRIMARY KEY,                  -- ath_…
  tenant_id     uuid NOT NULL,
  first_name    text NOT NULL,                     -- PII (scorers, gala swimmers)
  last_name     text NOT NULL,                     -- PII
  self_user_id  uuid NULL,
  updated_at    timestamptz NOT NULL
);

CREATE TABLE comp_squads (
  enrollment_id  uuid PRIMARY KEY,                 -- enr_…
  tenant_id      uuid NOT NULL,
  athlete_id     uuid NOT NULL,
  team_id        uuid NOT NULL,
  jersey         int NULL,
  active         boolean NOT NULL,
  updated_at     timestamptz NOT NULL
);
CREATE INDEX comp_squads_team_idx ON comp_squads (team_id) WHERE active;

CREATE TABLE comp_guardians (
  user_id     uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, athlete_id)
);

CREATE TABLE competitions (
  id                   uuid PRIMARY KEY,           -- cmp_…
  tenant_id            uuid NOT NULL,
  name                 text NOT NULL,
  format               text NOT NULL,              -- league | cup | gala | tournament
  sport_key            text NOT NULL,              -- rules come from the sport registry
  season_id            text NOT NULL,
  age_group            text NOT NULL,
  organiser            text NOT NULL,
  status               text NOT NULL,              -- draft | active | completed | archived
  starts_on            text NOT NULL,
  ends_on              text NULL,
  double_round_robin   boolean NOT NULL,
  gala_events          text[] NOT NULL DEFAULT '{}',
  interval_days        int NOT NULL,               -- rounds follow every N days
  duration_min         int NOT NULL,
  venue                text NOT NULL,              -- our home venue
  created_by           uuid NOT NULL,
  updated_at           timestamptz NOT NULL
);

CREATE TABLE competition_entries (
  id              uuid PRIMARY KEY,                -- cen_…
  tenant_id       uuid NOT NULL,
  competition_id  uuid NOT NULL,
  name            text NOT NULL,
  team_id         uuid NULL,                       -- ours; null for another club
  seed            int NULL,
  group_name      text NULL
);
CREATE INDEX competition_entries_competition_idx ON competition_entries (competition_id);

CREATE TABLE fixtures (
  id                  uuid PRIMARY KEY,            -- fxt_…
  tenant_id           uuid NOT NULL,
  competition_id      uuid NOT NULL,
  round               int NOT NULL,
  round_label         text NOT NULL,
  home_entry_id       uuid NOT NULL,
  away_entry_id       uuid NULL,                   -- null: a bye, or a gala session
  team_id             uuid NULL,                   -- our team in it (schedule match event)
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL,
  venue               text NOT NULL,
  event_id            uuid NULL,                   -- scheduling's match event, once linked
  lineup_id           text NULL,                   -- Coach Studio lineup on that event
  status              text NOT NULL,               -- scheduled | completed | postponed | cancelled
  result              jsonb NULL,                  -- FixtureResult (score + decider / sets)
  scorers             jsonb NOT NULL,              -- Scorer[] (our athletes)
  swims               jsonb NOT NULL,              -- GalaSwim[] (other clubs by name only)
  pb_keys             text[] NOT NULL DEFAULT '{}',
  gala_fed            text[] NOT NULL DEFAULT '{}',
  version             int NOT NULL,                -- optimistic lock on results
  result_entered_by   uuid NULL,
  result_entered_at   timestamptz NULL
);
CREATE INDEX fixtures_competition_idx ON fixtures (competition_id, round);
CREATE INDEX fixtures_team_idx ON fixtures (team_id, starts_at);

-- comp_teams: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS comp_teams_tenant_idx ON comp_teams (tenant_id);
CREATE INDEX IF NOT EXISTS comp_teams_scope_path_gist ON comp_teams USING GIST (scope_path);
ALTER TABLE comp_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE comp_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY comp_teams_tenant_isolation ON comp_teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comp_teams_migration_bypass ON comp_teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- comp_athletes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS comp_athletes_tenant_idx ON comp_athletes (tenant_id);
ALTER TABLE comp_athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE comp_athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY comp_athletes_tenant_isolation ON comp_athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comp_athletes_migration_bypass ON comp_athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- comp_squads: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS comp_squads_tenant_idx ON comp_squads (tenant_id);
ALTER TABLE comp_squads ENABLE ROW LEVEL SECURITY;
ALTER TABLE comp_squads FORCE ROW LEVEL SECURITY;
CREATE POLICY comp_squads_tenant_isolation ON comp_squads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comp_squads_migration_bypass ON comp_squads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- comp_guardians: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS comp_guardians_tenant_idx ON comp_guardians (tenant_id);
ALTER TABLE comp_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE comp_guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY comp_guardians_tenant_isolation ON comp_guardians
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comp_guardians_migration_bypass ON comp_guardians
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- competitions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS competitions_tenant_idx ON competitions (tenant_id);
ALTER TABLE competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitions FORCE ROW LEVEL SECURITY;
CREATE POLICY competitions_tenant_isolation ON competitions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY competitions_migration_bypass ON competitions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- competition_entries: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS competition_entries_tenant_idx ON competition_entries (tenant_id);
ALTER TABLE competition_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE competition_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY competition_entries_tenant_isolation ON competition_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY competition_entries_migration_bypass ON competition_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- fixtures: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS fixtures_tenant_idx ON fixtures (tenant_id);
ALTER TABLE fixtures ENABLE ROW LEVEL SECURITY;
ALTER TABLE fixtures FORCE ROW LEVEL SECURITY;
CREATE POLICY fixtures_tenant_isolation ON fixtures
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY fixtures_migration_bypass ON fixtures
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

