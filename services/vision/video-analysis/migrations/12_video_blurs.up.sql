-- video-analysis: the Doha face-blur pass before any GPU job (ADR 0073 phase B; owner ruling
-- 28 Nov 2026). A GPU job outside Doha may read ONLY a face-blurred copy of the video, made by a
-- CPU job in Doha (kind `blur`) from the original, which never leaves Doha. A GPU job is refused
-- at its signed start unless its blur succeeded, is of the current blur version, is for the very
-- file the job reads and has not expired (blur-rules.ts `gpuBlurRefusal`).
--
-- video_blurs: one blur pass of one stored file.
--   owner_id         the file slot's owner, as its public id (vmt_ | vts_ | ska_); never a person
--   file_id          file_… the original the pass read (the files service's slot)
--   blur_version     the blur parameters' version (blur-rules.ts BLUR_VERSION)
--   params_sha256    SHA-256 of the canonical JSON of those parameters, as the worker checked them
--   status           queued | running | succeeded | failed
--   job_id           vjb_… the Doha CPU job (kind `blur`) that makes the copy
--   job_attempt      the attempt of that job whose output is the copy (its outputs are per attempt;
--                    the files service builds the object key from the job's ids, never stored here)
--   size_bytes       the blurred copy's size, as the worker reported it
--   sha256           the blurred copy's SHA-256, as the worker reported it
--   duration_ms      the length of the blurred copy
--   regions_blurred  how many head regions the pass blurred (a count, never a position or a box)
--   error_code       a stable code when the pass failed
--   expires_at       when the copy stops being usable (before the bucket's 2-day lifecycle on
--                    derived/ removes it); a GPU job may not start on an expired copy
--   deleted_at       when the copy was removed (expiry sweep, the match or the academy deleted)
-- No URL, frame, image, face or video in any column (migrations.test.ts checks names and types).
--
-- video_jobs gains the GPU job's link to its blur and the consent it ran under:
--   blur_id          vbl_… the blur this GPU job reads (NULL for every other job)
--   blur_version     the blur version it was started with (the per-job log)
--   consent_record   the consent read server-side at job start (ids and codes only; V3)
--   consent_read_at  when that consent was read

ALTER TABLE video_jobs DROP CONSTRAINT video_jobs_kind_chk;
ALTER TABLE video_jobs DROP CONSTRAINT video_jobs_kind_match_chk;
ALTER TABLE video_jobs
  ADD CONSTRAINT video_jobs_kind_chk
    CHECK (kind IN ('match', 'highlights', 'skills', 'trial_analysis', 'trial_clips', 'blur')),
  -- A match job and a highlight cut keep their match; a blur may be of a match's video or not;
  -- the other kinds have none.
  ADD CONSTRAINT video_jobs_kind_match_chk
    CHECK (kind = 'blur' OR (kind IN ('match', 'highlights')) = (match_id IS NOT NULL));

ALTER TABLE video_jobs
  ADD COLUMN blur_id          uuid        NULL,
  ADD COLUMN blur_version     text        NULL,
  ADD COLUMN consent_record   jsonb       NULL,
  ADD COLUMN consent_read_at  timestamptz NULL;

CREATE TABLE video_blurs (
  id               uuid PRIMARY KEY,                 -- vbl_…
  tenant_id        uuid NOT NULL,
  owner_id         text NOT NULL,                    -- vmt_ | vts_ | ska_ the file slot's owner
  file_id          uuid NOT NULL,                    -- file_… the original
  blur_version     text NOT NULL,
  params_sha256    text NOT NULL,
  status           text NOT NULL,
  job_id           uuid NULL,                        -- vjb_… the Doha CPU blur job
  job_attempt      integer NULL,
  size_bytes       bigint NULL,
  sha256           text NULL,
  duration_ms      integer NULL,
  regions_blurred  integer NULL,
  error_code       text NULL,
  created_by       uuid NULL,                        -- usr_… who started the GPU work
  created_at       timestamptz NOT NULL,
  finished_at      timestamptz NULL,
  expires_at       timestamptz NULL,
  deleted_at       timestamptz NULL,
  CONSTRAINT video_blurs_status_chk CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  CONSTRAINT video_blurs_params_chk CHECK (params_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT video_blurs_sha_chk CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT video_blurs_counts_chk CHECK (
    (size_bytes IS NULL OR size_bytes >= 0) AND (duration_ms IS NULL OR duration_ms >= 0)
    AND (regions_blurred IS NULL OR regions_blurred >= 0)
    AND (job_attempt IS NULL OR job_attempt >= 1)),
  -- A succeeded blur names the attempt whose output is the copy, and when it stops being usable.
  CONSTRAINT video_blurs_succeeded_chk CHECK (
    status <> 'succeeded' OR (job_id IS NOT NULL AND job_attempt IS NOT NULL AND expires_at IS NOT NULL))
);
-- A GPU job finds a usable blur of its file (the newest first).
CREATE INDEX video_blurs_file_idx ON video_blurs (tenant_id, file_id, blur_version, created_at DESC)
  WHERE deleted_at IS NULL;
-- The expiry sweep visits copies still in the bucket.
CREATE INDEX video_blurs_expiry_idx ON video_blurs (tenant_id, expires_at)
  WHERE deleted_at IS NULL AND expires_at IS NOT NULL;
-- The held GPU jobs of a blur (released when it succeeds, failed when it fails).
CREATE INDEX video_jobs_blur_idx ON video_jobs (tenant_id, blur_id) WHERE blur_id IS NOT NULL;
-- The poll and the sweep visit GPU jobs too (migration 11 named the CPU job only).
CREATE INDEX video_jobs_cloudrun_gpu_open_idx ON video_jobs (tenant_id, deadline_at)
  WHERE runner = 'cloudrun-gpu' AND status IN ('queued', 'running');

ALTER TABLE video_blurs ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_blurs FORCE ROW LEVEL SECURITY;
CREATE POLICY video_blurs_tenant_isolation ON video_blurs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_blurs_migration_bypass ON video_blurs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
