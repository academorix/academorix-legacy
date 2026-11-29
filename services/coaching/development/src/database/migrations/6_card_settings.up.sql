-- development: the academy's player-card settings move out of dev_settings (2_goals, where
-- `hide_numbers_under_age` sat as a mirror for goals' junior privacy) into their own table, now
-- that `PUT /development/player-card/settings` owns them. Goals read the same row.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql). The copy runs under the dedicated migration_bypass clauses.

CREATE TABLE card_settings (
  tenant_id               uuid PRIMARY KEY,
  hide_numbers_under_age  integer NULL,                   -- 5–18, NULL = never hide
  updated_at              timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS card_settings_tenant_idx ON card_settings (tenant_id);
ALTER TABLE card_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY card_settings_tenant_isolation ON card_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY card_settings_migration_bypass ON card_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO card_settings (tenant_id, hide_numbers_under_age, updated_at)
  SELECT tenant_id, hide_numbers_under_age, updated_at
    FROM dev_settings
   WHERE hide_numbers_under_age IS NOT NULL;
SELECT set_config('app.bypass_rls', '', false);

ALTER TABLE dev_settings DROP COLUMN hide_numbers_under_age;
