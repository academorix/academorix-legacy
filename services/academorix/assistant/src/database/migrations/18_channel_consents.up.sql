-- Consent per assistant channel, channel links and channel transcripts (ACA-2755, threat CN in
-- apps/academorix/docs/src/internal/security/threat-model-ai-surface.md; services/academorix/assistant/src/modules/ai_consent/functions/consent-channels.ts).
--
-- assistant_channel_consents: the consent record. One row per change a person made to one of their
-- switches in one academy (whatsapp, telegram, email, apple, morning_brief): yes or no, how
-- (settings = the person's own switch in the app; stop_reply = STOP typed in the channel; unlink),
-- who recorded it (the person's user id) and when, and for a yes the consent text version it was
-- given against. Never edited: a change is a new row (an UPDATE is refused below); the latest row
-- is the person's answer and no row means no. Only the person's own switch records a yes (CHECK).
-- Erased with the member's account, with the member leaving the academy and with the academy.
--
-- assistant_channel_links: a person's link between one channel sender and their account in one
-- academy. The sender id itself (a phone number, an address) is never stored: only its SHA-256 over
-- the channel and the normalised id (sender_hash) and a four-character hint for the person to
-- recognise it. Live = verified, unrevoked, unexpired (90 days). At most one live link per sender
-- and channel, and one per person and channel, in an academy. Revoked or expired links are purged
-- after 30 days; erased with the member's account, with the member leaving and with the academy.
--
-- assistant_threads.channel: the chat channel a saved conversation took place on (null = in the
-- app). A channel transcript is kept 90 days at most, whatever the working-copy window says
-- (thread-retention.ts).

CREATE TABLE assistant_channel_consents (
  id            uuid PRIMARY KEY,                -- acn_…
  tenant_id     uuid NOT NULL,
  user_id       uuid NOT NULL,                   -- usr_… (the person the switch is theirs)
  channel       text NOT NULL,                   -- whatsapp | telegram | email | apple | morning_brief
  granted       boolean NOT NULL,
  source        text NOT NULL,                   -- settings | stop_reply | unlink
  actor_id      uuid NULL,                       -- usr_… who recorded it (the person themself)
  text_version  text NULL,                       -- the consent text a yes was given against
  recorded_at   timestamptz NOT NULL,
  CONSTRAINT assistant_channel_consents_channel_chk CHECK (
    channel IN ('whatsapp', 'telegram', 'email', 'apple', 'morning_brief')
  ),
  CONSTRAINT assistant_channel_consents_source_chk CHECK (
    source IN ('settings', 'stop_reply', 'unlink')
  ),
  -- Typed text (STOP) and unlinking only take away: a yes comes from the person's switch only.
  CONSTRAINT assistant_channel_consents_grant_source_chk CHECK (NOT granted OR source = 'settings'),
  -- A yes names its consent text; a no names none.
  CONSTRAINT assistant_channel_consents_text_chk CHECK (
    granted = (text_version IS NOT NULL)
    AND (text_version IS NULL OR char_length(text_version) BETWEEN 3 AND 40)
  )
);
CREATE INDEX assistant_channel_consents_user_idx
  ON assistant_channel_consents (tenant_id, user_id, channel, recorded_at);

-- Consent records are never edited (DELETE stays open for erasure).
CREATE FUNCTION assistant_channel_consents_no_update() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'assistant_channel_consents is append-only';
END;
$$;
CREATE TRIGGER assistant_channel_consents_append_only
  BEFORE UPDATE ON assistant_channel_consents
  FOR EACH ROW EXECUTE FUNCTION assistant_channel_consents_no_update();

-- assistant_channel_consents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_channel_consents_tenant_idx ON assistant_channel_consents (tenant_id);
ALTER TABLE assistant_channel_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_channel_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_channel_consents_tenant_isolation ON assistant_channel_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_channel_consents_migration_bypass ON assistant_channel_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE assistant_channel_links (
  id              uuid PRIMARY KEY,              -- acl_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                 -- usr_…
  channel         text NOT NULL,                 -- whatsapp | telegram | email | apple
  sender_hash     text NOT NULL,                 -- SHA-256 hex of channel + normalised sender id
  sender_hint     text NOT NULL,                 -- •••1234 (never the full id)
  verified_at     timestamptz NULL,              -- null = not proved yet (carries nothing)
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,          -- created_at + 90 days
  last_used_at    timestamptz NULL,
  revoked_at      timestamptz NULL,
  revoked_reason  text NULL,                     -- unlink | relinked | …
  CONSTRAINT assistant_channel_links_channel_chk CHECK (
    channel IN ('whatsapp', 'telegram', 'email', 'apple')
  ),
  CONSTRAINT assistant_channel_links_hash_chk CHECK (sender_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT assistant_channel_links_hint_chk CHECK (char_length(sender_hint) BETWEEN 1 AND 80),
  CONSTRAINT assistant_channel_links_revoked_chk CHECK (
    (revoked_at IS NULL) = (revoked_reason IS NULL)
    AND (revoked_reason IS NULL OR char_length(revoked_reason) BETWEEN 2 AND 32)
  )
);
CREATE UNIQUE INDEX assistant_channel_links_sender_live_uidx
  ON assistant_channel_links (tenant_id, channel, sender_hash) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX assistant_channel_links_user_live_uidx
  ON assistant_channel_links (tenant_id, user_id, channel) WHERE revoked_at IS NULL;
CREATE INDEX assistant_channel_links_sender_idx ON assistant_channel_links (channel, sender_hash);
CREATE INDEX assistant_channel_links_expiry_idx
  ON assistant_channel_links (tenant_id, expires_at);

-- assistant_channel_links: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_channel_links_tenant_idx ON assistant_channel_links (tenant_id);
ALTER TABLE assistant_channel_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_channel_links FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_channel_links_tenant_isolation ON assistant_channel_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_channel_links_migration_bypass ON assistant_channel_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE assistant_threads ADD COLUMN channel text NULL;
ALTER TABLE assistant_threads ADD CONSTRAINT assistant_threads_channel_chk CHECK (
  channel IS NULL OR channel IN ('whatsapp', 'telegram', 'email', 'apple')
);
CREATE INDEX assistant_threads_channel_idx
  ON assistant_threads (tenant_id, last_message_at) WHERE channel IS NOT NULL;
