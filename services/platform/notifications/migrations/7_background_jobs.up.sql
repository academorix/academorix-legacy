-- Background jobs (rows 20.3 / 20.14): long work a member started — sample data, imports, exports,
-- bulk sends — and its progress. The notification centre shows the member's running jobs in a
-- "Running" group, then a done / failed notification (category account, kind job_finished /
-- job_failed). A label and counts only: no record content, no recipient data.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql). Read by the member who started the job only (code-enforced).
CREATE TABLE background_jobs (
  id              uuid PRIMARY KEY,                 -- bgj_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                    -- usr_… who started it
  kind            text NOT NULL,                    -- sample_data | import | export | bulk_send
  label           text NOT NULL,
  status          text NOT NULL,                    -- running | done | failed
  done            integer NOT NULL,
  total           integer NULL,                     -- NULL = indeterminate
  link            text NULL,                        -- console path opened when it finishes
  error           text NULL,                        -- the failure reason (no data)
  started_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  finished_at     timestamptz NULL
);
CREATE INDEX background_jobs_user_idx ON background_jobs (tenant_id, user_id, started_at DESC);

-- background_jobs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS background_jobs_tenant_idx ON background_jobs (tenant_id);
ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY background_jobs_tenant_isolation ON background_jobs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY background_jobs_migration_bypass ON background_jobs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
