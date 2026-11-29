-- development: wearable goal-metric readings (row 2.33) — each imported wearable session
-- (`wearable-session-imported`) records one reading per goal metric it measured, so a
-- performance goal on a wearable metric (`wearable.top_sprint_speed`, …) has a `current` value
-- and a history. Numbers only; raw streams are never stored. Redelivery is harmless: one row
-- per (tenant, athlete, metric, measured_at).
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: tenantTableSql).

CREATE TABLE metric_readings (
  id           uuid PRIMARY KEY,                 -- mrd_…
  tenant_id    uuid NOT NULL,
  athlete_id   uuid NOT NULL,                    -- ath_…
  metric_key   text NOT NULL,                    -- a WEARABLE_GOAL_METRICS key
  value        double precision NOT NULL,        -- in the metric's unit
  source       text NOT NULL,                    -- footbar
  measured_at  timestamptz NOT NULL              -- the session's start
);
CREATE UNIQUE INDEX metric_readings_once_idx
  ON metric_readings (tenant_id, athlete_id, metric_key, measured_at);

-- metric_readings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS metric_readings_tenant_idx ON metric_readings (tenant_id);
ALTER TABLE metric_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE metric_readings FORCE ROW LEVEL SECURITY;
CREATE POLICY metric_readings_tenant_isolation ON metric_readings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY metric_readings_migration_bypass ON metric_readings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
