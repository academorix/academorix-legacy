-- messaging: threads under the safeguarding rules — a guardian is copied on every staff ↔ minor
-- thread, families never message each other, staff can't delete (messages are evidence), a
-- family member may hide a message from their own view only, read marks per member, reports
-- become safety concerns. Retention: 7 years for a thread involving a minor, 2 otherwise; the
-- daily purge is the ONLY delete the trigger allows (past `retain_until`), and nothing updates
-- a message body. Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template:
-- @academorix/db tenantTableSql). `known_tenants` is global by design (ids only; the purge
-- cron walks it).

CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE threads (
  id                  uuid PRIMARY KEY,              -- thr_…
  tenant_id           uuid NOT NULL,
  kind                text NOT NULL,                 -- direct | broadcast
  subject             text NOT NULL,
  athlete_ids         text[] NOT NULL DEFAULT '{}',  -- the athletes it is about
  audience            jsonb NULL,                    -- broadcasts: { kind, teamId?, label }
  replies_allowed     boolean NOT NULL,
  reply_to_thread_id  uuid NULL,
  involves_minor      boolean NOT NULL,
  created_by          uuid NOT NULL,
  created_at          timestamptz NOT NULL,
  last_message_at     timestamptz NOT NULL,
  retain_until        timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS threads_tenant_idx ON threads (tenant_id);
ALTER TABLE threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE threads FORCE ROW LEVEL SECURITY;
CREATE POLICY threads_tenant_isolation ON threads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY threads_migration_bypass ON threads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE thread_members (
  thread_id     uuid NOT NULL,
  user_id       uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  kind          text NOT NULL,                       -- staff | guardian | athlete
  name          text NOT NULL,                       -- PII
  added_by      text NOT NULL,                       -- creator | system (the guardian copy)
  minor         boolean NOT NULL,
  last_read_at  timestamptz NULL,                    -- read receipts
  PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX thread_members_user_idx ON thread_members (user_id);
CREATE INDEX IF NOT EXISTS thread_members_tenant_idx ON thread_members (tenant_id);
ALTER TABLE thread_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE thread_members FORCE ROW LEVEL SECURITY;
CREATE POLICY thread_members_tenant_isolation ON thread_members
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY thread_members_migration_bypass ON thread_members
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE messages (
  id              uuid PRIMARY KEY,                  -- msg_…
  tenant_id       uuid NOT NULL,
  thread_id       uuid NOT NULL,
  sender_user_id  uuid NOT NULL,
  sender_kind     text NOT NULL,
  sender_name     text NOT NULL,
  body            text NOT NULL,                     -- PII / safeguarding evidence; never in the audit chain
  attachments     jsonb NOT NULL DEFAULT '[]',       -- StoredFile metadata (files service ids)
  sent_at         timestamptz NOT NULL,
  retain_until    timestamptz NOT NULL
);
CREATE INDEX messages_thread_idx ON messages (thread_id, sent_at);
CREATE INDEX messages_retain_idx ON messages (retain_until);
CREATE INDEX IF NOT EXISTS messages_tenant_idx ON messages (tenant_id);
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY messages_tenant_isolation ON messages
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY messages_migration_bypass ON messages
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
-- Messages are never edited; they are deleted only by the retention purge once past retain_until.
CREATE OR REPLACE FUNCTION messages_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'messages are never edited'; END IF;
  IF OLD.retain_until > now() THEN RAISE EXCEPTION 'messages are kept until retain_until'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER messages_no_edit BEFORE UPDATE OR DELETE ON messages FOR EACH ROW EXECUTE FUNCTION messages_guard();

CREATE TABLE message_hidden (
  message_id  uuid NOT NULL,
  user_id     uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  at          timestamptz NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS message_hidden_tenant_idx ON message_hidden (tenant_id);
ALTER TABLE message_hidden ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_hidden FORCE ROW LEVEL SECURITY;
CREATE POLICY message_hidden_tenant_isolation ON message_hidden
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_hidden_migration_bypass ON message_hidden
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE message_reports (
  message_id   uuid NOT NULL,
  user_id      uuid NOT NULL,
  tenant_id    uuid NOT NULL,
  at           timestamptz NOT NULL,
  concern_ref  text NOT NULL,                        -- safety's receipt (the reporter can't read the case)
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS message_reports_tenant_idx ON message_reports (tenant_id);
ALTER TABLE message_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY message_reports_tenant_isolation ON message_reports
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY message_reports_migration_bypass ON message_reports
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
