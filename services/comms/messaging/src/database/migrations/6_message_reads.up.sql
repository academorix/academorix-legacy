-- messaging: message read times (row 2.20, ANALYTICS.md `comm.message_read_time`).
-- `thread_members.last_read_at` only keeps the newest read mark, so "how long until a family read
-- this message" can't be answered from it. One row per (message, reader): the first time that
-- member opened the thread after the message arrived (written when a thread is opened or marked
-- read; the sender's own message is never a read). Ids and a timestamp only — no body, no name.
-- `retain_until` is copied from the message; the retention purge deletes the rows with it.
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).
CREATE TABLE message_reads (
  message_id    uuid NOT NULL,
  user_id       uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  read_at       timestamptz NOT NULL,
  retain_until  timestamptz NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX message_reads_tenant_time_idx ON message_reads (tenant_id, read_at);
CREATE INDEX IF NOT EXISTS message_reads_tenant_idx ON message_reads (tenant_id);
ALTER TABLE message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY message_reads_tenant_isolation ON message_reads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_reads_migration_bypass ON message_reads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
