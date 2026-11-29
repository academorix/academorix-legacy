-- assistant: saved conversations (docs/plans/ai-assistant-phases-2026-11-11.md item 6), written
-- by the chat socket (protocol v2) only while `ai.threads` is on for the caller.
--   assistant_threads   one chat thread, the owner's own: its title (the question's first 60
--                       characters, or what the owner typed) and when it last moved.
--   assistant_messages  the questions and checked answers of a thread, the question picker's
--                       questions and the person's answers (kind ask / answer), the resolved
--                       answer blocks and the names of the tools used (never their arguments or
--                       results). A question holding special-category words is never sent to a
--                       model and is stored as an empty placeholder (status refused, text '');
--                       a held / failed / cancelled answer keeps no text.
-- Kept 90 days after the thread's last message (thread-retention.ts); erased with the member
-- (member-erasure.ts) and the academy (erasure.ts).
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql). Reads are the owner's own rows.

CREATE TABLE assistant_threads (
  id              uuid PRIMARY KEY,                 -- ait_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                    -- usr_… (the owner)
  title           text NOT NULL,                    -- ≤ 80
  title_source    text NOT NULL DEFAULT 'question', -- question | model | user
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  last_message_at timestamptz NOT NULL,
  CONSTRAINT assistant_threads_title_chk CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT assistant_threads_source_chk CHECK (title_source IN ('question', 'model', 'user'))
);
CREATE INDEX assistant_threads_user_idx ON assistant_threads (user_id, last_message_at DESC);
CREATE INDEX assistant_threads_tenant_last_idx ON assistant_threads (tenant_id, last_message_at);

CREATE TABLE assistant_messages (
  id          uuid PRIMARY KEY,                     -- aim_…
  tenant_id   uuid NOT NULL,
  thread_id   uuid NOT NULL REFERENCES assistant_threads (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,                        -- usr_… (the thread's owner)
  role        text NOT NULL,                        -- user | assistant
  kind        text NOT NULL DEFAULT 'message',      -- message | ask | answer
  text        text NOT NULL DEFAULT '',             -- ≤ 8000; '' unless done
  blocks      jsonb NULL,                           -- resolved answer blocks (AssistantBlockWire[])
  status      text NOT NULL,                        -- done | held | refused | failed | cancelled
  tool_names  text[] NOT NULL DEFAULT '{}',         -- names only, never arguments / results
  draft_id    uuid NULL REFERENCES ai_drafts (id) ON DELETE SET NULL,
  call_id     uuid NULL,                            -- aic_… of the last step
  created_at  timestamptz NOT NULL,
  CONSTRAINT assistant_messages_role_chk CHECK (role IN ('user', 'assistant')),
  CONSTRAINT assistant_messages_kind_chk CHECK (kind IN ('message', 'ask', 'answer')),
  CONSTRAINT assistant_messages_status_chk CHECK (status IN ('done', 'held', 'refused', 'failed', 'cancelled')),
  CONSTRAINT assistant_messages_empty_chk CHECK (status = 'done' OR text = ''),
  CONSTRAINT assistant_messages_text_chk CHECK (char_length(text) <= 8000)
);
CREATE INDEX assistant_messages_thread_idx ON assistant_messages (thread_id, created_at);
CREATE INDEX assistant_messages_user_idx ON assistant_messages (user_id);

-- assistant_threads: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_threads_tenant_idx ON assistant_threads (tenant_id);
ALTER TABLE assistant_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_threads FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_threads_tenant_isolation ON assistant_threads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_threads_migration_bypass ON assistant_threads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- assistant_messages: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_messages_tenant_idx ON assistant_messages (tenant_id);
ALTER TABLE assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_messages_tenant_isolation ON assistant_messages
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_messages_migration_bypass ON assistant_messages
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
