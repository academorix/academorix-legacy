-- AI data residency (ACA-2747): the provider each assistant chat channel passes through, recorded
-- per academy (services/academorix/assistant/src/modules/ai_consent/functions/residency.ts, policy/residency-api.ts).
--
-- assistant_channel_providers: one row per academy and channel (whatsapp, telegram, email, apple):
-- the processor register key of the provider the academy recorded (Meta for WhatsApp, Telegram, the
-- Apple messaging service provider, the inbound mail provider) and the register's place when it
-- was recorded. The residency check lets a channel carry AI messages only while this record names
-- the provider and place the register names now; a changed provider or place pauses the channel
-- until an owner or admin records it again. Who recorded it (a user id) and when; no message, no
-- person, no number. Erased with the academy (tenant erasure).

CREATE TABLE assistant_channel_providers (
  id             uuid PRIMARY KEY,                -- acp_…
  tenant_id      uuid NOT NULL,
  channel        text NOT NULL,                   -- whatsapp | telegram | email | apple
  processor_key  text NOT NULL,                   -- PROCESSOR_CATALOGUE key
  place          text NOT NULL,                   -- `where` or `where:location` when recorded
  recorded_by    uuid NULL,                       -- usr_… (null for a key without a member)
  recorded_at    timestamptz NOT NULL,
  CONSTRAINT assistant_channel_providers_channel_chk CHECK (
    channel IN ('whatsapp', 'telegram', 'email', 'apple')
  ),
  CONSTRAINT assistant_channel_providers_key_chk CHECK (char_length(processor_key) BETWEEN 2 AND 64),
  CONSTRAINT assistant_channel_providers_place_chk CHECK (char_length(place) BETWEEN 2 AND 80)
);
CREATE UNIQUE INDEX assistant_channel_providers_channel_uidx
  ON assistant_channel_providers (tenant_id, channel);

-- assistant_channel_providers: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_channel_providers_tenant_idx ON assistant_channel_providers (tenant_id);
ALTER TABLE assistant_channel_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_channel_providers FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_channel_providers_tenant_isolation ON assistant_channel_providers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_channel_providers_migration_bypass ON assistant_channel_providers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
