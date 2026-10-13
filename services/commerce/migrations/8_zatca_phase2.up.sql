-- ZATCA Phase 2 (integration): each Saudi entity's EGS credentials and the clearance /
-- reporting queue. Private key + CSID secret are sealed (AES-256-GCM, ZatcaCredentialKey keyring,
-- `<kid>:<blob>`); the certificate is public. Tenant-owned: RLS ENABLE + FORCE.

CREATE TABLE zatca_credentials (
  tenant_id             uuid NOT NULL,
  entity_id             uuid NOT NULL,
  environment           text NOT NULL,             -- fake | sandbox | simulation | production
  private_key           text NOT NULL,             -- sealed PKCS#8 PEM (secp256k1)
  certificate           text NOT NULL,             -- production CSID certificate, base64 DER
  csid_token            text NOT NULL,             -- binarySecurityToken (the certificate, Basic user)
  csid_secret           text NOT NULL,             -- sealed
  compliance_request_id text NOT NULL,
  compliance_checks     jsonb NOT NULL,            -- [{document, status}] from onboarding
  issued_at             timestamptz NOT NULL,
  expires_at            timestamptz NOT NULL,
  onboarded_by          uuid NULL,
  PRIMARY KEY (tenant_id, entity_id)
);
CREATE INDEX IF NOT EXISTS zatca_credentials_tenant_idx ON zatca_credentials (tenant_id);
ALTER TABLE zatca_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE zatca_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY zatca_credentials_tenant_isolation ON zatca_credentials
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY zatca_credentials_migration_bypass ON zatca_credentials
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- One row per signed document (invoice or credit note) to clear (standard) or report (simplified).
CREATE TABLE zatca_submissions (
  tenant_id       uuid NOT NULL,
  document_id     uuid NOT NULL,                   -- inv_… or crn_…
  document_kind   text NOT NULL,                   -- invoice | credit_note
  entity_id       uuid NOT NULL,
  mode            text NOT NULL,                   -- clearance | reporting
  status          text NOT NULL,                   -- pending | cleared | reported | rejected | failed
  invoice_uuid    text NOT NULL,
  invoice_hash    text NOT NULL,
  signed_xml      text NOT NULL,
  cleared_xml     text NULL,
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL,
  messages        jsonb NOT NULL DEFAULT '[]',     -- ZATCA validation codes + messages
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, document_id)
);
CREATE INDEX IF NOT EXISTS zatca_submissions_tenant_idx ON zatca_submissions (tenant_id);
CREATE INDEX IF NOT EXISTS zatca_submissions_due_idx ON zatca_submissions (tenant_id, status, next_attempt_at);
ALTER TABLE zatca_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE zatca_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY zatca_submissions_tenant_isolation ON zatca_submissions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY zatca_submissions_migration_bypass ON zatca_submissions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
