-- Support ticket lifecycle (row 2.50 / gap audit G.14): a thread per ticket and a status that
-- moves open → waiting_on_member → resolved → closed (a member message reopens a waiting or
-- resolved ticket; closed is final and refuses messages).
--
-- support_ticket_messages is tenant-owned like support_tickets: RLS ENABLE + FORCE, policy on
-- app.tenant_id, migration bypass clause. `body` is free text (PII possible, 2 y like the ticket).

ALTER TABLE support_tickets ADD COLUMN updated_at timestamptz NULL;
UPDATE support_tickets SET updated_at = created_at WHERE updated_at IS NULL;
ALTER TABLE support_tickets ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE support_tickets ADD COLUMN assignee_user_id uuid NULL;   -- operator who last replied
ALTER TABLE support_tickets ADD COLUMN closed_at timestamptz NULL;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_status_chk
  CHECK (status IN ('open', 'waiting_on_member', 'resolved', 'closed'));
CREATE INDEX IF NOT EXISTS support_tickets_user_idx
  ON support_tickets (tenant_id, user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets (status, updated_at DESC);

CREATE TABLE support_ticket_messages (
  id              uuid PRIMARY KEY,                     -- stm_…
  tenant_id       uuid NOT NULL,
  ticket_id       uuid NOT NULL,                        -- support_tickets.id (same tenant)
  author_kind     text NOT NULL,                        -- member | operator
  author_user_id  uuid NOT NULL,
  author_name     text NOT NULL,
  body            text NOT NULL,                        -- free text (PII possible)
  file_refs       text[] NOT NULL DEFAULT '{}',         -- fil_… (platform/files), never bytes
  created_at      timestamptz NOT NULL,
  CONSTRAINT support_ticket_messages_author_chk CHECK (author_kind IN ('member', 'operator'))
);
CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
  ON support_ticket_messages (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS support_ticket_messages_tenant_idx
  ON support_ticket_messages (tenant_id);
ALTER TABLE support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_ticket_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY support_ticket_messages_tenant_isolation ON support_ticket_messages
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY support_ticket_messages_migration_bypass ON support_ticket_messages
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
