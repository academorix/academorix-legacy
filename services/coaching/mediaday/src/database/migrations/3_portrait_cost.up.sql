-- Media day on the shared AI credit ledger (MD-8), the follow-up: a sweep for unmetered portraits.
-- The provider's reported cost (whole micro-US$) is kept on the job when it settles `succeeded`, so
-- a portrait whose charge could not be written at the time (the AI ledger was away) is charged
-- later at the same real cost: `status = 'succeeded' AND credits IS NULL AND cost_micros IS NOT NULL`.
-- A number only: no photo, name or provider text. Tenant isolation: unchanged (migration 1's policy).

ALTER TABLE portrait_jobs ADD COLUMN cost_micros integer NULL;
ALTER TABLE portrait_jobs
  ADD CONSTRAINT portrait_jobs_cost_chk
    CHECK (cost_micros IS NULL OR (cost_micros >= 0 AND status = 'succeeded'));

-- The sweep reads across academies, so it goes through one function, like the claim (migration 1):
-- tenant id, job id, the requester and the cost of the oldest unmetered jobs from the last 7 days
-- (older than 5 minutes: the worker meters right after settling). The bypass is transaction-local
-- and turned off before the function returns.
CREATE OR REPLACE FUNCTION mediaday_unmetered_jobs(max_rows integer)
RETURNS TABLE (out_tenant uuid, out_job uuid, out_requested_by uuid, out_provider text, out_cost integer)
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  RETURN QUERY
    SELECT j.tenant_id, j.id, j.requested_by, j.provider, j.cost_micros
      FROM portrait_jobs j
     WHERE j.status = 'succeeded' AND j.credits IS NULL AND j.cost_micros IS NOT NULL
       AND j.finished_at < now() - interval '5 minutes'
       AND j.finished_at > now() - interval '7 days'
     ORDER BY j.finished_at
     LIMIT GREATEST(1, LEAST(max_rows, 50));
  PERFORM set_config('app.bypass_rls', '', true);
END $$;
