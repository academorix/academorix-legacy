# video-analysis — agent notes

Phase 5a of the video plan (ADR 0041, plan ai-full-scope §9 and §18). Read the ADR, ADR 0042 and
`docs/policies/dpia-video-analysis.md` (DRAFT) before changing anything here.

- **Behind flags, off everywhere.** `video.analysis` (tenant): off → every endpoint is `not_found`
  and no workflow starts. `video.analysis.runner` (global text): only `"fake"` runs; `runnerFor`
  refuses `"batch"` (the stub) and anything else before a job is created. Keep both off / fake until
  the owner signs the video DPIA and the detector licence (ADR 0042).
- **No real provider.** `runner.ts`: `LocalFakeRunner` (the shared fixture result) is the only runner
  that runs; `BatchRunner` throws "not configured until the video DPIA is signed". Storage is the
  files service's local fake (`platform/files/video-storage.ts`). A real runner or bucket reads its
  credentials through `readAppSecret` only.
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
| Job record (stage, runner, attempts, GPU seconds, credits, error code) | `video_jobs` | internal | the team's coaches | no frames, no logs with content |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only |
