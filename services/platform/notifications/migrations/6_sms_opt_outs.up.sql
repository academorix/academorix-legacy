-- SMS numbers that replied STOP to an academy's number (spec 048 Phase 2, backlog 2.7).
-- Account holders opt out through the marketing consent ledger; a CRM lead has no account, so the
-- only record of "stop texting me" is the number itself. Only the SHA-256 of the number is kept
-- (never the number). A START from the same number removes the row. Checked before every CRM
-- lead SMS, whatever its purpose.
CREATE TABLE sms_opt_outs (
  tenant_id    uuid NOT NULL,
  to_hash      text NOT NULL,                    -- SHA-256 of the E.164 number
  opted_out_at timestamptz NOT NULL,             -- when the STOP arrived
  PRIMARY KEY (tenant_id, to_hash)
);

CREATE INDEX IF NOT EXISTS sms_opt_outs_tenant_idx ON sms_opt_outs (tenant_id);
ALTER TABLE sms_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_opt_outs FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_opt_outs_tenant_isolation ON sms_opt_outs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY sms_opt_outs_migration_bypass ON sms_opt_outs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
