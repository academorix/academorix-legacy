-- Approval controls in chat apps (ACA-2724; approvals/, threats SA and RP,
-- apps/academorix/docs/src/internal/security/threat-model-ai-surface.md).
--
-- assistant_approval_sets: one row per write the assistant previewed in a chat app (WhatsApp,
-- Telegram, Apple Messages, email). The preview ends with three controls, Approve, Change and
-- Cancel; each carries its own server-issued id. Only the SHA-256 of each id is stored (a read of
-- this table can't press anything), with the SHA-256 of the pending confirmation token (never the
-- token), the paused question and tool call it belongs to, and the SHA-256 of the channel and the
-- sender it was sent to (never the phone number, user id or address).
--
-- A set is single use: the first press takes the whole set (`used_at`, `outcome`) and clears the
-- preview; it stops working at `expires_at` (the confirmation's expiry, at most 15 minutes). The
-- preview (the server-built approval card the person saw: title, at most 8 lines, the amount in
-- integer minor units) is kept only while the set is open, for the signed-in page an email link
-- opens; the hourly sweep clears it on expired sets and the daily purge deletes rows 30 days after
-- expiry (jobs.ts). The member's own rows: erased with the member and with the academy.

--
-- Number 29 (19 on w6 before the ai-foundation merge, then 25).
-- Encore skips a number at or below the applied one (migration-order gate). The w4 recut lands
-- first with 17, 18, 21, 23, 24 and 28_ai_client_block_origins (ACA-2895), so every w6 / w7
-- assistant migration sits above 28 (ACA-2736 land recut, CTO 30 Nov): 29 approval sets,
-- 30 morning brief, 31 turn channel, 32 channel link routes, 33 ai policies.

CREATE TABLE assistant_approval_sets (
  id                 uuid PRIMARY KEY,
  tenant_id          uuid NOT NULL,
  user_id            uuid NOT NULL,                  -- usr_… (the member the controls were sent to)
  channel            text NOT NULL,
  sender_hash        text NOT NULL,                  -- SHA-256 hex of channel + sender id
  turn_id            text NOT NULL,                  -- the paused question
  tool_call_id       text NOT NULL,
  tool               text NOT NULL,                  -- the write tool's name
  confirmation_hash  text NOT NULL,                  -- SHA-256 hex of the pending confirmation token
  approve_hash       text NOT NULL,                  -- SHA-256 hex of each control's id
  change_hash        text NOT NULL,
  cancel_hash        text NOT NULL,
  locale             text NOT NULL,
  preview_title      text NULL,                      -- cleared once used or expired
  preview_lines      text[] NULL,
  preview_amount_minor bigint NULL,
  preview_currency   text NULL,
  created_at         timestamptz NOT NULL,
  expires_at         timestamptz NOT NULL,
  used_at            timestamptz NULL,
  outcome            text NULL,
  CONSTRAINT assistant_approval_sets_channel_chk CHECK (channel IN ('whatsapp', 'telegram', 'apple', 'email')),
  CONSTRAINT assistant_approval_sets_outcome_chk CHECK (outcome IS NULL OR outcome IN ('approved', 'change', 'cancelled')),
  CONSTRAINT assistant_approval_sets_used_chk CHECK ((used_at IS NULL) = (outcome IS NULL)),
  CONSTRAINT assistant_approval_sets_hashes_chk CHECK (
    char_length(sender_hash) = 64 AND char_length(confirmation_hash) = 64
    AND char_length(approve_hash) = 64 AND char_length(change_hash) = 64 AND char_length(cancel_hash) = 64
  ),
  CONSTRAINT assistant_approval_sets_distinct_chk CHECK (
    approve_hash <> change_hash AND approve_hash <> cancel_hash AND change_hash <> cancel_hash
  ),
  CONSTRAINT assistant_approval_sets_tool_chk CHECK (char_length(tool) BETWEEN 1 AND 80),
  CONSTRAINT assistant_approval_sets_turn_chk CHECK (char_length(turn_id) BETWEEN 1 AND 64 AND char_length(tool_call_id) BETWEEN 1 AND 128),
  CONSTRAINT assistant_approval_sets_title_chk CHECK (preview_title IS NULL OR char_length(preview_title) <= 120),
  CONSTRAINT assistant_approval_sets_lines_chk CHECK (preview_lines IS NULL OR cardinality(preview_lines) <= 8),
  CONSTRAINT assistant_approval_sets_currency_chk CHECK (preview_currency IS NULL OR preview_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT assistant_approval_sets_expiry_chk CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX assistant_approval_sets_approve_uidx ON assistant_approval_sets (approve_hash);
CREATE UNIQUE INDEX assistant_approval_sets_change_uidx ON assistant_approval_sets (change_hash);
CREATE UNIQUE INDEX assistant_approval_sets_cancel_uidx ON assistant_approval_sets (cancel_hash);
CREATE INDEX assistant_approval_sets_user_idx ON assistant_approval_sets (tenant_id, user_id);
CREATE INDEX assistant_approval_sets_expiry_idx ON assistant_approval_sets (tenant_id, expires_at);

-- assistant_approval_sets: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_approval_sets_tenant_idx ON assistant_approval_sets (tenant_id);
ALTER TABLE assistant_approval_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_approval_sets FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_approval_sets_tenant_isolation ON assistant_approval_sets
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_approval_sets_migration_bypass ON assistant_approval_sets
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
