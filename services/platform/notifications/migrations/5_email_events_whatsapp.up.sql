-- S.69 / S.70: Resend delivery events (suppression) and the WhatsApp Cloud API channel.

-- Addresses Resend reported as a hard bounce or a spam complaint, per academy. Only the
-- SHA-256 of the address is kept (never the address). `hard_bounce` stops every email to it;
-- `complaint` stops marketing email only.
CREATE TABLE email_suppressions (
  tenant_id  uuid NOT NULL,
  to_hash    text NOT NULL,
  reason     text NOT NULL,                      -- hard_bounce | complaint
  at         timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, to_hash, reason)
);

CREATE INDEX IF NOT EXISTS email_suppressions_tenant_idx ON email_suppressions (tenant_id);
ALTER TABLE email_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_suppressions FORCE ROW LEVEL SECURITY;
CREATE POLICY email_suppressions_tenant_isolation ON email_suppressions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY email_suppressions_migration_bypass ON email_suppressions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- WhatsApp conversation state per (academy, number hash): the 24-hour customer-service window
-- (a free-form "session" message is allowed only inside it; outside it, an approved template)
-- and the recipient's STOP / START. Only the SHA-256 of the number is kept.
CREATE TABLE whatsapp_contacts (
  tenant_id        uuid NOT NULL,
  to_hash          text NOT NULL,
  last_outbound_at timestamptz NULL,
  last_inbound_at  timestamptz NULL,
  opted_out_at     timestamptz NULL,
  PRIMARY KEY (tenant_id, to_hash)
);

CREATE INDEX IF NOT EXISTS whatsapp_contacts_tenant_idx ON whatsapp_contacts (tenant_id);
CREATE INDEX IF NOT EXISTS whatsapp_contacts_hash_idx ON whatsapp_contacts (to_hash);
ALTER TABLE whatsapp_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_contacts_tenant_isolation ON whatsapp_contacts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY whatsapp_contacts_migration_bypass ON whatsapp_contacts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
