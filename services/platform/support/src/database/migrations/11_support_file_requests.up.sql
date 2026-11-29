-- Staff-initiated file requests inside a support case (ACA-949). An operator asks for a file in
-- the ticket's thread (their message is the ask, in support_ticket_messages); the member uploads it
-- into a private `support_file` slot (platform/files, single-use signed upload URL) and sends it.
-- Ids only: no file name, no bytes, no copy of the ask. Tenant-owned: RLS ENABLE + FORCE on
-- app.tenant_id, erased with the academy (lib/tenant-erasure finds it by its tenant policy).
CREATE TABLE support_file_requests (
  id            uuid PRIMARY KEY,                       -- sfq_…
  tenant_id     uuid NOT NULL,
  ticket_id     uuid NOT NULL,                          -- stk_…
  message_id    uuid NOT NULL,                          -- stm_… (the operator's ask)
  requested_by  uuid NOT NULL,                          -- the operator (usr_…)
  status        text NOT NULL,                          -- open → sent
  file_id       uuid NULL,                              -- fil_… once sent
  sent_by       uuid NULL,                              -- the member who sent it
  created_at    timestamptz NOT NULL,
  sent_at       timestamptz NULL,
  CONSTRAINT support_file_requests_status_chk CHECK (status IN ('open', 'sent')),
  CONSTRAINT support_file_requests_sent_chk CHECK ((status = 'sent') = (file_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_file_requests_ticket_idx
  ON support_file_requests (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS support_file_requests_tenant_idx ON support_file_requests (tenant_id);
ALTER TABLE support_file_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_file_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY support_file_requests_tenant_isolation ON support_file_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY support_file_requests_migration_bypass ON support_file_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
