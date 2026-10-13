-- Structure (agent-wiring, 2026-09-29): a team IS a `team` scope node; tenancy keeps its
-- profile (sport, age group, level, capacity, season, age rule, registration window, plan,
-- coaches), the seasons and the staff directory, and publishes team- / season- / age-rule- /
-- window- / staff-changed snapshots. Profiles are jsonb snapshots (the event payload is the
-- same shape), with a revision per row so out-of-order redelivery is ignorable downstream.

CREATE TABLE structure_seasons (
  tenant_id  uuid NOT NULL,
  season_id  uuid NOT NULL,                      -- public id sea_…
  profile    jsonb NOT NULL,                     -- SeasonRefV1
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, season_id)
);

CREATE TABLE structure_teams (
  tenant_id  uuid NOT NULL,
  team_id    uuid NOT NULL,                      -- = the team's scope node id
  input      jsonb NOT NULL,                     -- what was saved (coach refs by staff id, season id)
  revision   integer NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, team_id)
);

CREATE TABLE structure_staff (
  tenant_id  uuid NOT NULL,
  staff_id   uuid NOT NULL,                      -- public id stf_…
  profile    jsonb NOT NULL,                     -- PII: name, work e-mail
  revision   integer NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, staff_id)
);

ALTER TABLE structure_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_seasons FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_seasons_tenant_isolation ON structure_seasons
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE structure_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_teams_tenant_isolation ON structure_teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE structure_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_staff FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_staff_tenant_isolation ON structure_staff
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_seasons_migration_bypass ON structure_seasons
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY structure_teams_migration_bypass ON structure_teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY structure_staff_migration_bypass ON structure_staff
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Settings pages (`<scopeId|tenant>:<page>`) as merged key/value documents (Settings screens).
CREATE TABLE scope_settings (
  tenant_id  uuid NOT NULL,
  key        text NOT NULL,                      -- "<scopeId|tenant>:<page>"
  values     jsonb NOT NULL,                     -- string | number | boolean | string[] | null per key
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
ALTER TABLE scope_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE scope_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_settings_tenant_isolation ON scope_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scope_settings_migration_bypass ON scope_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
