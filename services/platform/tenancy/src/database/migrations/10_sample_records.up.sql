-- Sample data (S.66, spec 045 Req 11): the registry of every record "Start with sample data"
-- created in an academy — public ids only (`scp_…`, `ath_…`, `evt_…`, `pln_…` …), the service
-- that owns each and its kind. "Remove sample data" reads it, every service deletes the rows
-- that reference those ids (services/platform/service-kit/seed/sample-data.ts), then the registry rows go too.
-- No personal data. RLS ENABLE + FORCE, tenant policy + the migration bypass clause.

CREATE TABLE sample_records (
  tenant_id  uuid NOT NULL,
  record_id  text NOT NULL,                       -- public id of the sample record
  service    text NOT NULL,                       -- owning service (tenancy, people, scheduling …)
  kind       text NOT NULL,                       -- branch | team | season | plan | athlete | session
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, record_id)
);

ALTER TABLE sample_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE sample_records FORCE ROW LEVEL SECURITY;
CREATE POLICY sample_records_tenant_isolation ON sample_records
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY sample_records_migration_bypass ON sample_records
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
