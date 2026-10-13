-- calendar-sync: the console's free/busy overlay preference (per user) and the staff display
-- name on the user → staff read model (from `tenancy.staff-changed`), so the calendar state can
-- name who is connected without calling tenancy. Tenant isolation: RLS ENABLE + FORCE.

ALTER TABLE staff_links ADD COLUMN staff_name text NOT NULL DEFAULT '';

CREATE TABLE calendar_prefs (
  tenant_id        uuid NOT NULL,
  user_id          uuid NOT NULL,                  -- usr_… the caller (from AuthData)
  overlay_enabled  boolean NOT NULL,               -- show connected coaches' busy blocks on the agenda
  updated_at       timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);

-- calendar_prefs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS calendar_prefs_tenant_idx ON calendar_prefs (tenant_id);
ALTER TABLE calendar_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_prefs FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_prefs_tenant_isolation ON calendar_prefs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY calendar_prefs_migration_bypass ON calendar_prefs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
