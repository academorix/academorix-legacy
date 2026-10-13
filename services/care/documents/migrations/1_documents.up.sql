-- documents: the review queue over people's document records (a read model fed by
-- people.document-changed — people owns the record, verify and reject), file slots on those
-- records (ids in the files service), expiry reminders, the versioned template library and
-- e-signature requests with immutable signature records (signer, time, document hash).
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db
-- tenantTableSql). `known_tenants` is global by design (ids only; the reminder cron walks it).

CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE doc_records (
  id                uuid PRIMARY KEY,                -- doc_… (people's id)
  tenant_id         uuid NOT NULL,
  scope_path        text NOT NULL,
  athlete_id        uuid NOT NULL,
  athlete_name      text NOT NULL,                   -- PII
  type              text NOT NULL,
  label             text NULL,
  expires_on        text NULL,
  state             text NOT NULL,                   -- pending | verified | rejected
  uploaded_by_name  text NOT NULL,
  uploaded_at       timestamptz NOT NULL,
  rejection         jsonb NULL,                      -- { rejectedBy, rejectedByName, rejectedAt, reason }
  file_id           uuid NULL,                       -- fil_… in the files service
  reminders_sent    jsonb NOT NULL DEFAULT '[]',     -- 30 / 14 / 7 / 0 thresholds already sent
  updated_at        timestamptz NOT NULL
);
CREATE INDEX doc_records_athlete_idx ON doc_records (athlete_id);
CREATE INDEX IF NOT EXISTS doc_records_tenant_idx ON doc_records (tenant_id);
ALTER TABLE doc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE doc_records FORCE ROW LEVEL SECURITY;
CREATE POLICY doc_records_tenant_isolation ON doc_records
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY doc_records_migration_bypass ON doc_records
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE templates (
  id               uuid PRIMARY KEY,                 -- dtp_…
  tenant_id        uuid NOT NULL,
  kind             text NOT NULL,                    -- waiver | consent | policy | medical
  status           text NOT NULL,                    -- active | archived
  current_version  int NOT NULL,
  updated_by       uuid NOT NULL,
  updated_by_name  text NOT NULL,
  updated_at       timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS templates_tenant_idx ON templates (tenant_id);
ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates FORCE ROW LEVEL SECURITY;
CREATE POLICY templates_tenant_isolation ON templates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY templates_migration_bypass ON templates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE template_versions (
  template_id                uuid NOT NULL,
  version                    int NOT NULL,
  tenant_id                  uuid NOT NULL,
  title                      text NOT NULL,
  body                       text NOT NULL,          -- the exact text a signature binds to
  valid_for_months           int NULL,
  required_for_registration  boolean NOT NULL,
  created_by                 uuid NOT NULL,
  created_at                 timestamptz NOT NULL,
  PRIMARY KEY (template_id, version)
);
CREATE INDEX IF NOT EXISTS template_versions_tenant_idx ON template_versions (tenant_id);
ALTER TABLE template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY template_versions_tenant_isolation ON template_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY template_versions_migration_bypass ON template_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION template_versions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'template_versions is append-only'; END $$;
CREATE TRIGGER template_versions_no_update BEFORE UPDATE OR DELETE ON template_versions FOR EACH ROW EXECUTE FUNCTION template_versions_append_only();
CREATE TRIGGER template_versions_no_truncate BEFORE TRUNCATE ON template_versions FOR EACH STATEMENT EXECUTE FUNCTION template_versions_append_only();

CREATE TABLE signature_requests (
  id                 uuid PRIMARY KEY,               -- sgr_…
  tenant_id          uuid NOT NULL,
  template_id        uuid NOT NULL,
  template_version   int NOT NULL,
  athlete_id         uuid NOT NULL,
  athlete_name       text NOT NULL,
  signer_user_ids    text[] NOT NULL DEFAULT '{}',
  status             text NOT NULL,                  -- pending | signed | declined | cancelled
  requested_by       uuid NOT NULL,
  requested_by_name  text NOT NULL,
  requested_at       timestamptz NOT NULL,
  due_on             text NULL,
  decline_reason     text NULL,
  valid_until        text NULL,
  updated_at         timestamptz NOT NULL
);
CREATE INDEX signature_requests_athlete_idx ON signature_requests (athlete_id);
CREATE INDEX IF NOT EXISTS signature_requests_tenant_idx ON signature_requests (tenant_id);
ALTER TABLE signature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE signature_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY signature_requests_tenant_isolation ON signature_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY signature_requests_migration_bypass ON signature_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE signatures (
  request_id      uuid PRIMARY KEY,                  -- sgr_… (one signature completes a request)
  tenant_id       uuid NOT NULL,
  signer_user_id  uuid NOT NULL,
  signer_name     text NOT NULL,                     -- PII
  typed_name      text NOT NULL,                     -- PII
  drawn_svg_path  text NOT NULL,                     -- the drawn signature (biometric-ish; PII)
  signed_at       timestamptz NOT NULL,
  document_hash   text NOT NULL,                     -- SHA-256 of signingCanonical(...)
  device_hash     text NULL,                         -- SHA-256 of the device hint, never the raw hint
  file_id         uuid NULL                          -- the rendered signed PDF, once rendering exists
);
CREATE INDEX IF NOT EXISTS signatures_tenant_idx ON signatures (tenant_id);
ALTER TABLE signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE signatures FORCE ROW LEVEL SECURITY;
CREATE POLICY signatures_tenant_isolation ON signatures
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY signatures_migration_bypass ON signatures
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION signatures_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'signatures is append-only'; END $$;
CREATE TRIGGER signatures_no_update BEFORE UPDATE OR DELETE ON signatures FOR EACH ROW EXECUTE FUNCTION signatures_append_only();
CREATE TRIGGER signatures_no_truncate BEFORE TRUNCATE ON signatures FOR EACH STATEMENT EXECUTE FUNCTION signatures_append_only();
