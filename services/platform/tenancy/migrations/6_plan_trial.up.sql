-- Owner decision 2026-10-03: no Free plan. Every academy starts a 15-day trial with Pro features
-- (no card); after it ends the academy is read-only until a plan is chosen. Nothing is deleted.
--
--   status              trialing | active | read_only (@academorix/domain AcademyPlanStatus).
--                       A `trialing` row whose trial_ends_at has passed is read-only even before
--                       the sweep writes `read_only` back (the clock wins, tenancy/plans.ts).
--   trial_ends_at       when the trial ends (kept after it ends, for the record); null when the
--                       academy never had a trial (sales-provisioned).
--   trial_reminder_day  the last trial-day reminder sent (10 or 14); null = none yet. Keeps the
--                       reminder sweep idempotent.
--
-- RLS: tenant_plans keeps ENABLE + FORCE and its policies from 3_signup; columns only.

ALTER TABLE tenant_plans ADD COLUMN status text NOT NULL DEFAULT 'active';
ALTER TABLE tenant_plans ADD COLUMN trial_ends_at timestamptz NULL;
ALTER TABLE tenant_plans ADD COLUMN trial_reminder_day integer NULL;

-- Backfill: an academy on the retired Free plan gets a fresh 15-day Pro trial counted from this
-- migration, so nobody loses write access on the day pricing changes. Every other plan stays
-- `active` (the column default). Rows are tenant-owned under FORCE RLS, so the backfill uses the
-- dedicated `tenant_plans_migration_bypass` policy clause (3_signup), switched off again after.
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE tenant_plans
   SET plan = 'pro',
       status = 'trialing',
       trial_ends_at = now() + interval '15 days',
       updated_at = now()
 WHERE plan = 'free';
SELECT set_config('app.bypass_rls', '', false);

ALTER TABLE tenant_plans ALTER COLUMN status DROP DEFAULT;
ALTER TABLE tenant_plans ADD CONSTRAINT tenant_plans_status_check
  CHECK (status IN ('trialing', 'active', 'read_only'));
ALTER TABLE tenant_plans ADD CONSTRAINT tenant_plans_plan_check
  CHECK (plan IN ('starter', 'pro', 'business', 'enterprise'));

-- The reminder / expiry sweep finds trials by end date.
CREATE INDEX tenant_plans_trial_idx ON tenant_plans (trial_ends_at) WHERE status = 'trialing';
