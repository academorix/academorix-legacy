-- studio: the season plan and board version history (ACA-1463, Coach Studio canvas rows 5 and 32-34).
--
-- studio_season_plans: one row per team per season — named phases over runs of Monday-first weeks
-- and a theme and a note per week (SeasonPlanContent in @academorix/domain). Sessions and matches
-- stay Schedule's; session plans stay `session_plans`. The season's dates are kept beside the plan
-- so "start from last season" can line the weeks up again. No personal data: phase names, themes
-- and notes are the coach's training words; `updated_by` is the last editor's user id.
--
-- studio_board_versions: the version history — the board as each save, live-board projection or
-- restore left it (a live board's edits by one coach fold into one row per 10 minutes; the newest
-- 200 rows per board are kept). Same audience as the board; a restore is a new save, nothing is
-- lost. `saved_by_name` is the editor's display name then (as drills.updated_by_name).
--
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql). An existing board's history
-- starts at its next save, which also keeps the version before it (by its owner, no name).

CREATE TABLE studio_season_plans (
  id           uuid PRIMARY KEY,                  -- snp_…
  tenant_id    uuid NOT NULL,
  team_id      text NOT NULL,                     -- tea_…
  scope_path   text NOT NULL,                     -- the team node's path (grants are checked on it)
  season_key   text NOT NULL,                     -- Schedule's season id, or dates:<startsOn>
  season_name  text NOT NULL,
  starts_on    text NOT NULL,                     -- YYYY-MM-DD
  ends_on      text NOT NULL,                     -- YYYY-MM-DD
  content      jsonb NOT NULL,                    -- SeasonPlanContent (phases, weeks)
  version      int NOT NULL,
  updated_by   uuid NOT NULL,                     -- usr_…
  updated_at   timestamptz NOT NULL
);
CREATE UNIQUE INDEX studio_season_plans_team_season_idx
  ON studio_season_plans (tenant_id, team_id, season_key);

-- studio_season_plans: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS studio_season_plans_tenant_idx ON studio_season_plans (tenant_id);
ALTER TABLE studio_season_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_season_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_season_plans_tenant_isolation ON studio_season_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY studio_season_plans_migration_bypass ON studio_season_plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE studio_board_versions (
  id             uuid PRIMARY KEY,                -- bvn_…
  tenant_id      uuid NOT NULL,
  board_id       uuid NOT NULL,                   -- brd_…
  version        int NOT NULL,                    -- the board's version this content was
  title          text NOT NULL,
  content        jsonb NOT NULL,                  -- BoardContent as it was
  source         text NOT NULL,                   -- save | live | restore (how it was made)
  saved_by       uuid NOT NULL,                   -- usr_… who saved this version
  saved_by_name  text NOT NULL,
  saved_at       timestamptz NOT NULL             -- when this version was saved
);
CREATE UNIQUE INDEX studio_board_versions_board_version_idx
  ON studio_board_versions (tenant_id, board_id, version);

-- studio_board_versions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS studio_board_versions_tenant_idx ON studio_board_versions (tenant_id);
ALTER TABLE studio_board_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_board_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_board_versions_tenant_isolation ON studio_board_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY studio_board_versions_migration_bypass ON studio_board_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

