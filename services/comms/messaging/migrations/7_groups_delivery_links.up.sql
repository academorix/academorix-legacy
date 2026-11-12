-- messaging: the rest of the full messaging system (2.70, spec 054 OD-3) — group / team
-- conversations, delivery receipts, link previews.
--
-- - threads.kind gains `group` (chosen people) and `team` (a team's families and adult athletes
--   with the staff who started it): every member sees every reply. The column is free text
--   checked in code (`ThreadKind`), so nothing changes here.
-- - thread_members.delivered_at: the last time one of the member's devices received the
--   thread's messages (a stream frame or a push acknowledged, or the inbox fetched). With
--   last_read_at it gives sent / delivered / read per message. The message row is still never
--   updated (messages_guard stays as it is).
-- - message_links: the preview of an https link in a message (title, description, site name,
--   optional image copied into the academy's private files). Fetched by the server; the third
--   party receives the URL and nothing else. Purged with its message.
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).

ALTER TABLE thread_members ADD COLUMN delivered_at timestamptz NULL;

CREATE TABLE message_links (
  id             uuid PRIMARY KEY,
  message_id     uuid NOT NULL,
  thread_id      uuid NOT NULL,
  tenant_id      uuid NOT NULL,
  position       integer NOT NULL,
  url            text NOT NULL,                      -- as typed in the message body (PII: body)
  host           text NOT NULL,
  title          text NOT NULL,
  description    text NULL,
  site_name      text NULL,
  image_file_id  uuid NULL,                          -- a `link_preview` file, never a remote URL
  fetched_at     timestamptz NOT NULL,
  retain_until   timestamptz NOT NULL
);
CREATE UNIQUE INDEX message_links_message_idx ON message_links (message_id, position);
CREATE INDEX IF NOT EXISTS message_links_tenant_idx ON message_links (tenant_id);
ALTER TABLE message_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_links FORCE ROW LEVEL SECURITY;
CREATE POLICY message_links_tenant_isolation ON message_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_links_migration_bypass ON message_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
