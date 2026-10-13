-- Integration wiring (agent-wiring, 2026-09-29).

-- One row per report digest e-mail (reports.report-digest-requested), so a redelivered event
-- never mails twice. No report content is stored — only the outcome.
CREATE TABLE digest_sends (
  tenant_id    uuid NOT NULL,
  dedupe_key   text NOT NULL,
  recipient_user_id uuid NOT NULL,
  status       text NOT NULL,                    -- pending | sent | skipped | failed | bounced
  provider_ref text NULL,
  error        text NULL,
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, dedupe_key)
);
ALTER TABLE digest_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_sends FORCE ROW LEVEL SECURITY;
CREATE POLICY digest_sends_tenant_isolation ON digest_sends
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY digest_sends_migration_bypass ON digest_sends
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
