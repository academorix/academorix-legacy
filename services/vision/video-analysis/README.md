# video-analysis

Recorded match analysis, phase 5a (ADR 0041). The coach of a fixture's team starts an analysis,
uploads the recorded match straight to private storage with signed part URLs, the per-match job
runs through the runner seam, the coach confirms who is who (shirt number, never a face) and
approves; confident numbers of video-consented athletes then become metric readings and coach-
approved PlayerCard suggestions in development, and families see their own child's numbers.

Everything is behind `video.analysis` (on in staging, off in production until a real runner exists). `video.analysis.runner` is `"fake"`
everywhere; `"rfdetr"` runs the real worker (RF-DETR + ByteTrack + PaddleOCR) as a subprocess on a
developer machine only (refused on any cloud), until the owner signs the video DPIA and ADR 0042.
Highlights, skills and trial days have their own runner flags (`video.highlights.runner`,
`video.skills.runner`, `video.trialDay.runner`, `"fake"` everywhere; ADR 0073); `"cloudrun"` is
refused on every kind until the video privacy assessment is signed, and after that runs each kind on
the environment's CPU Cloud Run job in me-central1 (`cloudrun-runner.ts`, `kind-jobs.ts`; none is wired
yet), every job metered in footage minutes (`kind-jobs-rules.ts`).
Venue calibration (`video.analysis.calibration`), player stats (`video.analysis.playerStats`) and
Coach Studio moments (`video.studioMoment`) have their own flags, on in staging, off in production until a real runner exists. The assistant's
"Ask about this match" reads the event list here behind `ai.video.ask`.

## Endpoints

| Endpoint | Who | What |
| --- | --- | --- |
| `POST /video/matches` | coach of the fixture's team | start (one per fixture and team) |
| `GET /video/matches?fixtureId=` | coach | the fixture's match |
| `GET /video/matches/:id` | coach | status, job, credits per match minute |
| `POST /video/matches/:id/upload` | coach | signed multipart upload into the private `match_video` slot |
| `POST /video/matches/:id/uploaded` | coach | completes the upload, starts the workflow with the runner the global flag names (`fake`, `rfdetr` on a developer machine, `batch` only where its GPU stack, secret and allowance exist) |
| `GET /video/matches/:id/identities` | coach | tracks, suggestions, metrics with confidence, roster with consent |
| `PUT /video/matches/:id/identities/:trackId` | coach | link / clear a track (consented roster athletes only) |
| `GET /video/matches/:id/events` | coach | the review timeline: events in time order, our side's tracks, whether edits are open |
| `POST /video/matches/:id/events` | coach | add an event the run missed (review only; kind, time, position, optional track of our side) |
| `PATCH /video/matches/:id/events/:eventId` | coach | correct an event's kind, time, track or position (review only) |
| `DELETE /video/matches/:id/events/:eventId` | coach | remove an event that was not real (review only); it stays 30 days so it can come back |
| `POST /video/matches/:id/events/:eventId/restore` | coach | bring back an event removed in the last 30 days (Undo) |
| `POST /video/matches/:id/cancel` | coach | cancel the run that is going; the match is failed again (nothing is told to the coach) |
| `POST /video/matches/:id/retry` | coach | try a failed analysis again (raw video still kept; at most three jobs per match) |
| `POST /video/matches/:id/approve` | coach | "Review and share": confident numbers to development |
| `DELETE /video/matches/:id` | coach | delete the analysis and its raw video |
| `GET /video/matches/:id/calibration` | coach | the venue's calibration and the sport's landmarks (`video.analysis.calibration`) |
| `PUT /video/matches/:id/calibration` | coach | save four or more landmarks for the venue (shares of the frame; checked) |
| `GET /video/fixtures/:fixtureId/summary` | guardian (own child), adult athlete (self), coach | approved, confident numbers |
| `GET /video/matches/:id/moment?tMs=` | coach | who is where at a moment: ours, theirs, the ball; names only for confirmed, consented players (`video.studioMoment`) |
| `POST /video/matches/:id/moment/board` | coach | a new Coach Studio board for the team at that moment, shirt numbers only (no athlete id or name), through `studio.saveStudioBoard` as the coach (`video.studioMoment`) |
| `GET /video/matches/:id/pass-map?fromMs=&toMs=` | coach | the pass map, pass patterns and quadrant chart from the match's pass events; a number or name only for a confirmed, consented track (`video.passMap`) |
| `GET /video/matches/:id/note` | coach, staff who may open the match | the match's spoken note (length, when, whether it is yours) or none (`video.matchNote`) |
| `PUT /video/matches/:id/note` | coach | keep the caller's own clean `match_note` recording with the match, replacing an earlier one |
| `DELETE /video/matches/:id/note` | coach | take the note away; its file is deleted |
| `POST /video/matches/:id/note/play` | coach, staff who may open the match | a five-minute signed link to the recording; every opening audited |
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
| `GET /support/operator/video/runs` (support; internal `POST /internal/video/operator-runs`) | platform operators (roster + second factor) | runs per academy, failures by stable code, GPU seconds, the newest 50 runs, and footage hours per academy this month (`ai.aiVideoFootageOperator`, the "close to footage hours" section; null when ai can't answer) (Ops app) |
| `POST /support/operator/video/sample-purge` (support; internal `POST /internal/video/sample-results/purge`) | platform operators (roster `support` + fresh second factor) | removes what sample results left in development and Coach Studio (linked rows only); production reports unless owner-confirmed; ids and counts back |
| `GET /video/jobs` | any member | the video work the caller started (analyses, highlight builds, skills attempts), newest 50, for the Activity panel |
| `POST /video/worker/callback` | the GPU worker (signed per job, no session) | `start` (spec + presigned GET URLs), `outputs` (presigned PUT URLs), `complete` (ADR 0045) |
| `POST /internal/video/batch/poll` | internal (cron `video-batch-poll`, every 10 min) | Remote job reconcile (the Cloud Run jobs; the superseded AWS Batch seam): timeouts, failures, lost callbacks; sweep of settled jobs' outputs |

Cron `video-highlights-retention` (daily) deletes approved reels at the season's end; subscriber
`video-highlights-consent` deletes the reels of an athlete whose video consent ends.
Cron `video-raw-retention` (daily) purges raw video 30 days after upload, and the parts of an
upload never completed once they are 30 days old. Subscriber `video-analysis-consent` (on
`safety.consent-changed`) unlinks and deletes on a withdrawal. Subscriber
`video-analysis-tenant-erasure` (on `tenancy.tenant-erasure-requested` `due`) deletes the academy's
rows here and its `known_tenants` row.
Cron `video-trial-retention` (daily) deletes trialists' clips and stats at the trial's purge date and
empty trial sessions; subscriber `video-trial-consent` (on `people.trial-video-consent-changed`)
deletes them at once on a refusal or withdrawal.

## Storage, uploads and notices

The raw video is a private `match_video` file slot in `platform/files`, stored by a seam
(`video-storage.ts` there): the local fake (parts in the private `care-files` bucket, everywhere today) or the real
store, the private GCS bucket in Qatar (Doha, GCP me-central1, ADR 0073), which refuses every call until
`video.privacy.assessmentSigned` is on and its bucket exists (`apps/academorix/docs/src/internal/runbooks/video-storage.md`). History: the S3
bucket in me-central-1 (ADR 0045) is superseded, refused everywhere and kept only in the deletion sweep. The browser sends parts three at a time
with retry, fresh links and resume (`packages/academorix/api/src/core/vision/video-upload.ts`); the same engine serves the trial
video and the skills clip. Deleting never needs the switch: a purge, a removed match and tenant erasure also sweep
the real bucket whenever it is set up.

The coach who started a job is told once per job (staff notices `video_analysis_ready`: in-app only; `video_analysis_failed`:
in-app + push; kind-only copy, ids in the data, never a child, team or error text). A failed analysis shows "Try again"
in the console (`retryMatchAnalysis`). Where an athlete id is read or written here:
`cbc6fc6270:docs/plans/video-athlete-id-map-2026-11-17.md`.

## Pipeline

`runner.ts` (`LocalFakeRunner`, `LocalWorkerRunner` for "rfdetr" on a developer machine,
`BatchRunner` in batch-runner.ts) → `pipeline.ts` (`jobSpecFor`: the sport's thresholds, the venue
calibration in metres, the squad's shirt numbers) (`startWorkflow`,
`ingestResult`: schema check, tracks / events / metrics (the job is paid by its Video Analytics
reservation, allowance.ts),
identity suggestions among consented roster athletes) → coach review (`api.ts`). The Python worker
skeleton lives in `workers/vision/video-analysis`; its fake pipeline produced the shared fixture result.
The durable workflow library (ADR 0016) replaces the inline run when the batch runner lands.

## Match data (ACA-2829, `video.analysis.matchData`)

What the Vision analytics boards read, from the same job: a pass's receiver, end point, direction and
outcome, every event's side (ours / theirs) and half, periods, pressing, set pieces, numbers per period,
and a coach's tags and playlists. Off in production until a real runner exists.

| Endpoint | What |
| --- | --- |
| `GET /video/matches/:id/match-data` | periods, our players' numbers per period, us against them, the pass network, what the sport's pipeline produces (`support`) |
| `PUT /video/matches/:id/periods` | a coach marks the halves / quarters (review only); events get their period again, per-period numbers wait for a new analysis |
| `GET /video/matches/:id/library` | tags, tagged moments, playlists and the sport's suggested tags |
| `POST /video/matches/:id/tags` | a sport's suggested tag or the coach's own name, with a theme colour |
| `POST` / `DELETE /video/matches/:id/tag-marks` | tag a moment (1 to 60 s, optionally on an event and one of our tracks) / take it off |
| `POST` / `PATCH` / `DELETE /video/matches/:id/playlists` | a playlist of tagged moments |
| `POST` / `PATCH /video/matches/:id/events` | also take `setPiece`, `outcome` and `receiverTrackId` (a coach's correction) |

The rules (flag, anonymity, consent, review state) are in `AGENTS.md`; the pure ones are in
`match-data-rules.ts`, `match-data-figures.ts` and `event-wire.ts`, the worker's in
`workers/vision/video-analysis/src/worker/stages/matchdata.py`.

## The Vision data platform (ACA-2834, `video.analysis.dataPlatform`, ADR 0080)

Off (production): none of it exists. On (staging), for the team's coach only:

| Endpoint | What |
| --- | --- |
| `GET /video/matches/:id/analytics` | our tracks' 5-minute windows, pass edges, who played with whom, network numbers, the tracking file's state and where the figures came from (`worker` / `sample`) |
| `POST /video/matches/:id/recompute` | work the numbers out again from the tracking file on the Doha CPU job (a new metric, the new periods); a fake-runner match loads the shared sample |
| `GET /video/teams/:teamId/analytics?season=` | the team's season figures, its consented players' figures, each approved match's whole-match figures |
| `GET /video/athletes/:athleteId/analytics?teamId=&season=&matchId=` | a consented player's season; with `matchId`, that match's periods and windows |
| `GET /video/search?teamId=&q=&matchId=&athleteId=&limit=` | moments found by text (events, tags and notes, playlists), each citing its match and window |

The tracking file (Parquet) is written by a remote match job and kept in a sealed `video_tracking` file slot with the raw
video's 30 days; approval keeps only the ball and our consented players; a consent withdrawal rewrites it without them or,
when that can't finish within 24 hours, deletes it. Aggregates are rebuilt by SQL per approved match; search is pgvector
over text only. `tracking-store.ts`, `tracking-jobs.ts`, `tracking-rules.ts`, `aggregates.ts`, `search*.ts`,
`platform-api.ts`, `platform-internal.ts` (the 10-minute tick); worker `worker/tracking/`.

ADR 0080 is accepted (1 Dec 2026) and amended for the AWS target (ADR 0088): the CPU job and the file follow the
environment's residency profile (Cloud Run and GCS in Doha on GCP; ECS on Fargate and S3 in me-central-1 on AWS). Before
`14_data_platform` deploys to production: confirm pgvector on the production database (the migration runs
`CREATE EXTENSION IF NOT EXISTS vector`; staging had 0.8.7 on 30 Nov; a missing extension stops the deploy safely), and
rebuild the vision CPU and GPU images for the AWS runners before any remote vision job runs there.

## Skills challenges (AI scope wave 2)

A coach sets a challenge for a team from the sport's catalogue (`skillChallengesFor(sport)` in
@academorix/domain: keep-ups / juggling, wall passes in 30 s, cone dribble, bounces in 30 s); a
guardian (their child) or an adult athlete (themself) films an attempt of up to 60 s on the phone;
the worker (`workers/vision/video-analysis/src/worker/skills/`) counts or times it from RTMPose body keypoints
and the ball; confident results count at once and go on progress (`skills.<kind>` readings) and the
team leaderboard, uncertain ones wait for the coach. Behind `video.skillsChallenges` (off
everywhere); only the local fake runner runs. DPIA: `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` section 16.

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /video/skills/teams` | coach, family | the teams the caller coaches and their children's teams, open challenges |
| `GET /video/skills/teams/:teamId/challenges` | coach, family of the team | challenges; the sport's catalogue for the coach |
| `POST /video/skills/challenges` | the team's coach | set a challenge (a kind the sport offers) |
| `POST /video/skills/challenges/:id/close` | the team's coach | no new attempts; the leaderboard stays |
| `GET /video/skills/challenges/:id` | coach, family | leaderboard (privacy rule applied), attempts the caller may see, who they may record for |
| `POST /video/skills/challenges/:id/attempts` | guardian (own child), adult athlete (self) | start an attempt (open challenge, `skills_challenges` consent) |
| `POST /video/skills/attempts/:id/upload` | the recorder's family | signed multipart upload into the private `skill_clip` slot (≤ 60 s) |
| `POST /video/skills/attempts/:id/uploaded` | the recorder's family | completes the upload and scores it (runner must be `"fake"`) |
| `POST /video/skills/attempts/:id/review` | the team's coach | accept an uncertain attempt or reject one |
| `DELETE /video/skills/attempts/:id` | the athlete's family, the coach | delete the attempt, its clip and its progress reading |
| `POST /internal/video/skills/attempts/:id/result` | internal | an attempt's `SkillResultV1` (the batch worker's callback seam) |

Cron `skills-clip-retention` (daily) purges raw clips after the academy's retention
(`skills.clips.retentionDays`, ≤ 30 days after scoring). Subscriber `video-skills-consent` (on
`safety.consent-changed`) deletes a withdrawn athlete's attempts. Migration `6_skills.up.sql`
(numbered from 30 for the wave 2 merge).
