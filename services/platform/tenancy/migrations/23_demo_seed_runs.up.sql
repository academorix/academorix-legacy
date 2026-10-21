-- Demo-world runs (tenancy/demo-run-store.ts): status, result and the single-flight lock.
-- In the database, not the cache: Encore Cloud's cache is in-memory per instance, so an instance
-- restart mid-seed erased the run (status 404) and a second instance never saw the lock.
-- Global by design: operator tooling, no tenant data (ids, counts, short error text only).
CREATE TABLE demo_seed_runs (
  run_id       uuid PRIMARY KEY,
  mode         text NOT NULL CHECK (mode IN ('seed', 'reset', 'review')),
  status       text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  requested_at timestamptz NOT NULL,
  started_at   timestamptz,
  finished_at  timestamptz,
  result       jsonb,
  error        text
);

-- One run in flight at a time, enforced by the database.
CREATE UNIQUE INDEX demo_seed_runs_one_active ON demo_seed_runs ((true))
  WHERE status IN ('queued', 'running');
