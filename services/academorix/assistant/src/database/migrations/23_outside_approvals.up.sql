-- Approvals the model can't fake, for writes an outside assistant asks for (ACA-2723, threat SA in
-- apps/academorix/docs/src/internal/security/threat-model-ai-surface.md; services/academorix/assistant/src/modules/ai_consent/functions/approvals/outside-store.ts).
--
-- assistant_outside_approvals: one row per write an outside assistant (an MCP client) previewed and
-- the person has to approve. The confirmation token the assistant holds is never stored here (only
-- its SHA-256, token_hash; the press keeps the token itself in the cache for the confirmation's 15
-- minutes at most), nor is the credential that asked (only a hash of it, requester: s: a session,
-- g: an OAuth grant, c: a pasted connector grant; asker_session: a hash of the person's session the
-- asking message came on, when it had one, which never presses its own approval), nor a channel button's id (only its hash,
-- channel_button_hash: a channel press counts only with the button issued for this approval). preview_hash binds the approval to the exact
-- write and card (tool, canonical arguments, resolved write, title, lines, amount). The card itself
-- (preview_*) is kept only while the approval is pending: it is cleared when the approval is decided
-- or expires. A pending row lives ten minutes at most (never past the confirmation's own fifteen);
-- the hourly sweep marks it expired, and every row is deleted 30 days after its expiry, with the
-- member's account and with the academy.
--
-- Single use: a press takes the row with one conditional UPDATE (state = 'pending', unexpired, the
-- same preview_hash), so of two racing presses only one approves.

CREATE TABLE assistant_outside_approvals (
  id                    uuid PRIMARY KEY,            -- aap_…
  tenant_id             uuid NOT NULL,
  user_id               uuid NOT NULL,               -- usr_… the person who approves (and asked)
  channel               text NOT NULL,               -- mcp
  tool                  text NOT NULL,               -- book_session | cancel_booking | …
  client_name           text NULL,                   -- the outside app's name, as connected
  requester             text NOT NULL,               -- hash of the asking credential
  asker_session         text NULL,                   -- hash of the session the asking message came on
  oauth_grant_id        text NULL,                   -- the OAuth grant that asked (step-up at the press)
  step_up_required      boolean NOT NULL DEFAULT false,
  channel_button_hash   text NULL,                   -- SHA-256 of the single-use channel button id
  token_hash            text NOT NULL,               -- SHA-256 of the confirmation token
  preview_hash          text NOT NULL,               -- SHA-256 of the exact write and card
  preview_title         text NULL,
  preview_lines         text[] NULL,
  preview_amount_minor  bigint NULL,                 -- integer minor units
  preview_currency      text NULL,
  state                 text NOT NULL,               -- pending | approved | declined | expired
  decided_source        text NULL,                   -- elicitation | in_app_press | out_of_band_push | channel_button
  created_at            timestamptz NOT NULL,
  expires_at            timestamptz NOT NULL,
  decided_at            timestamptz NULL,
  CONSTRAINT assistant_outside_approvals_channel_chk CHECK (channel IN ('mcp')),
  CONSTRAINT assistant_outside_approvals_state_chk CHECK (
    state IN ('pending', 'approved', 'declined', 'expired')
  ),
  CONSTRAINT assistant_outside_approvals_source_chk CHECK (
    decided_source IS NULL
    OR decided_source IN ('elicitation', 'in_app_press', 'out_of_band_push', 'channel_button')
  ),
  -- Only a press approves or declines; a pending row is undecided; an expired one has no source.
  CONSTRAINT assistant_outside_approvals_decided_chk CHECK (
    (state = 'pending') = (decided_at IS NULL)
    AND (state IN ('approved', 'declined')) = (decided_source IS NOT NULL)
  ),
  -- The card and the channel button are kept only while the approval waits.
  CONSTRAINT assistant_outside_approvals_preview_chk CHECK (
    state = 'pending' OR (
      preview_title IS NULL AND preview_lines IS NULL
      AND preview_amount_minor IS NULL AND preview_currency IS NULL
      AND channel_button_hash IS NULL
    )
  ),
  CONSTRAINT assistant_outside_approvals_amount_chk CHECK (
    (preview_amount_minor IS NULL) = (preview_currency IS NULL)
    AND (preview_currency IS NULL OR preview_currency ~ '^[A-Z]{3}$')
  ),
  CONSTRAINT assistant_outside_approvals_hash_chk CHECK (
    token_hash ~ '^[0-9a-f]{64}$' AND preview_hash ~ '^[0-9a-f]{64}$'
    AND requester ~ '^[sgc]:[0-9a-f]{64}$'
    AND (asker_session IS NULL OR asker_session ~ '^s:[0-9a-f]{64}$')
    AND (channel_button_hash IS NULL OR channel_button_hash ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT assistant_outside_approvals_text_chk CHECK (
    char_length(tool) BETWEEN 1 AND 64
    AND (client_name IS NULL OR char_length(client_name) BETWEEN 1 AND 120)
    AND (preview_title IS NULL OR char_length(preview_title) BETWEEN 1 AND 160)
    AND (oauth_grant_id IS NULL OR char_length(oauth_grant_id) BETWEEN 1 AND 64)
  ),
  CONSTRAINT assistant_outside_approvals_expiry_chk CHECK (expires_at > created_at)
);
-- One approval per confirmation.
CREATE UNIQUE INDEX assistant_outside_approvals_token_uidx
  ON assistant_outside_approvals (tenant_id, token_hash);
CREATE INDEX assistant_outside_approvals_pending_idx
  ON assistant_outside_approvals (tenant_id, user_id, expires_at) WHERE state = 'pending';
CREATE INDEX assistant_outside_approvals_expiry_idx
  ON assistant_outside_approvals (tenant_id, expires_at);

-- assistant_outside_approvals: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_outside_approvals_tenant_idx ON assistant_outside_approvals (tenant_id);
ALTER TABLE assistant_outside_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_outside_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_outside_approvals_tenant_isolation ON assistant_outside_approvals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_outside_approvals_migration_bypass ON assistant_outside_approvals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
