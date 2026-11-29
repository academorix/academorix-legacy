-- ACA-2203 (privacy ruling, follow-up of ACA-1681): the SMS / WhatsApp suppression list.
--
-- A STOP from a number is kept as the minimal entry the ruling allows: an HMAC of the E.164 number
-- (keyed with PhoneHashKey; `key_id` names the key it was written with), the channel, the academy
-- and the opt-out time. No user, person, delivery or plain hash is stored with it, so a member's
-- erasure removes everything else about the number while the entry stays. Every SMS and WhatsApp
-- send checks it first; only a new START from the number deletes it (text-suppressions.ts).
CREATE TABLE text_suppressions (
  tenant_id    uuid NOT NULL,
  channel      text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),
  number_hmac  text NOT NULL CHECK (number_hmac ~ '^[0-9a-f]{64}$'),
  key_id       text NOT NULL CHECK (length(key_id) BETWEEN 1 AND 32),
  opted_out_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, channel, number_hmac)
);

CREATE INDEX IF NOT EXISTS text_suppressions_tenant_idx ON text_suppressions (tenant_id);
ALTER TABLE text_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE text_suppressions FORCE ROW LEVEL SECURITY;
CREATE POLICY text_suppressions_tenant_isolation ON text_suppressions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY text_suppressions_migration_bypass ON text_suppressions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A STOP row on the per-number contact tables says whether its STOP is also on the list above
-- (written together by the STOP webhooks from now on). Erasure deletes a listed STOP row with the
-- member's other rows: the list holds the STOP. A STOP recorded before this migration has no list
-- entry (its number was never kept, so no HMAC can be made) and is kept, its WhatsApp window
-- cleared, until the number sends START.
ALTER TABLE sms_contacts ADD COLUMN suppression_listed boolean NOT NULL DEFAULT false;
ALTER TABLE whatsapp_contacts ADD COLUMN suppression_listed boolean NOT NULL DEFAULT false;
