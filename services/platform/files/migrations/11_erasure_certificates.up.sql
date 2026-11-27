-- The certificate of erasure (ACA-854, docs/policies/tenant-erasure.md): one factual PDF per
-- erased academy, in the private `care-files` bucket. Its own table, not `files`: it is made after
-- the academy's erasure, and files' tenant-erasure handler keeps this table (a carve-out kept for
-- the academy's retention.audit.years, then deleted by tenancy's daily sweep). No person data.
CREATE TABLE erasure_certificates (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  object_key  text NOT NULL,
  size_bytes  integer NOT NULL,
  sha256      text NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE UNIQUE INDEX erasure_certificates_tenant_idx ON erasure_certificates (tenant_id);
CREATE UNIQUE INDEX erasure_certificates_object_key_idx ON erasure_certificates (object_key);
ALTER TABLE erasure_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE erasure_certificates FORCE ROW LEVEL SECURITY;
CREATE POLICY erasure_certificates_tenant_isolation ON erasure_certificates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY erasure_certificates_migration_bypass ON erasure_certificates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
