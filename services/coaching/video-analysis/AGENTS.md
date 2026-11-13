# video-analysis — agent notes

Phase 5a of the video plan (ADR 0041, plan ai-full-scope §9 and §18). Read the ADR, ADR 0042 and
`docs/policies/dpia-video-analysis.md` (DRAFT) before changing anything here.

- **Behind flags, off everywhere.** `video.analysis` (tenant): off → every endpoint is `not_found`
  and no workflow starts. `video.analysis.runner` (global text): only `"fake"` runs; `runnerFor`
  refuses `"batch"` (the stub) and anything else before a job is created. Keep both off / fake until
  the owner signs the video DPIA and the detector licence (ADR 0042).
- **No outside provider.** `runner.ts`: `LocalFakeRunner` (the shared fixture result, the default);
  `LocalWorkerRunner` ("rfdetr") runs `workers/video-analysis` as a subprocess of
  `~/.cache/academorix/video-venv` with the weights under `~/.cache/academorix/video-models/` — local
  and test environments only, refused on any cloud or without the venv / weights, nothing leaves the
  machine; `BatchRunner` throws "not configured until the video DPIA is signed".
- **Calibration and player stats have their own flags** (`video.analysis.calibration`,
  `video.analysis.playerStats`, tenant, off everywhere). Calibration off: its endpoints are
  not_found and the job spec has none (numbers stay below the family threshold). Stats off:
  `ingestResult` drops minutes, involvements and heat maps; reads and approval hide stored ones.
- **Coach Studio moments have their own flag** (`video.studioMoment`, tenant, off everywhere; AI
  scope wave 2). Off: the job spec asks for no `paths`, a result's paths are dropped at ingest, and
  `GET /video/matches/:id/moment` / `POST /video/matches/:id/moment/board` are not_found. On: the
  board is created through `studio.saveStudioBoard` AS THE CALLER (never write Studio's tables);
  the preview names an athlete only for a coach-confirmed track of our roster with a current video
  consent, re-read on every call; the board (a copy a later withdrawal can't reach) names nobody:
  shirt numbers only, no athlete id; opponents are never named. No model is involved (`moment.ts`,
  the mapping is the domain's `videoMomentBoard`).
- **"Ask about this match" reads here** (`ask.ts`, `POST /internal/video/match-events`, behind
  `ai.video.ask` + `video.analysis`): the event list and stats of the fixture's match for the
  team's coach only; a track carries an athlete only when confirmed and video-consented. Never
  add frames, positions history or anything special-category to that read; the assistant applies
  AI consent, the region rule and the platform/ai gate.
- **The worker gets numbers only**: pitch, thresholds (`sportVideo`), the calibration resolved to
  metres, the squad's shirt numbers and our side. Never an athlete id, a name or a URL. Storage is the
  files service's local fake (`platform/files/video-storage.ts`). A real runner or bucket reads its
  credentials through `readAppSecret` only.
- **No faces, no frames.** Identity is a shirt number read by OCR plus a coach's confirmation. No
  face recognition, crops, embeddings or images anywhere; the result schema (`VideoResultV1`) is
  strict, so a result with any extra field is refused (`invalid_result`). No video or frame in the
  database (migrations.test.ts checks the columns).
- **Consent decides who exists.** Only an athlete with `safety.videoConsents` (guardian's
  `video_analysis` + `video` yes; an adult's own `video_analysis` yes) can be suggested, assigned or
  shown — re-checked at assignment, approval and every family read. Everyone else stays an
  unidentified track with no numbers. `safety.consent-changed` (a withdrawal) unlinks the tracks
  (linked or suggested), deletes their metrics, heat maps and position paths, detaches their
  events, clears their shirt numbers and has development forget the video readings.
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
| Tracked identities (track id, team side, shirt number, average position, the linked athlete id) | `video_track_identities` | pii | the team's coaches; the athlete's guardians / the adult athlete see only their own child's numbers | only video-consented athletes are linked or suggested; a withdrawal unlinks and clears the shirt number; no face data |
| Events (kind, time, track, pitch position, confidence) | `video_events` | internal | the team's coaches | track ids only, no athlete id |
| Per-player metrics (metric, value, confidence, athlete id while linked) | `video_player_metrics` | pii | coaches; families after approval, own child, confident numbers only | deleted for an athlete whose consent is withdrawn; never sent to a model unless `ai.video.summaries` and the child's AI consent allow it |
| Job record (stage, runner, attempts, GPU seconds, credits, error code) | `video_jobs` | internal | the team's coaches | no frames, no logs with content |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only |
| Heat maps (track id, grid of per-mille shares of time; migration 30) | `video_track_heatmaps` | pii (while the track is linked) | the team's coaches (`video.analysis.playerStats` on) | positions only, never an image; deleted with the match and on the linked (or suggested) athlete's consent withdrawal; dropped at ingest while the flag is off |
| Sampled positions (track id or "ball", step, flat x / y metres with nulls; migration 31) | `video_track_paths` | internal | the team's coach through the moment endpoints (`video.studioMoment` on) | no athlete id, never an image; deleted with the match and, for a track, on its linked (or suggested) athlete's consent withdrawal; replaced on re-analysis; dropped at ingest while the flag is off |
| Venue calibrations (venue name, sport, landmark keys with u / v shares of the frame, pitch size, who set it; migration 30) | `video_venue_calibrations` | internal | the academy's coaches of that venue's fixtures | never a frame; set by a coach in their own browser; replaced on re-marking |
