-- Spec 058 E.13 / E.14 (row 15.17): the per-athlete outcomes commerce bills by
-- (`attendance-recorded`, `attendance-corrected`) are staged in the register write's own
-- transaction and published after commit by the workflows library's outbox
-- (`@academorix/workflows`, `outboxTableSql()`): a crash between commit and publish no longer loses
-- one. Tenant-owned: RLS ENABLE + FORCE with the tenant policies.
CREATE TABLE event_outbox (
  id           uuid PRIMARY KEY,
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX event_outbox_pending_idx ON event_outbox (tenant_id, seq) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS event_outbox_tenant_idx ON event_outbox (tenant_id);
ALTER TABLE event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY event_outbox_tenant_isolation ON event_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY event_outbox_migration_bypass ON event_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
