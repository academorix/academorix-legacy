-- A demo-world run may now be a TOP-UP (tenancy/demo-topup.ts, lib/seed/top-up.ts): it fills only the
-- services added after the demo world was first loaded, for the academies that exist. It is a
-- run mode like the others, so the run record accepts it. Nothing else about the table changes:
-- global by design, no tenant data (ids, counts, short text).
ALTER TABLE demo_seed_runs DROP CONSTRAINT IF EXISTS demo_seed_runs_mode_check;
ALTER TABLE demo_seed_runs
  ADD CONSTRAINT demo_seed_runs_mode_check CHECK (mode IN ('seed', 'reset', 'review', 'top-up'));
