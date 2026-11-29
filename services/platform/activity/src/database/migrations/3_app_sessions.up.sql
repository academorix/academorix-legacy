-- activity: app sessions (row 2.20, ANALYTICS.md `comm.app_active_families`). A lightweight ping
-- from the signed-in app: one row per (member, surface, UTC day) with the first and last time it
-- was seen that day and how many pings arrived. The member and the academy come from the session,
-- never the request. No IP, device, location or screen — the surface is mobile | console | web.
-- Kept 400 days: the member's own older rows are pruned on their next ping. Reports read only
-- the distinct members active in a window (ids, internal), never a person's days.
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).
CREATE TABLE app_sessions (
  tenant_id      uuid NOT NULL,
  user_id        uuid NOT NULL,
  surface        text NOT NULL,                    -- mobile | console | web
  day            date NOT NULL,                    -- UTC day
  first_seen_at  timestamptz NOT NULL,
  last_seen_at   timestamptz NOT NULL,
  pings          integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, user_id, surface, day),
  CONSTRAINT app_sessions_surface_check CHECK (surface IN ('mobile', 'console', 'web'))
);
CREATE INDEX app_sessions_day_idx ON app_sessions (tenant_id, day);
CREATE INDEX IF NOT EXISTS app_sessions_tenant_idx ON app_sessions (tenant_id);
ALTER TABLE app_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY app_sessions_tenant_isolation ON app_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY app_sessions_migration_bypass ON app_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
