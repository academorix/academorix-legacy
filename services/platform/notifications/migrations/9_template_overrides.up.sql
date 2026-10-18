-- Backlog 2.47 (gap audit G.10, blueprint §10.11): an academy's own copy for a catalogue
-- notification, per channel and language. One draft and one published row at most per
-- (key, channel, locale); renderCopy() (copy.ts) applies the published one at send time and
-- falls back to the producer's text. The variables a body may use are an allow-list per key in
-- code (copy.ts TEMPLATE_VARIABLES); a save naming any other variable is refused.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql).
CREATE TABLE notification_template_overrides (
  tenant_id       uuid NOT NULL,
  key             text NOT NULL,                    -- catalogue key, e.g. schedule.session_changed
  channel         text NOT NULL,                    -- push | sms | whatsapp | email
  locale          text NOT NULL,                    -- en | ar | ru
  status          text NOT NULL,                    -- draft | published
  subject         text NULL,                        -- push title / email headline (null on sms, whatsapp)
  body            text NOT NULL,                    -- push body / sms + whatsapp text / email intro
  version         integer NOT NULL,                 -- bumps on every save of this key/channel/locale
  updated_by      uuid NOT NULL,                    -- usr_… who saved it
  updated_at      timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key, channel, locale, status)
);

-- notification_template_overrides: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS notification_template_overrides_tenant_idx ON notification_template_overrides (tenant_id);
ALTER TABLE notification_template_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_template_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_template_overrides_tenant_isolation ON notification_template_overrides
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY notification_template_overrides_migration_bypass ON notification_template_overrides
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
