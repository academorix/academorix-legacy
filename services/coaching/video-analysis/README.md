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
| `POST /video/matches/:id/highlights` | coach | cut highlight reels of an approved match (`video.highlights`) |
| `GET /video/highlights/queue` | coach | reels waiting for approval (the teams they coach) |
| `GET /video/highlights/:id` | coach | a reel with a fresh single-use approval token |
| `POST /video/highlights/:id/approve` | coach | share with the family (the token, once; consent re-checked) |
| `POST /video/highlights/:id/reject` | coach | not for the family: the files are deleted |
| `POST /video/highlights/:id/play` | coach, the featured child's family | a five-minute signed link |
| `GET /video/fixtures/:fixtureId/highlights` | guardian (own child), adult athlete (self), coach | approved reels |
| `POST /internal/video/match-day-highlights` | internal | Match Day's read (same rules) |
| `POST /internal/video/highlight-story-candidates` | internal | the auto stories contract (ids only; the community service applies its own consent) |
| `GET /video/trials/slots/:slotId` | registration reviewer at the team | a trial session's video: session, tracks, each trialist's clips and stats (`video.trialDay`) |
| `POST /video/trials/slots/:slotId/session` | registration reviewer | start the trial session's video (one per session) |
| `POST /video/trials/sessions/:id/upload` | registration reviewer | signed multipart upload (private `match_video` slot) |
| `POST /video/trials/sessions/:id/uploaded` | registration reviewer | stored 30 days and analysed (local fake runner) |
| `PUT /video/trials/sessions/:id/tracks/:trackId` | registration reviewer | link a track to a consented trialist (or clear it) |
| `POST /video/trials/sessions/:id/assess` | registration reviewer | cut each linked, consented trialist's clips (only them visible) |
| `DELETE /video/trials/sessions/:id` | registration reviewer | delete the video, clips and stats |
| `GET /video/trials/trialist` | registration reviewer | one trialist by trial candidate or registration id (next to the coach's outcome) |
| `POST /video/trials/clips/:id/play` | registration reviewer | a five-minute signed link (consent re-checked) |
| `GET` / `PUT /video/trials/settings` | reviewer reads, owner / admin edits | days a closed trial's clips and stats are kept (default 30) |

Cron `video-highlights-retention` (daily) deletes approved reels at the season's end; subscriber
`video-highlights-consent` deletes the reels of an athlete whose video consent ends.
Cron `video-raw-retention` (daily) purges raw video 30 days after upload. Subscriber
`video-analysis-consent` (on `safety.consent-changed`) unlinks and deletes on a withdrawal.
Cron `video-trial-retention` (daily) deletes trialists' clips and stats at the trial's purge date and
empty trial sessions; subscriber `video-trial-consent` (on `people.trial-video-consent-changed`)
deletes them at once on a refusal or withdrawal.

## Pipeline

`runner.ts` (`LocalFakeRunner`, `LocalWorkerRunner` for "rfdetr" on a developer machine, `BatchRunner`
stub) → `pipeline.ts` (`jobSpecFor`: the sport's thresholds, the venue calibration in metres, the
squad's shirt numbers) (`startWorkflow`,
`ingestResult`: schema check, GPU metering via `ai.meterExternal`, tracks / events / metrics,
identity suggestions among consented roster athletes) → coach review (`api.ts`). The Python worker
skeleton lives in `workers/video-analysis`; its fake pipeline produced the shared fixture result.
The durable workflow library (ADR 0016) replaces the inline run when the batch runner lands.
