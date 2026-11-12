-- Background jobs (V2 / V3, on row 20.14): resume after a lost worker, duplicate refusal and
-- exclusive locks. No record content: a service name, counters and opaque keys (hashes).
--   service      the producing Encore service whose worker can resume the job (people, finance …);
--                NULL for work that ran inside a request (nothing can pick it up again)
--   resumable    the producer still keeps the job's input, so a resume / retry can carry on
--   attempts     1 at the start, +1 for each resume or member retry; the worker's progress is
--                fenced by it (an older attempt that wakes up again is told it was superseded)
--   dedupe_key   the same file / filters (a hash) — a second identical job is refused while one runs
--   lock_key     the scope a job of this kind holds exclusively while it runs
-- Tenant isolation: unchanged (RLS ENABLE + FORCE from 7_background_jobs).
ALTER TABLE background_jobs ADD COLUMN service text NULL;
ALTER TABLE background_jobs ADD COLUMN resumable boolean NOT NULL DEFAULT false;
ALTER TABLE background_jobs ADD COLUMN attempts integer NOT NULL DEFAULT 1;
ALTER TABLE background_jobs ADD COLUMN dedupe_key text NULL;
ALTER TABLE background_jobs ADD COLUMN lock_key text NULL;

-- At most one running job per key in an academy (the start also checks under an advisory lock and
-- answers with the running job's id; these indexes are the backstop).
CREATE UNIQUE INDEX background_jobs_running_dedupe_uq ON background_jobs (tenant_id, dedupe_key)
  WHERE status = 'running' AND dedupe_key IS NOT NULL;
CREATE UNIQUE INDEX background_jobs_running_lock_uq ON background_jobs (tenant_id, lock_key)
  WHERE status = 'running' AND lock_key IS NOT NULL;

-- The sweeper's scan: running jobs by last heartbeat.
CREATE INDEX background_jobs_running_idx ON background_jobs (updated_at) WHERE status = 'running';
