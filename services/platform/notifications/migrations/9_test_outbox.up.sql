-- test_outbox: the recorded inbox of a PR preview (docs/plans/provider-fakes.md, ADR 0028).
-- Every message the `fake` providers "send" (email, SMS, WhatsApp, push) is stored here so a
-- Playwright run can read the guardian's SMS / the sign-in OTP email (Mailpit-style), through the
-- SeedKey-guarded `/ops/test/inbox*` endpoints. Written ONLY where fakes may run (`encore test`,
-- PR previews: services/lib/fakes/env.ts); fake data only (the demo world's fictional people).
-- Mail with no academy yet (sign-in codes, magic links) is filed under the nil tenant.

CREATE TABLE test_outbox (
  id           uuid PRIMARY KEY,                                          -- the recorded message
  tenant_id    uuid NOT NULL,                                             -- academy, or the nil uuid for mail sent before any academy
  channel      text NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp', 'push')),
  provider     text NOT NULL,                                             -- which fake took it: resend, twilio, unifonic, whatsapp_cloud, expo, seed
  recipient    text NOT NULL,                                             -- fake address / number / push-token count; looked up by tests ("to")
  subject      text NULL,                                                 -- email subject / push title
  body         text NOT NULL,                                             -- the text a person would have read
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,                        -- ids and flags only (delivery id, idempotency key, template)
  recorded_at  timestamptz NOT NULL
);
-- "the latest messages of this academy": the inbox list and the per-academy cap.
CREATE INDEX test_outbox_tenant_idx ON test_outbox (tenant_id, recorded_at DESC);
-- "the SMS this number got": the lookup a test types an OTP from.
CREATE INDEX test_outbox_recipient_idx ON test_outbox (tenant_id, recipient, recorded_at DESC);
ALTER TABLE test_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY test_outbox_tenant_isolation ON test_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY test_outbox_migration_bypass ON test_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
