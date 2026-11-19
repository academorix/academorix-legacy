-- mediaday: AI studio portraits of athletes (Media day, ACA-1068 row MD-1).
-- Both tables are tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass).
-- No image bytes and no prompt text are ever stored: files are platform/files ids (private slots
-- `portrait_reference`, `portrait_kit`, `portrait_result`, owner = the athlete); the method is a
-- product-owned code constant (`PORTRAIT_METHOD`), kept here only as its id.
--
--   portrait_jobs    one job: reference photo + kit photos in, a portrait file out
--   portrait_events  append-only trail of the job's status changes (no update, no delete)

CREATE TABLE portrait_jobs (
  id                 uuid PRIMARY KEY,              -- mdp_…
  tenant_id          uuid NOT NULL,
  athlete_id         uuid NOT NULL,                 -- ath_… (people; no cross-service FK)
  requested_by       uuid NULL,                     -- usr_…; cleared when the account is erased
  status             text NOT NULL DEFAULT 'queued',
  provider           text NOT NULL DEFAULT 'fake',
  method             text NOT NULL,                 -- the product's method id, e.g. studio-v1
  reference_file_id  uuid NOT NULL,                 -- fil_… (portrait_reference)
  kit_file_ids       text[] NOT NULL,               -- fil_… ids (portrait_kit), 1 to 6
  result_file_id     uuid NULL,                     -- fil_… (portrait_result)
  provider_ref       text NULL,                     -- the provider's own handle, kept so a withdrawal can delete its copy
  failure_code       text NULL,                     -- a closed word, never the provider's error text
  attempts           integer NOT NULL DEFAULT 0,
  retry_after        timestamptz NULL,              -- a retry waits until this instant (backoff)
  created_at         timestamptz NOT NULL,
  started_at         timestamptz NULL,
  finished_at        timestamptz NULL,
  updated_at         timestamptz NOT NULL,
  version            integer NOT NULL DEFAULT 1,
  CONSTRAINT portrait_jobs_status_chk
    CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  CONSTRAINT portrait_jobs_kit_chk CHECK (cardinality(kit_file_ids) BETWEEN 1 AND 6),
  CONSTRAINT portrait_jobs_attempts_chk CHECK (attempts >= 0),
  CONSTRAINT portrait_jobs_result_chk CHECK (status <> 'succeeded' OR result_file_id IS NOT NULL),
  CONSTRAINT portrait_jobs_failure_chk CHECK (
    failure_code IS NULL
    OR failure_code IN ('provider_failed','result_unusable','files_missing','timeout')
  )
);
CREATE INDEX portrait_jobs_tenant_idx ON portrait_jobs (tenant_id);
CREATE INDEX portrait_jobs_tenant_created_idx ON portrait_jobs (tenant_id, created_at DESC, id DESC);
CREATE INDEX portrait_jobs_tenant_athlete_idx ON portrait_jobs (tenant_id, athlete_id, created_at DESC);
CREATE INDEX portrait_jobs_queue_idx ON portrait_jobs (created_at) WHERE status IN ('queued','running');
-- An athlete has at most ONE live job: two requests racing can't both queue.
CREATE UNIQUE INDEX portrait_jobs_live_uq
  ON portrait_jobs (tenant_id, athlete_id) WHERE status IN ('queued','running');

-- Append-only: the app has no update or delete endpoint (a job's rows go with the job).
CREATE TABLE portrait_events (
  id           uuid PRIMARY KEY,                    -- mde_…
  tenant_id    uuid NOT NULL,
  job_id       uuid NOT NULL REFERENCES portrait_jobs (id) ON DELETE CASCADE,
  from_status  text NULL,                           -- null for the first event of a job
  to_status    text NOT NULL,
  at           timestamptz NOT NULL,
  actor_id     uuid NULL,                           -- usr_…; null for the worker; cleared on erasure
  CONSTRAINT portrait_events_to_chk
    CHECK (to_status IN ('queued','running','succeeded','failed','cancelled')),
  CONSTRAINT portrait_events_from_chk
    CHECK (from_status IS NULL OR from_status IN ('queued','running','succeeded','failed','cancelled'))
);
CREATE INDEX portrait_events_tenant_idx ON portrait_events (tenant_id);
CREATE INDEX portrait_events_tenant_job_idx ON portrait_events (tenant_id, job_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['portrait_jobs', 'portrait_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;

-- mediaday: which academies hold records about one account (member account erasure), same pattern
-- as workforce's: one function reads under the bypass policy for this single statement, returns
-- tenant ids ONLY, and turns the bypass off before it returns. `SET search_path` is pinned.
CREATE OR REPLACE FUNCTION mediaday_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM portrait_jobs WHERE requested_by = uid
    UNION SELECT tenant_id FROM portrait_events WHERE actor_id = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- mediaday: the worker's claim. One call takes ONE job across academies, `FOR UPDATE SKIP LOCKED`,
-- so overlapping runs never take the same job, and answers its tenant id and job id ONLY (the
-- worker then enters the academy under its own RLS context). A queued job waits while its
-- `retry_after` (the backoff set when an attempt failed) is in the future. A job left `running`
-- for 15 minutes (a dead worker) is put back (`running -> queued`, as the domain table has it) and
-- taken again; the worker fails it for good (`timeout`) when that was its last attempt, so every
-- terminal change is the worker's and its photos are released there.
-- The bypass is transaction-local and turned off before the function returns; application code
-- never sets `app.bypass_rls`.
CREATE OR REPLACE FUNCTION mediaday_claim_job() RETURNS TABLE (out_tenant uuid, out_job uuid)
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  c_id uuid;
  c_tenant uuid;
  c_prior text;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT j.id, j.tenant_id, j.status INTO c_id, c_tenant, c_prior
    FROM portrait_jobs j
   WHERE (j.status = 'queued' AND (j.retry_after IS NULL OR j.retry_after <= now()))
      OR (j.status = 'running' AND j.started_at < now() - interval '15 minutes')
   ORDER BY j.created_at
   LIMIT 1 FOR UPDATE SKIP LOCKED;

  IF c_id IS NOT NULL THEN
    -- A dead worker's job goes back to the queue first, so the trail reads as the domain allows.
    IF c_prior = 'running' THEN
      INSERT INTO portrait_events (id, tenant_id, job_id, from_status, to_status, at, actor_id)
      VALUES (gen_random_uuid(), c_tenant, c_id, 'running', 'queued', now(), NULL);
    END IF;
    UPDATE portrait_jobs j
       SET status = 'running', attempts = j.attempts + 1, started_at = now(), updated_at = now(),
           retry_after = NULL, version = j.version + 1
     WHERE j.id = c_id;
    INSERT INTO portrait_events (id, tenant_id, job_id, from_status, to_status, at, actor_id)
    VALUES (gen_random_uuid(), c_tenant, c_id, 'queued', 'running', now(), NULL);
  END IF;

  PERFORM set_config('app.bypass_rls', '', true);
  IF c_id IS NOT NULL THEN
    RETURN QUERY SELECT c_tenant, c_id;
  END IF;
END $$;
