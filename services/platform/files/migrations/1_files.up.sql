-- files: metadata for objects in the private `care-files` bucket (document scans, message
-- attachments, signed-form PDFs, pickup photos). The bytes live only in object storage and are
-- reached through short-lived signed URLs minted per request; this table holds who uploaded
-- what, the declared type / size / SHA-256, the scan state and who else may read it.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db
-- tenantTableSql).

CREATE TABLE files (
  id            uuid PRIMARY KEY,                    -- fil_…
  tenant_id     uuid NOT NULL,
  purpose       text NOT NULL,                       -- document | message | signature | pickup_photo | template
  owner_id      text NULL,                           -- the record it is attached to (doc_…, msg_…, sgr_…)
  name          text NOT NULL,                       -- PII possible (file names)
  mime          text NOT NULL,
  size_bytes    int NOT NULL,
  sha256        text NULL,
  object_key    text NOT NULL,                       -- <tenant uuid>/<file uuid>; never a public URL
  status        text NOT NULL,                       -- pending | scanning | clean | infected
  uploaded_by   uuid NOT NULL,
  readers       text[] NOT NULL DEFAULT '{}',        -- extra readers (public user ids) granted by the owning service
  created_at    timestamptz NOT NULL,
  uploaded_at   timestamptz NULL,
  scanned_at    timestamptz NULL
);
CREATE UNIQUE INDEX files_object_key_idx ON files (object_key);
CREATE INDEX IF NOT EXISTS files_tenant_idx ON files (tenant_id);
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE files FORCE ROW LEVEL SECURITY;
CREATE POLICY files_tenant_isolation ON files
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY files_migration_bypass ON files
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
