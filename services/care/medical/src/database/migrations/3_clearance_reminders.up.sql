-- Clearance lifecycle (row 2.55): which steps of a pre-participation clearance's lifecycle the
-- daily cron has handled — reminders at 30 / 14 / 7 / 0 days and the lapse republish — so each
-- runs once. `clearances` is append-only, so the marks live here. Ids and step words only.

CREATE TABLE clearance_reminders (
  id            text PRIMARY KEY,                    -- <clearance id>:<step>
  tenant_id     uuid NOT NULL,
  clearance_id  uuid NOT NULL,                       -- mcl_…
  step          text NOT NULL,                       -- 30 | 14 | 7 | 0 | lapsed
  sent_at       timestamptz NOT NULL
);
CREATE INDEX clearance_reminders_clearance_idx ON clearance_reminders (clearance_id);
CREATE INDEX IF NOT EXISTS clearance_reminders_tenant_idx ON clearance_reminders (tenant_id);
ALTER TABLE clearance_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE clearance_reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY clearance_reminders_tenant_isolation ON clearance_reminders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY clearance_reminders_migration_bypass ON clearance_reminders
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
