-- Team coach sync (row 2.38, 2026-10-17): iam follows `tenancy.team-changed` and keeps the
-- `coach` / `head_coach` grants on a team node in step with the team page's coach list. One row
-- per team holds the last applied snapshot revision (out-of-order redeliveries are dropped) and
-- the coach logins it granted, so a coach removed on the team page loses the grant.
-- PII: none (ids only). RLS ENABLE + FORCE.

CREATE TABLE team_coach_sync (
  tenant_id  uuid NOT NULL,
  team_id    text NOT NULL,                  -- tea_… (public id)
  revision   integer NOT NULL,
  user_ids   text[] NOT NULL DEFAULT '{}',   -- usr_… coaches granted at that revision
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, team_id)
);

ALTER TABLE team_coach_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_coach_sync FORCE ROW LEVEL SECURITY;
CREATE POLICY team_coach_sync_tenant_isolation ON team_coach_sync
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY team_coach_sync_migration_bypass ON team_coach_sync
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
