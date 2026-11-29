-- messaging: chat features (2.70, spec 054 OD-3) — replies, reactions, evidence-preserving
-- edits, per-member pin / archive.
--
-- - messages.reply_to_message_id: the message this one answers (same thread; checked in code).
--   Adding a nullable column fires no row trigger, so messages_guard stays as it is: the
--   message row is still never updated.
-- - message_edits: append-only revisions. The original body stays on `messages`; the newest
--   revision is what members see; oversight sees all. Same guard as messages: no UPDATE, and
--   DELETE only past retain_until (copied from the message) by the retention purge.
-- - message_reactions: one row per (message, member, emoji); a member removes their own.
-- - thread_members.pinned_at / archived_at: the member's own view only.
-- All tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).

ALTER TABLE messages ADD COLUMN reply_to_message_id uuid NULL;

CREATE TABLE message_edits (
  id            uuid PRIMARY KEY,
  message_id    uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  body          text NOT NULL,                       -- PII / safeguarding evidence
  edited_at     timestamptz NOT NULL,
  retain_until  timestamptz NOT NULL
);
CREATE INDEX message_edits_message_idx ON message_edits (message_id, edited_at);
CREATE INDEX IF NOT EXISTS message_edits_tenant_idx ON message_edits (tenant_id);
ALTER TABLE message_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_edits FORCE ROW LEVEL SECURITY;
CREATE POLICY message_edits_tenant_isolation ON message_edits
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_edits_migration_bypass ON message_edits
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER message_edits_no_edit BEFORE UPDATE OR DELETE ON message_edits
  FOR EACH ROW EXECUTE FUNCTION messages_guard();

CREATE TABLE message_reactions (
  message_id  uuid NOT NULL,
  user_id     uuid NOT NULL,
  emoji       text NOT NULL,
  tenant_id   uuid NOT NULL,
  at          timestamptz NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS message_reactions_tenant_idx ON message_reactions (tenant_id);
ALTER TABLE message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY message_reactions_tenant_isolation ON message_reactions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_reactions_migration_bypass ON message_reactions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE thread_members ADD COLUMN pinned_at timestamptz NULL;
ALTER TABLE thread_members ADD COLUMN archived_at timestamptz NULL;
