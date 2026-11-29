-- notifications: announcement read receipts (row 2.20, ANALYTICS.md `comm.announcement_read_rate`).
-- One row per (announcement, recipient): the first time that member opened the announcement
-- (the feed's "open" action) or read its inbox item. Only a member the announcement was sent to
-- can leave one (checked in code against `announcements.recipient_ids`). Ids and a timestamp only.
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).
CREATE TABLE announcement_reads (
  announcement_id  uuid NOT NULL,
  user_id          uuid NOT NULL,
  tenant_id        uuid NOT NULL,
  read_at          timestamptz NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS announcement_reads_tenant_idx ON announcement_reads (tenant_id);
ALTER TABLE announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcement_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY announcement_reads_tenant_isolation ON announcement_reads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY announcement_reads_migration_bypass ON announcement_reads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
