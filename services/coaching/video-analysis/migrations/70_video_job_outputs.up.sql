-- video-analysis: AWS Batch job outputs are swept (safety review 2026-11-13). Numbered from 70 so it
-- never collides with the other video lanes' migrations (renumbered at merge).
--   outputs_cleared_at  when every object the job wrote under `<tenant>/video-jobs/<job>/` in the
--                       private bucket was removed. The job's outputs are removed when it settles;
--                       the batch poll removes them again once its last presigned PUT URL has
--                       expired (a late upload), then sets this. NULL = not yet confirmed gone.

ALTER TABLE video_jobs
  ADD COLUMN outputs_cleared_at timestamptz NULL;

-- The sweep visits only settled batch jobs whose outputs aren't confirmed gone.
CREATE INDEX video_jobs_outputs_sweep_idx ON video_jobs (tenant_id, finished_at)
  WHERE runner = 'batch' AND status IN ('succeeded', 'failed') AND outputs_cleared_at IS NULL;
