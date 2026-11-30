-- Row 14.25 (provider-fakes brief §2): the recorded inbox of a preview environment. Every send of
-- a fake provider (SMS, WhatsApp, email, push, Twilio Verify codes) is stored here instead of
-- reaching anyone; operator-only test endpoints (support/test-outbox.ts) list and clear it. Written
-- only where the fake providers run (`encore test`, previews; services/platform/service-kit/provider-mode.ts) —
-- staging and production never write a row. Contents are the preview's fake demo data.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql with systemRows). A message that belongs to no academy (sign-in
-- links, phone codes before an academy is chosen) is a system row, tenant_id NULL, visible only
-- inside withSystem.
CREATE TABLE test_outbox (
  id          uuid PRIMARY KEY,                    -- evt_… (public id)
  tenant_id   uuid NULL,                           -- the academy; NULL = no academy (system row)
  provider    text NOT NULL,                       -- twilio | unifonic | whatsapp_cloud | resend | expo | twilio_verify
  channel     text NOT NULL,                       -- sms | whatsapp | email | push
  recipient   text NOT NULL,                       -- fake number / address of the preview's demo data
  body        text NOT NULL,                       -- the text as sent (email: the plain-text part)
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,  -- subject, template, idempotency key, kind …
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT test_outbox_channel_check CHECK (channel IN ('sms', 'whatsapp', 'email', 'push'))
);

CREATE INDEX test_outbox_recipient_idx ON test_outbox (recipient, created_at DESC);

-- test_outbox: RLS (tenantTableSql, systemRows)
CREATE INDEX IF NOT EXISTS test_outbox_tenant_idx ON test_outbox (tenant_id);
ALTER TABLE test_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY test_outbox_tenant_isolation ON test_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY test_outbox_migration_bypass ON test_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY test_outbox_system_rows ON test_outbox
  USING (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on')
  WITH CHECK (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on');
