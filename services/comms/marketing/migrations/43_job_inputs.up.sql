-- ACA-2467: a queued background job's input, durable in marketing's own database (`lib/job-inputs.ts`).
-- It lived only in the cache (`marketing/job-input/:tenant/:job`), and an evicted key failed the job
-- with "It waited too long to start". Written when the job is queued, read by the worker
-- (`runQueuedJob`), deleted when the job finishes done; after a failure kept for "Try again" until
-- a retry finishes done, the member discards it, or 24 hours after its last write (it then reads
-- as gone and `marketing-job-inputs-sweep` deletes it hourly through `purge_expired_job_inputs`). Tenant erasure deletes the academy's rows.
--
-- PII: `body` may hold personal data (an import's CSV) and `actor` is the starter's AuthData; never
-- logged, never returned by an endpoint. `job_id` is the notifications job id, or `<job>.checkpoint`
-- for the worker's checkpoint record.
CREATE TABLE job_inputs (
  tenant_id  uuid        NOT NULL,
  job_id     text        NOT NULL,
  op         text        NOT NULL,
  body       text        NOT NULL,
  actor      jsonb       NULL,
  attempt    integer     NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, job_id)
);
CREATE INDEX job_inputs_updated_idx ON job_inputs (updated_at);
ALTER TABLE job_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_inputs FORCE ROW LEVEL SECURITY;
CREATE POLICY job_inputs_tenant_isolation ON job_inputs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY job_inputs_migration_bypass ON job_inputs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The hourly sweep: delete every input older than `max_hours` (all academies) under the bypass
-- policy for this one statement, and answer the count only.
CREATE OR REPLACE FUNCTION purge_expired_job_inputs(max_hours integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  DELETE FROM job_inputs WHERE updated_at < now() - make_interval(hours => max_hours);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN n;
END $$;
