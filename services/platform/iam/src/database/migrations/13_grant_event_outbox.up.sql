-- iam: a durable `grant-changed` (ACA-2929, CTO freeze promotion #1, safeguarding).
--
-- Every grant write published `grant-changed` AFTER its transaction committed, with no outbox: a
-- process stopping (or an audit write failing) between the commit and the publish lost the event
-- for good, because a retry of the write finds the grant already given or revoked and publishes
-- nothing. Its subscribers then never learn it: safety's safeguarding lead rota, the community's
-- leavers, the website's coach cache and the staff photos of people who left.
--
-- The event is now staged in the write's own transaction by the workflows library's outbox
-- (`@academorix/workflows`, `outboxTableSql()`, as attendance and development do) and published
-- after commit; the `iam-grant-outbox-relay` cron publishes whatever a crash left behind.
-- Numbered 13: the identity stack holds 12 (12_ownership_transfers) on its own branch; whichever
-- lands second keeps a number above development's highest (packages/academorix/cli/src/core/scripts/check/check-migration-order.mjs).
-- Tenant-owned: RLS ENABLE + FORCE with the tenant policies. Ids, the role and the path only.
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
