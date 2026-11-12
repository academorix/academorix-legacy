-- video-analysis: the AWS Batch runner (ADR 0043). Numbered from 40 so it never collides with the
-- other video lanes' migrations. Adds what a job needs while it runs outside Encore:
--   external_id      the AWS Batch job id (the poll and the timeout terminate by it)
--   started_by       usr_… the coach who started it: the callback and the poll act for this person
--                    (a server-built caller with no grants; tenant from this row, never from input)
--   deadline_at      queue allowance + about 3x the video's length; past it the poll fails the job
--                    and terminates the Batch job
--   worker_spec      the job spec the worker asks for at start (sizes, rates, thresholds, shirt
--                    numbers only: never an athlete id, a name, a URL or a frame)
--   roster_snapshot  the squad's athlete ids and shirt numbers at submit, for identity suggestions
--                    at ingest (consent is re-checked then); cleared when the job settles
-- No URL, frame, image or video in any column (migrations.test.ts checks the names and types).

ALTER TABLE video_jobs
  ADD COLUMN external_id     text NULL,
  ADD COLUMN started_by      uuid NULL,
  ADD COLUMN deadline_at     timestamptz NULL,
  ADD COLUMN worker_spec     jsonb NULL,
  ADD COLUMN roster_snapshot jsonb NULL;

-- The poll visits only jobs still out on Batch.
CREATE INDEX video_jobs_batch_open_idx ON video_jobs (tenant_id, deadline_at)
  WHERE runner = 'batch' AND status IN ('queued', 'running');
