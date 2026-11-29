-- Media day on the shared AI credit ledger (owner decision MD-8, ADR 0038).
-- A succeeded portrait is charged in AI credits at the provider's real cost, as one ai_usage row
-- tagged `mediaday.portrait` (services/platform/ai, `ai.meterPortrait`); this service keeps no
-- price and no pool. `credits` records what the job was charged: NULL until it was metered (and
-- for every job that did not succeed: a failed attempt is never charged), so an unmetered job is
-- found by `status = 'succeeded' AND credits IS NULL`. A count only: no cost, no person.
-- Three new closed failure words: the ledger said "paused" (a cap or the allowance is used up),
-- the academy's AI is off, or the ledger could not be reached.
-- Tenant isolation: unchanged (portrait_jobs keeps its RLS ENABLE + FORCE policy from migration 1).

ALTER TABLE portrait_jobs ADD COLUMN credits integer NULL;
ALTER TABLE portrait_jobs
  ADD CONSTRAINT portrait_jobs_credits_chk
    CHECK (credits IS NULL OR (credits >= 1 AND status = 'succeeded'));

ALTER TABLE portrait_jobs DROP CONSTRAINT portrait_jobs_failure_chk;
ALTER TABLE portrait_jobs
  ADD CONSTRAINT portrait_jobs_failure_chk CHECK (
    failure_code IS NULL
    OR failure_code IN (
      'provider_failed','result_unusable','files_missing','timeout',
      'credits_paused','ai_off','credits_unavailable'
    )
  );
