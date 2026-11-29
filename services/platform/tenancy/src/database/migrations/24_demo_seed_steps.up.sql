-- A demo-world run as a chain of short steps (tenancy/demo-ops.ts): one Pub/Sub message per step,
-- so no request outlives Cloud Run's patience. Progress per step, and a heartbeat instead of the
-- 30-minute stale rule: a run is stale only when no step started or ended for 10 minutes.
--   current_step  the step last begun (a redelivery of it is a no-op)
--   steps_done    names of the finished steps, in order
--   steps_total   how many steps the run has
--   heartbeat_at  every step start and end
--   state         what later steps need (academy ids, demo people's user ids, step details).
--                 Demo-world people only (fake @example.com / demo accounts); never returned.
ALTER TABLE demo_seed_runs
  ADD COLUMN current_step text,
  ADD COLUMN steps_done   jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN steps_total  integer,
  ADD COLUMN heartbeat_at timestamptz,
  ADD COLUMN state        jsonb;
