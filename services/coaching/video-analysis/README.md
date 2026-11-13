# video-analysis

Recorded match analysis, phase 5a (ADR 0041). The coach of a fixture's team starts an analysis,
uploads the recorded match straight to private storage with signed part URLs, the per-match job
runs through the runner seam, the coach confirms who is who (shirt number, never a face) and
approves; confident numbers of video-consented athletes then become metric readings and coach-
approved PlayerCard suggestions in development, and families see their own child's numbers.

Everything is behind `video.analysis` (off everywhere). `video.analysis.runner` is `"fake"`
everywhere; `"rfdetr"` runs the real worker (RF-DETR + ByteTrack + PaddleOCR) as a subprocess on a
developer machine only (refused on any cloud), until the owner signs the video DPIA and ADR 0042.
Venue calibration (`video.analysis.calibration`), player stats (`video.analysis.playerStats`) and
Coach Studio moments (`video.studioMoment`) have their own flags, off everywhere. The assistant's
"Ask about this match" reads the event list here behind `ai.video.ask`.

## Endpoints

| Endpoint | Who | What |
| --- | --- | --- |
| `POST /video/matches` | coach of the fixture's team | start (one per fixture and team) |
| `GET /video/matches?fixtureId=` | coach | the fixture's match |
| `GET /video/matches/:id` | coach | status, job, credits per match minute |
| `POST /video/matches/:id/upload` | coach | signed multipart upload into the private `match_video` slot |
| `POST /video/matches/:id/uploaded` | coach | completes the upload, starts the workflow (runner must be `"fake"`) |
| `GET /video/matches/:id/identities` | coach | tracks, suggestions, metrics with confidence, roster with consent |
| `PUT /video/matches/:id/identities/:trackId` | coach | link / clear a track (consented roster athletes only) |
| `POST /video/matches/:id/approve` | coach | "Review and share": confident numbers to development |
| `DELETE /video/matches/:id` | coach | delete the analysis and its raw video |
| `GET /video/matches/:id/calibration` | coach | the venue's calibration and the sport's landmarks (`video.analysis.calibration`) |
| `PUT /video/matches/:id/calibration` | coach | save four or more landmarks for the venue (shares of the frame; checked) |
| `GET /video/fixtures/:fixtureId/summary` | guardian (own child), adult athlete (self), coach | approved, confident numbers |
| `GET /video/matches/:id/moment?tMs=` | coach | who is where at a moment: ours, theirs, the ball; names only for confirmed, consented players (`video.studioMoment`) |
| `POST /video/matches/:id/moment/board` | coach | a new Coach Studio board for the team at that moment, shirt numbers only (no athlete id or name), through `studio.saveStudioBoard` as the coach (`video.studioMoment`) |
| `POST /internal/video/match-events` | coach (via the assistant) | the event list and stats for `video_match_events` (`ai.video.ask`) |
| `POST /internal/video/jobs/:id/result` | internal | a job's `VideoResultV1` (validated against the shared schema) |
| `POST /internal/video/match-stats` | internal | the assistant's `video.match_summary` read (same persona rules) |

Cron `video-raw-retention` (daily) purges raw video 30 days after upload. Subscriber
`video-analysis-consent` (on `safety.consent-changed`) unlinks and deletes on a withdrawal.

## Pipeline

`runner.ts` (`LocalFakeRunner`, `LocalWorkerRunner` for "rfdetr" on a developer machine, `BatchRunner`
stub) → `pipeline.ts` (`jobSpecFor`: the sport's thresholds, the venue calibration in metres, the
squad's shirt numbers) (`startWorkflow`,
`ingestResult`: schema check, GPU metering via `ai.meterExternal`, tracks / events / metrics,
identity suggestions among consented roster athletes) → coach review (`api.ts`). The Python worker
skeleton lives in `workers/video-analysis`; its fake pipeline produced the shared fixture result.
The durable workflow library (ADR 0016) replaces the inline run when the batch runner lands.
