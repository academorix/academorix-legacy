-- Fixtures and results on the academy website (decision 06-E, canvas EditorResults "On the team's
-- page"): each team's two website switches. "Show this team's results on the website" (on unless
-- a member turned it off) and "Hide scores on the website" (off unless turned on; teams under 9
-- never show a score whatever this says: the API decides from the team's age group). No row = the
-- defaults. Ids only: no name, no score, no person.
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE comp_team_site (
  tenant_id     uuid NOT NULL,
  team_id       uuid NOT NULL,                     -- tea_…
  show_results  boolean NOT NULL DEFAULT true,
  hide_scores   boolean NOT NULL DEFAULT false,
  updated_by    uuid NOT NULL,                     -- usr_…
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, team_id)
);

-- comp_team_site: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS comp_team_site_tenant_idx ON comp_team_site (tenant_id);
ALTER TABLE comp_team_site ENABLE ROW LEVEL SECURITY;
ALTER TABLE comp_team_site FORCE ROW LEVEL SECURITY;
CREATE POLICY comp_team_site_tenant_isolation ON comp_team_site
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY comp_team_site_migration_bypass ON comp_team_site
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
