-- FOLLOWUP-G / NS11: an SMS STOP stops every SMS from that academy to the number (transactional
-- included, as WhatsApp's STOP already does), until the number sends START. Only the SHA-256 of
-- the number is kept. Written by the signed SMS webhook (webhooks.ts), read before each SMS
-- (core.ts attemptSms).
CREATE TABLE sms_contacts (
  tenant_id    uuid NOT NULL,
  to_hash      text NOT NULL,
  opted_out_at timestamptz NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, to_hash)
);

CREATE INDEX IF NOT EXISTS sms_contacts_tenant_idx ON sms_contacts (tenant_id);
ALTER TABLE sms_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_contacts_tenant_isolation ON sms_contacts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY sms_contacts_migration_bypass ON sms_contacts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
