-- The Teams page of the Website editor (sites revamp wave 3h, board TeamWebsiteSwitches).
-- Number 33 (31 is the Ops content tables).
--
-- site_team_switches: what the PUBLISHED site shows per team, written only by "Publish changes".
--   on_site, show_coach, show_timetable   one switch each; a team with no row has all three on
--   (results are competition's `comp_team_site`; a coach still shows only after their own yes)
-- site_team_staged: the changes waiting for Publish changes ("2 changes waiting"). One row per team
--   whose switches differ, holding the full set the editor chose (results included). Dropped by
--   Discard or when published.
--
-- Team refs and booleans only: no name, no coach, no child. Tenant-owned: RLS ENABLE + FORCE with
-- the tenant policy; tenant erasure deletes them with the academy.
CREATE TABLE site_team_switches (
  tenant_id       uuid NOT NULL,
  team_ref        text NOT NULL CHECK (team_ref ~ '^tea_[A-Za-z0-9]{6,40}$'),
  on_site         boolean NOT NULL DEFAULT true,
  show_coach      boolean NOT NULL DEFAULT true,
  show_timetable  boolean NOT NULL DEFAULT true,
  updated_by      uuid NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, team_ref)
);

CREATE TABLE site_team_staged (
  tenant_id       uuid NOT NULL,
  team_ref        text NOT NULL CHECK (team_ref ~ '^tea_[A-Za-z0-9]{6,40}$'),
  on_site         boolean NOT NULL,
  show_coach      boolean NOT NULL,
  show_timetable  boolean NOT NULL,
  show_results    boolean NOT NULL,
  staged_by       uuid NOT NULL,
  staged_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, team_ref)
);

ALTER TABLE site_team_switches ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_team_switches FORCE ROW LEVEL SECURITY;
CREATE POLICY site_team_switches_tenant_isolation ON site_team_switches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_team_switches_migration_bypass ON site_team_switches
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE site_team_staged ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_team_staged FORCE ROW LEVEL SECURITY;
CREATE POLICY site_team_staged_tenant_isolation ON site_team_staged
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_team_staged_migration_bypass ON site_team_staged
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
