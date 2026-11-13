# video-analysis — agent notes

Phase 5a of the video plan (ADR 0041, plan ai-full-scope §9 and §18). Read the ADR, ADR 0042 and
`docs/policies/dpia-video-analysis.md` (DRAFT) before changing anything here.

- **Behind flags, off everywhere.** `video.analysis` (tenant): off → every endpoint is `not_found`
  and no workflow starts. `video.analysis.runner` (global text): `"fake"` everywhere; `"batch"` runs
  only where its GPU stack and secret exist (below); anything else is refused before a job is
  created. Switching to `"batch"` is an operator step (`docs/runbooks/video-worker.md`), after the
  owner signs the video DPIA and the detector licence (ADR 0042).
- **Runners.** `runner.ts`: `LocalFakeRunner` (the shared fixture result, the default everywhere)
  and `BatchRunner` (`batch-runner.ts`, ADR 0045): AWS Batch in the GPU stack's region
  (`infra/video-analysis`). "batch" is refused unless the environment has its GPU stack
  (`batch-config.ts`), `VideoWorkerCallbackSecret` (read through `readAppSecret`), an AWS runtime
  identity AND a registered Video Analytics allowance; no static AWS keys exist. The worker gets
  presigned URLs only (`platform/files` `video-job-files.ts`), calls back to
  `POST /video/worker/callback` with HMAC signatures (`worker-auth.ts`: timestamp ±5 min, single-use
  nonce). **No key that can read video goes into the Batch job's environment** (DescribeJobs and
  CloudTrail show it): the job gets an enrol token that signs `start` only, `start` is accepted once
  per Batch attempt while Batch reports it running, and answers that attempt's key. Clip outputs are
  refused until the clips lane brings retention. Whatever a job writes is removed when it settles,
  by the poll's sweep, before its match is deleted, and with the academy. An academy has at most
  two GPU jobs open; credits follow at least the wall time since the accepted start. The
  `video-batch-poll` cron handles timeouts, lost callbacks and the outputs sweep. Tests use
  `FakeBatchClient` via `setBatchRuntimeForTests`.
- **Video Analytics allowance.** Reserved before a job exists, settled on a loaded result, released
  on failure / timeout / deletion, through `allowance.ts`. **Fail closed:** "batch" is refused until
  an allowance is registered (`registerVideoAllowance`; the one-line wiring for the allowances
  lane's `ai.reserveVideo` / `settleVideo` / `releaseVideo` is in that file). The fake runner stays
  unmetered.
- **No faces, no frames.** Identity is a shirt number read by OCR plus a coach's confirmation. No
  face recognition, crops, embeddings or images anywhere; the result schema (`VideoResultV1`) is
  strict, so a result with any extra field is refused (`invalid_result`). No video or frame in the
  database (migrations.test.ts checks the columns).
- **Consent decides who exists.** Only an athlete with `safety.videoConsents` (guardian's
  `video_analysis` + `video` yes; an adult's own `video_analysis` yes) can be suggested, assigned or
  shown — re-checked at assignment, approval and every family read. Everyone else stays an
  unidentified track with no numbers. `safety.consent-changed` (a withdrawal) unlinks the tracks,
  deletes their metrics and has development forget the video readings.
- **People review before families see anything.** Numbers reach development
  (`development.recordVideoMeasurements`) only on `approveMatch`, only for coach-confirmed,
  consented athletes, only at or above `VIDEO_FAMILY_CONFIDENCE` (0.7). Families read through
  `videoSummary` (their own child; an adult athlete themself; under-18 athletes see nothing directly).
- **Retention.** Raw video: 30 days after upload (`video-raw-retention` cron → `files.purgeMatchVideo`).
  Derived numbers: the academy's retention. Deleting a match removes its video and rows; approved
  readings stay in development.
- **Credits.** Each job's GPU seconds are metered once (`ai.meterExternal`, capability
  `video.analysis`, ref = the job id) and shown as credits per match minute.
- Tenant and scope come from the session; the coach check is competition's answer
  (`competition.fixture` as the caller → `canEnterResult`). Never recompute it here.

## PII

| Data | Table | Class | Who | Notes |
| --- | --- | --- | --- | --- |
| Match video reference (file id + private object key, never a URL) | `video_matches` | internal | the team's coaches | the raw video itself is a `match_video` file slot (platform/files), never downloadable, purged after 30 days |
| Tracked identities (track id, team side, shirt number, average position, the linked athlete id) | `video_track_identities` | pii | the team's coaches; the athlete's guardians / the adult athlete see only their own child's numbers | only video-consented athletes are linked or suggested; a withdrawal unlinks; no face data |
| Events (kind, time, track, pitch position, confidence) | `video_events` | internal | the team's coaches | track ids only, no athlete id |
| Per-player metrics (metric, value, confidence, athlete id while linked) | `video_player_metrics` | pii | coaches; families after approval, own child, confident numbers only | deleted for an athlete whose consent is withdrawn; never sent to a model unless `ai.video.summaries` and the child's AI consent allow it |
| Job record (stage, runner, attempts, GPU seconds, credits, error code, AWS job id, deadline, worker spec) | `video_jobs` | internal | the team's coaches | no frames, no logs with content; the worker spec holds sizes, rates and shirt numbers only |
| Squad snapshot of a batch job (athlete ids + shirt numbers) | `video_jobs.roster_snapshot` | pii | the service only (identity suggestions at ingest) | cleared when the job settles; consent re-checked at ingest |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only |
