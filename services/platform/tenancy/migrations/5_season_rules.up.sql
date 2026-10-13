-- Season rules: the registration windows and age rules a season carries (console M3).
--
--   structure_registration_windows  a period in which registrations are accepted (name, opens /
--                                   closes, optional capacity, scope: season | programme | team).
--                                   `registered` is the count taken so far (kept at 0 until the
--                                   enrollment flow writes it).
--   structure_age_rules             age eligibility for one age group in a season (one rule per
--                                   age group per season).
-- Public business data only (no personal data). RLS ENABLE + FORCE, tenant policy + the
-- migration bypass clause, like every tenant-owned table here.

CREATE TABLE structure_registration_windows (
  tenant_id  uuid NOT NULL,
  window_id  uuid NOT NULL,                      -- public id win_…
  season_id  uuid NOT NULL,                      -- sea_… (structure_seasons.season_id)
  name       text NOT NULL,
  opens_at   timestamptz NOT NULL,
  closes_at  timestamptz NOT NULL,
  capacity   integer,                            -- null = uncapped
  registered integer NOT NULL DEFAULT 0,
  scope      jsonb NOT NULL,                     -- { kind: season } | { kind: programme, sportKey } | { kind: team, teamId }
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, window_id)
);
CREATE INDEX structure_registration_windows_season ON structure_registration_windows (tenant_id, season_id);

CREATE TABLE structure_age_rules (
  tenant_id  uuid NOT NULL,
  rule_id    uuid NOT NULL,                      -- public id agr_…
  season_id  uuid NOT NULL,
  age_group  text NOT NULL,                      -- "U10"
  cutoff     date NOT NULL,
  min_age    integer,
  max_age    integer NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, rule_id)
);
CREATE UNIQUE INDEX structure_age_rules_group ON structure_age_rules (tenant_id, season_id, lower(age_group));

ALTER TABLE structure_registration_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_registration_windows FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_registration_windows_tenant_isolation ON structure_registration_windows
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_registration_windows_migration_bypass ON structure_registration_windows
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE structure_age_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_age_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_age_rules_tenant_isolation ON structure_age_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_age_rules_migration_bypass ON structure_age_rules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
