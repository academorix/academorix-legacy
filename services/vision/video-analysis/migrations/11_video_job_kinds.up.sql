-- video-analysis: every kind of video work can run as a remote job, and every job is metered in
-- footage minutes (ADR 0073 decisions 13 and 14).
--   kind             match | highlights | skills | trial_analysis | trial_clips: what the worker
--                    does and which loader takes its result (kind-jobs-rules.ts). Every existing
--                    row is a match, and so is a row that names no kind.
--   owner_id         the record the job works for, as its public id: the match (vmt_), the first
--                    reel of a highlight cut (hlr_), the skills attempt (ska_) or the trial session
--                    (vts_). Never an athlete, a name or a URL.
--   match_id         now NULL for the kinds that have no match (skills, trial day); a match job
--                    and a highlight cut always keep theirs (checked below).
--   footage_seconds  the length of the footage the job reads (0 while unknown).
--   footage_minutes  the footage minutes the job is metered for: the catalogue's rule
--                    (`ceil_minute_min10`), for the metered kinds of a runner that costs something;
--                    0 for the fake and for work on footage already metered.
-- No price is stored on a job: the price of a footage minute is a platform setting with no
-- default value (the owner's decision), applied when the operator view is read.

ALTER TABLE video_jobs
  ADD COLUMN kind            text    NOT NULL DEFAULT 'match',
  ADD COLUMN owner_id        text    NULL,
  ADD COLUMN footage_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN footage_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE video_jobs ALTER COLUMN match_id DROP NOT NULL;

ALTER TABLE video_jobs
  ADD CONSTRAINT video_jobs_kind_chk
    CHECK (kind IN ('match', 'highlights', 'skills', 'trial_analysis', 'trial_clips')),
  ADD CONSTRAINT video_jobs_kind_match_chk
    CHECK ((kind IN ('match', 'highlights')) = (match_id IS NOT NULL)),
  ADD CONSTRAINT video_jobs_footage_chk
    CHECK (footage_seconds >= 0 AND footage_minutes >= 0);

-- The loaders find a kind's open job by the record it works for.
CREATE INDEX video_jobs_owner_idx ON video_jobs (tenant_id, kind, owner_id)
  WHERE owner_id IS NOT NULL;

-- The sweep and the poll now visit Cloud Run jobs too (migrations 7 and 8 named batch only).
CREATE INDEX video_jobs_cloudrun_open_idx ON video_jobs (tenant_id, deadline_at)
  WHERE runner = 'cloudrun' AND status IN ('queued', 'running');
CREATE INDEX video_jobs_cloudrun_sweep_idx ON video_jobs (tenant_id, finished_at)
  WHERE runner = 'cloudrun' AND status IN ('succeeded', 'failed') AND outputs_cleared_at IS NULL;
