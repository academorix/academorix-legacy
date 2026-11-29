-- Match Day (plan ai-full-scope §16): real-time profiles. Fed by `competition.match-events`
-- (ids + kind) while `match.realtimeProfiles` is on; recomputed from competition's log on each
-- event, so a void corrects them. Counts only: no names, notes or injuries.
-- Tenant isolation: RLS ENABLE + FORCE on every table (template: @academorix/db tenantTableSql).

CREATE TABLE athlete_match_stats (
  athlete_id   uuid NOT NULL,                  -- ath_…
  fixture_id   uuid NOT NULL,                  -- fxt_…
  tenant_id    uuid NOT NULL,
  team_id      uuid NOT NULL,
  season_key   text NOT NULL,                  -- the team's season id, or "none"
  started      boolean NOT NULL,
  minutes      int NOT NULL,
  goals        int NOT NULL,
  assists      int NOT NULL,
  clean_sheet  boolean NOT NULL,
  played_at    timestamptz NOT NULL,           -- the fixture's start
  updated_at   timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, fixture_id)
);
CREATE INDEX athlete_match_stats_fixture_idx ON athlete_match_stats (fixture_id);

CREATE TABLE athlete_season_stats (
  athlete_id    uuid NOT NULL,
  season_key    text NOT NULL,
  tenant_id     uuid NOT NULL,
  appearances   int NOT NULL,
  minutes       int NOT NULL,
  goals         int NOT NULL,
  assists       int NOT NULL,
  clean_sheets  int NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, season_key)
);

CREATE TABLE milestone_awards (
  id           uuid PRIMARY KEY,               -- mms_…
  tenant_id    uuid NOT NULL,
  athlete_id   uuid NOT NULL,
  kind         text NOT NULL,                  -- first_goal | ten_appearances | hat_trick
  fixture_id   uuid NOT NULL,
  award_id     uuid NULL,                      -- awd_… (the award with its certificate)
  celebrate    boolean NOT NULL DEFAULT true,  -- the apps show the celebration once
  created_at   timestamptz NOT NULL,
  CONSTRAINT milestone_awards_once UNIQUE (athlete_id, kind, fixture_id)
);

-- athlete_match_stats: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS athlete_match_stats_tenant_idx ON athlete_match_stats (tenant_id);
ALTER TABLE athlete_match_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_match_stats FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_match_stats_tenant_isolation ON athlete_match_stats
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_match_stats_migration_bypass ON athlete_match_stats
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- athlete_season_stats: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS athlete_season_stats_tenant_idx ON athlete_season_stats (tenant_id);
ALTER TABLE athlete_season_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_season_stats FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_season_stats_tenant_isolation ON athlete_season_stats
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_season_stats_migration_bypass ON athlete_season_stats
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- milestone_awards: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS milestone_awards_tenant_idx ON milestone_awards (tenant_id);
ALTER TABLE milestone_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE milestone_awards FORCE ROW LEVEL SECURITY;
CREATE POLICY milestone_awards_tenant_isolation ON milestone_awards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY milestone_awards_migration_bypass ON milestone_awards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
