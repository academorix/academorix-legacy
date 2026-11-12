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
- **Player highlight reels** (`highlights*.ts`, `highlight-*.ts`, migration `30_highlights`; flag
  `video.highlights`, off everywhere, on top of `video.analysis`; DPIA §12). Rules: cut only after
  `approveMatch`, only while the raw video is kept, only for a coach-confirmed, video-consented
  player of our side; the clip step gets windows + `keepTrackIds` (never an athlete id) and blurs
  everyone else; `checkHighlightResult` refuses a result that left anyone visible who was not kept
  (nothing stored). A coach approves each reel with a single-use token (`highlight-cache.ts`,
  `getAndDelete`, bound to coach + reel + version) and the status moves only from
  `pending_approval`. Families read their own child's approved reel; consent of the featured child
  and everyone visible is re-checked on approval and every read; playback is a 5-minute signed link
  through `files.ownedFileUrl` (the generic download refuses highlight slots). A `video` /
  `video_analysis` withdrawal deletes every reel the athlete is in (`video-highlights-consent`); the
  `video-highlights-retention` cron deletes approved reels at the season's end. Only
  `LocalFakeClipRunner` runs; `BatchClipRunner` refuses until the DPIA is signed. Notifications
  name no child.
- **Trial-day assessment** (`trial-day*.ts`, `trial-entities.ts`, `trial-wire.ts`, migration
  `31_trial_day`; flag `video.trialDay`, off everywhere, on top of `video.analysis`; DPIA §13). Who:
  `registrations.review` at the trial's team, answered by people (`people.trialVideoContext` as the
  caller); everyone else `not_found`. A trialist is linked, measured or clipped only with a valid video
  consent on the trial registration (people's `consentValid`), re-checked at link, cut, read and play.
  Each trialist's clip keeps only their track (`trialKeepTracks`); `checkHighlightResult` refuses
  anything else. Clips are `trial_clip` file slots owned by the assessment. Retention: raw video 30
  days; `video-trial-retention` deletes a trialist's clips, stats and link at the trial's purge date
  (`trialVideoPurgeAt` with the academy's `video_trial_settings` days, default 30); the
  `video-trial-consent` subscription does it at once on `people.trial-video-consent-changed`. No names
  are stored here; no Claude step.

## PII

| Data | Table | Class | Who | Notes |
| --- | --- | --- | --- | --- |
| Match video reference (file id + private object key, never a URL) | `video_matches` | internal | the team's coaches | the raw video itself is a `match_video` file slot (platform/files), never downloadable, purged after 30 days |
| Tracked identities (track id, team side, shirt number, average position, the linked athlete id) | `video_track_identities` | pii | the team's coaches; the athlete's guardians / the adult athlete see only their own child's numbers | only video-consented athletes are linked or suggested; a withdrawal unlinks; no face data |
| Events (kind, time, track, pitch position, confidence) | `video_events` | internal | the team's coaches | track ids only, no athlete id |
| Per-player metrics (metric, value, confidence, athlete id while linked) | `video_player_metrics` | pii | coaches; families after approval, own child, confident numbers only | deleted for an athlete whose consent is withdrawn; never sent to a model unless `ai.video.summaries` and the child's AI consent allow it |
| Job record (stage, runner, attempts, GPU seconds, credits, error code) | `video_jobs` | internal | the team's coaches | no frames, no logs with content |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only |
| Highlight reels (featured athlete id, confirmed track, status, reel file id, clip count, length, blur count, retention date) | `video_highlight_reels` | pii | the team's coaches; after approval the featured child's guardians / the adult athlete | deleted at the season's end, on rejection (files), on any featured / visible athlete's consent withdrawal, and with the match |
| Highlight clips (window, kind, clip file id, blur counts) | `video_highlight_clips` | internal | as the reel | the files are private `highlight_clip` slots; no frame, face or URL stored |
| Who is in a reel (athlete id, featured / visible) | `video_highlight_people` | pii | the team's coaches; families see a count of others visible, never who | drives the consent re-check and the withdrawal |
| Trial session video (slot id, team, raw video file id + private object key, status, moments) | `video_trial_sessions` | internal | `registrations.review` staff at the trial's team | raw video purged 30 days after upload; a session with no video and nobody linked is deleted |
| Trial tracks (track id, bib number, the linked trial candidate id) | `video_trial_tracks` | pii | as above | only a consented trialist is linked; a withdrawal or the retention unlinks |
| Trial metrics (track, metric, value, confidence) | `video_trial_metrics` | pii (once linked) | as above; shown for consented, linked trialists only, confident numbers only | the linked track's metrics are deleted with the trialist |
| Trialist assessments + clips (candidate id, track, purge date, clip windows, blur counts, `trial_clip` file ids) | `video_trial_assessments`, `video_trial_clips` | pii | as above | deleted with their files at the trial's retention date or at once on refusal / withdrawal |
| Trial video retention (days) | `video_trial_settings` | internal | owners / admins edit; reviewers read | default 30, 1–90 |
