# video-analysis — agent notes

Phase 5a of the video plan (ADR 0041, plan ai-full-scope §9 and §18). Read the ADR, ADR 0042 and
`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` (DRAFT) before changing anything here.

- **No dispatch target until the Milan video lane lands (ACA-3996, CTO ruling 3 Dec 2026).** The Cloud Run
  jobs (Doha CPU, EU / US GPU) are Google Cloud and retired as dispatch targets: `cloudRunRuntime()` and
  `gpuRuntime()` answer null outside tests whatever a config map holds (`cloudRunDispatchTarget`,
  `modules/cloudrun/functions/worker-target.function.ts`; env-config `VIDEO_GPU_JOBS_BY_ENV_NAME` is empty).
  A match upload or retry whose Cloud Run choice passed its gates queues one job row, `queued`, runner
  `waiting` (`queueWaitingJob`: no spec, no allowance, no worker protocol, no poll) and the match reads
  `waitingForCapacity: true` ("Waiting for processing capacity"); Ops reads "Milan, waiting for capacity".
  Highlights, skills clips and trial days keep their refusal. `VIDEO_WORKER_TARGET` takes only an explicit
  Milan https endpoint, never a default. The sections below describe the retired Cloud Run design.
- **Behind flags, on in staging, off in production until a real runner exists.** `video.analysis` (tenant): off → every endpoint is `not_found`
  and no workflow starts. `video.analysis.runner` (text, global default with a one-academy override
  for the pilot): `"fake"` everywhere; `"rfdetr"` only on a developer machine; `"batch"` is refused
  outright (`BATCH_REFUSED`, coded `video_batch_runner_refused`: the Doha blur rule, video never on
  AWS); anything else is refused before a job is created.
- **One runner flag per kind of work** (ADR 0073, `runner-choice.ts`): `video.analysis.runner` (matches),
  `video.highlights.runner` (reels and clips), `video.skills.runner` (skills clips), `video.trialDay.runner`
  (trial day analysis and clips); `"fake"` everywhere by default. **The pilot (ACA-2506,
  `apps/academorix/docs/src/internal/runbooks/vision-pilot.md`):** a Platform Operator may override a runner flag (and
  `video.analysis`) for ONE academy (tenant layer, never per member); the privacy and GPU switches stay
  global only, so an academy override can choose `"cloudrun"` but never turn the GPU on
  (`gpuOverrideRefusal`; `pilot-cpu-doha.test.ts`). `"cloudrun"` (the CPU Cloud Run job in
  me-central1) is refused at selection unless the server reads `video.privacy.assessmentSigned` as on from
  the store (`access.ts` `runnerChoice`), and refused while the environment has no Cloud Run job
  (`cloudrun-config.ts`, map empty) or no allowance. Every kind runs on it once its own flag says so
  (ADR 0073 decision 13): a match (`CloudRunJobRunner`), and as kind jobs (`kind-jobs.ts`, one
  `video_jobs` row with its `kind`) a highlight cut (`CloudRunClipRunner`), a skills clip
  (`CloudRunSkillRunner`) and a trial day's analysis and clips; results go to the kind's loader
  (`kind-loaders.ts`). A clip job may write only the `<id>.mp4` files its own spec names
  (`kind-jobs-rules.ts`), copied into their slots at load; a cut needs the match / trial session
  analysed on the job (the worker re-runs it for the boxes, `tracks_mismatch` otherwise). A trial day
  never takes `"rfdetr"` or `"batch"`.
- **Withdrawal, kill switches, held jobs (ACA-2506, ADR 0073 phase B decisions 11 to 13).** A
  `video` / `video_analysis` withdrawal purges at once every blurred copy and job output of the matches
  that can show the athlete and cancels their open jobs (`consent-purge.ts`, before the unlink; audited
  `video_match.consent_purged`, ids and counts); a skills withdrawal stops the attempts' jobs too. Every
  worker call that moves a job on, and every held-job release, re-reads the kill switches
  (`kill-switch-rules.ts`): off → 409 `stopped` / `switched_off`, execution cancelled, job failed, no
  output kept, no result loaded. A held GPU job is released once (conditional claim), failed
  `held_spec_missing` after an hour without a spec; two upload calls for one match create one job.
  Tests: `consent-purge.test.ts`, `kill-switch.test.ts`, `start-race.test.ts`, `blur.test.ts`.
- **The EU GPU job** (`"cloudrun-gpu"`, ADR 0073 addendum; owner decision 27 Nov 2026): the same
  `CloudRunJobRunner` on the GPU job in europe-west4 (ids in env-config `VIDEO_GPU_JOBS_BY_ENV_NAME`,
  empty), for every kind. Refused unless the server reads `video.privacy.assessmentSigned` AND
  `video.privacy.gpuTransferAssessed`; the US job (us-central1) only while `video.gpu.usFallback` is on
  (`runner-choice.ts` `chooseGpuJobs`, capacity refusals only). Storage stays in Doha: the job reads one
  15-minute signed URL into RAM scratch. Every analysis read of every kind carries `processedIn`
  (`processing-place.ts`: doha | eu | us | null): a match (identities, events, moment, Ask read, family
  summary), a highlight reel (its analysis and its cut), a skills attempt and board, a trial session,
  trialist and assessment (`processed-in-reads.ts` reads the jobs). It comes only from the SUCCEEDED job
  whose result the read shows (null for a queued, running or failed job and for the demo engine);
  server-set; the apps show "Analysed on secure servers in the EU" beside every result.
- **Metering per footage minute** (ADR 0073 decision 14): every job records `footage_seconds` and
  `footage_minutes` (`ceil_minute_min10`; a match and a trial day's analysis only, never the fake;
  `kind-jobs-rules.ts`). The CPU job's seconds are kept on the row, never turned into credits. The
  two rates (`video.metering.footageMinutePrice`, `video.metering.cloudRunMicrosPerHour`) are platform
  settings with NO default (`metering-rules.ts`): unset, Ops shows minutes and seconds only.
- **The Doha CPU job** (`"cloudrun"`, ADR 0073): `cloudrun-client.ts` (Cloud Run Admin API v2, no SDK,
  metadata-server token, executions of this environment's job in me-central1 only) runs one execution
  per analysis with overrides: task count 1, the attempt timeout, and the same four values as a Batch
  job (job id, academy's public id, callback URL, enrol token). It uses the same signed callback,
  result loading, outputs sweep, open-job cap and allowance as the batch runner (`batch-runner.ts`);
  `start` is accepted once per task attempt while Cloud Run reports the execution running. The poll
  (`pollCloudRunTenant`) settles deadlines (cancel + `timeout`), failures and lost callbacks; deleting
  or cancelling a match cancels its execution. Tests use `FakeCloudRunClient` via
  `setCloudRunRuntimeForTests`.
- **No outside provider.** `runner.ts`: `LocalFakeRunner` (the shared fixture result, the default
  everywhere); `LocalWorkerRunner` ("rfdetr") runs `workers/vision/video-analysis` as a subprocess of
  `~/.cache/academorix/video-venv` with the weights under `~/.cache/academorix/video-models/` — local
  and test environments only, refused on any cloud or without the venv / weights, nothing leaves the
  machine; `BatchRunner` (`batch-runner.ts`, ADR 0045; superseded by ADR 0073, history: video is
  processed on the Cloud Run jobs in Doha or, with the owner's assessments, the EU, never on AWS): AWS
  Batch in AWS `SUPERSEDED_BATCH_REGION` (`infra/video-analysis`, never deployed); `VIDEO_GPU_REGION` is
  the EU GPU job's region (europe-west4), tied to `infra/gcp-vision` `gpu_region` by tests. **"batch" is refused at selection whatever
  is wired** (`runner.ts`, the Doha blur rule); a batch row from before is refused at its signed start
  (it has no Doha blur) and still settles through the poll and the cancel path (`batch.test.ts`). The
  shared protocol below is proven on the Doha CPU job (`worker-protocol.test.ts`). The worker gets
  presigned URLs only (`platform/files` `video-job-files.ts`), calls back to
  `POST /video/worker/callback` with HMAC signatures (`worker-auth.ts`: timestamp ±5 min, single-use
  nonce). **No key that can read video goes into the Batch job's environment** (DescribeJobs and
  CloudTrail show it): the job gets an enrol token that signs `start` only, `start` is accepted once
  per Batch attempt while Batch reports it running, and answers that attempt's key. Clip outputs are
  refused until the clips lane brings retention. Whatever a job writes is removed when it settles,
  by the poll's sweep, before its match is deleted, and with the academy. An academy has at most
  two GPU jobs open. The `video-batch-poll` cron handles timeouts, lost callbacks and the outputs
  sweep. Tests use `FakeBatchClient` via `setBatchRuntimeForTests`.
- **Video Analytics allowance.** Reserved before a job exists, settled on a loaded result, released
  on failure / timeout / deletion, through `allowance.ts`. **Fail closed:** every remote runner is
  refused until an allowance is registered (`registerVideoAllowance`, wired to the allowances lane's
  `ai.reserveVideo` / `settleVideo` / `releaseVideo`). The fake runner stays unmetered.
- **Calibration and player stats have their own flags** (`video.analysis.calibration`,
  `video.analysis.playerStats`, tenant, on in staging, off in production until a real runner exists). Calibration off: its endpoints are
  not_found and the job spec has none (numbers stay below the family threshold). Stats off:
  `ingestResult` drops minutes, involvements and heat maps; reads and approval hide stored ones.
- **Coach Studio moments have their own flag** (`video.studioMoment`, tenant, on in staging, off in production until a real runner exists; AI
  scope wave 2). Off: the job spec asks for no `paths`, a result's paths are dropped at ingest, and
  `GET /video/matches/:id/moment` / `POST /video/matches/:id/moment/board` are not_found. On: the
  board is created through `studio.saveStudioBoard` AS THE CALLER (never write Studio's tables);
  the preview names an athlete only for a coach-confirmed track of our roster with a current video
  consent, re-read on every call; the board (a copy a later withdrawal can't reach) names nobody:
  shirt numbers only, no athlete id. Paths are kept for our side's tracks and the ball only, and
  after review only for linked, consented tracks (`excludeUnlinked`, finding #27). No model is involved (`moment.ts`,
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
  unidentified track with no numbers. **The consent gate (V3, `consent-snapshot.ts`):** a match job
  reads its roster's consent when it is created (`rosterConsent`) and again at the worker's signed
  start (`consentAtStart`, narrowing only), and keeps it on the job (`consent_record`,
  `consent_read_at`); the worker's `squadNumbers` are the consented players' numbers only (a shared
  number never), and at load a shirt number is kept and a suggestion made only for an athlete in the
  snapshot who is still consented (`identifiableByNumber`; no snapshot = nobody). A trial day's video is
  analysed only with a live consented trialist (`trialAnalysisRefusal`, before the upload completes). `safety.consent-changed` (a withdrawal) unlinks the tracks
  (linked or suggested), deletes their metrics, heat maps and position paths, detaches their
  events, clears their shirt numbers and has development forget the video readings.
- **People review before families see anything.** Numbers reach development
  (`development.recordVideoMeasurements`) only on `approveMatch`, only for coach-confirmed,
  consented athletes, only at or above `VIDEO_FAMILY_CONFIDENCE` (0.7). Families read through
  `videoSummary` (their own child; an adult athlete themself; under-18 athletes see nothing directly).
- **Opponents stay anonymous; review ends exclusion.** Ingest keeps a shirt number, metrics and
  event links only for our side's tracks (`isOurs`); opponents, referees and unsided tracks keep
  none (DPIA section 6). On `approveMatch`, every track of ours not linked to a consented athlete
  becomes "excluded" (`excludeUnlinked`): no number, no suggestion, no metrics.
- **Goals and saves are a coach’s word** (G-10, `goals-saves.ts` in the domain). A detected `goal` / `save` event and the
  worker’s `goals` / `saves` count are stored capped below the family floor (`videoDetectedConfidence`, at ingest, whatever the
  worker sent). The coach confirms one on the timeline (a correction that keeps its kind) or adds one; at `approveMatch` a
  player’s goals and saves are counted from the confirmed and added events only (`confirmedGoalSaveMetrics`), never the worker’s.
- **Match data for the Vision analytics** (ACA-2829, `video.analysis.matchData`, tenant, on in staging, off in production until a
  real runner exists; Vision plan sections 3 to 5 and 8). Off: the job spec has no `matchData` key, a result's match data is dropped
  at ingest (`match-data-rules.ts`), every stored value is hidden (`event-wire.ts`) and the match-data, periods, tags and
  playlists endpoints are `not_found`. On, the worker (`workers/vision/video-analysis/src/worker/stages/matchdata.py`) adds a pass's receiver,
  end point, direction and outcome (a ball the other side takes is an `incomplete` pass with **no receiver**: the opponent stays
  anonymous), every event's side and period, `press` and `set_piece` events, periods (a coach's marks, else the break found in the
  tracking) and per-player numbers per period and for the whole match. Rules: the sport decides what is looked for
  (`sportMatchData(key)` in the domain: football has pressing and six set pieces; other sports get periods and pass detail only, and
  the boards say "needs the pipeline" for the rest, `videoMatchDataSupport`); **xG is never produced**; a press and a set piece are
  guesses stored below the family floor (`VIDEO_HEURISTIC_MAX_CONFIDENCE` 0.6) and listed for a coach's check, every event carries a
  server-set `reviewState` (`confirmed | needs_review | detected`) and the confidence of its match-data fields
  (`detailConfidence`). **Consent decides who exists:** a receiver is kept only between two tracks of our side; the numbers per
  period (`video_period_metrics`, NOT development readings: they never leave this service) are kept for our side's tracks only;
  approval (`excludeUnlinked`) and a consent withdrawal (`unlinkAthlete`) both call `forgetTracks`: the track's numbers go, a pass to
  it loses its receiver (the pass stays) and a tagged moment loses the track. The coach marks the periods
  (`PUT /video/matches/:id/periods`, review only): events get their period again, per-period numbers (computed against the old
  marks) are dropped until a new analysis, which is told the marks, recomputes them (`periodMetricsPending`; the whole-match numbers
  stay). **Tags and playlists** (`library-api.ts`): a tag is a sport suggestion or the coach's own name (1 to 40 plain characters) with
  a theme colour, a mark puts it on a moment (a 1 to 60 second window, optionally on an event and one of our tracks, a note of at
  most 200 characters), a playlist is an ordered list of marks of one match. Coach only, never shared with a family, never in a
  notification, analytic or model; audited with ids and counts, never a label or a note; deleted with the match. Tests:
  `match-data.test.ts` (Encore), `match-data-rules.test.ts`, `event-wire.test.ts`, `match-data-figures.test.ts`, `wire-types.test.ts`
  (pure) and, in the worker, `tests/test_match_data.py`.
- **The Vision data platform** (ACA-2834, `video.analysis.dataPlatform`, tenant, on in staging, off in production; ADR 0080,
  migration 14). Off: a job spec has no `trackingStore`, no file is copied, no tracking job starts, nothing is aggregated or
  indexed, and `GET /video/matches/:id/analytics`, `POST /video/matches/:id/recompute`, `GET /video/teams/:teamId/analytics`,
  `GET /video/athletes/:athleteId/analytics` and `GET /video/search` are `not_found`. On:
  - **Tracking file** (`tracking-store.ts`): a remote match job writes every track's position per frame as Parquet
    (`tracking.parquet`, worker `worker/tracking/store.py`); `loadBatchResult` copies it into the match's sealed `video_tracking`
    slot (files `video-tracking.ts`: no download, no owned URL, strict removal) before the outputs go. It lives as long as the
    raw video (30 days; retention cron, match deletion, academy erasure). The fake and local runners write none.
  - **Recompute** (`tracking-jobs.ts`, kind `tracking`, the Doha CPU job only, no flag of its own, never metered): DuckDB reads
    the file and the stage functions give the analysis's own numbers (worker parity tests); the result (`VideoTrackingResultV1`,
    strict, domain `tracking.ts`) is kept only for the tracks we may still report (`keepTracksFor`: our side; after approval
    linked only) into `video_period_metrics`, `video_window_metrics`, the edges and `video_network_metrics`. Asked after the file
    is copied, after a rewrite, after the coach marks the periods and by `POST …/recompute`. A fake-runner match loads the shared
    sample results (windows, edges, network only).
  - **Minimised and erased** (`markTrackingDrops`, `forgetPlatformTracks`, `forgetPlatformAthlete`): approval drops every track
    but the ball and our linked players; a withdrawal (`unlinkAthlete` → `forgetTracks`) drops the athlete's tracks and deletes
    their windows, edges, network numbers, aggregate rows and search entries in the same transaction, then the team / season
    rows and search entries are rebuilt (`eraseAthleteFromPlatform`, whatever the flag). While tracks are owed the file is read
    by nobody but the rewrite; a rewrite is checked (every dropped track named, none left) and swaps the file (old removed
    first). **Fail closed** (`rewriteStep`, the 10-minute `video-tracking-tick`): past 24 hours, after three failures, with no
    Doha CPU job or with the flag off, the whole file is deleted (audited `video_match.tracking_file_deleted`).
  - **Aggregates** (`aggregates.ts`): per player and period, per player and 5-minute window, per team and period, per season
    (July to June, demo-engine matches kept apart), rebuilt by SQL at approval, after an approved match's recompute, a
    withdrawal and a deletion. Player rows only for linked (consented) athletes of approved matches; never a development reading.
  - **Search** (`search.ts`, `search-embed.ts`, `search-text.ts`): pgvector HNSW over text only (`hash-256-v1`, in-process, no
    model, no transfer; `textOnlyRefusal` refuses anything else), entries for events (no name), tagged moments, playlists and
    items, rebuilt when a source changes; answers cited moments (match, fixture, window) for the team's coach only.
  - Endpoints: the team's coach only (`coachedTeam`: competition's answer on the team's latest match's fixture); a player only
    while consented and on the roster. Tests: `data-platform.test.ts` (Encore), `tracking-rules.test.ts`, `search-embed.test.ts`,
    `search-text.test.ts`, `kind-jobs-rules.test.ts`, `no-faces.test.ts`; files `video-tracking*.test.ts`; worker
    `tests/test_tracking_*.py`.
- **A session's recording becomes its match video** (Cameras 2, ACA-2831, `session-video.ts`, migration 15; DPIA venue
  recorder addendum section 9). Facilities' cron calls internal `fileSessionVideo` as the person who switched recording
  on (a server-built caller with no grants; tenant from facilities' rows). The fixture is competition's `videoFixture`
  of the recorded session (by the match event scheduling linked to it): a session with no fixture of our team is
  `not_a_match` and nothing is copied. Otherwise the fixture's match (made when none exists) is claimed
  (`copy_started_at`, one filing at a time; a coach's upload waits with `video_match_session_copy_under_way`, never
  the other way round: a match that has a video or an upload under way is `has_video`), files copies the recording
  server side into the `match_video` slot, and the analysis starts exactly as after an upload (runner choice before
  the copy, `ai.admitExternal`, the allowance, the consent snapshot at creation and again at the worker's start). The
  raw copy goes 30 days after the RECORDING started (`sessionVideoRetainUntil`). A start that is refused leaves the
  video filed and the match `failed` (its coach can press "Try again"). While `video.analysis` is off nothing is
  filed (`analysis_off`). A coach's calibration of such a match also gives its camera's pitch marks to facilities
  (`recordCameraPitch`, best effort). Tests: `session-video.test.ts` (Encore).
- **The review timeline** (`events-api.ts`, migration 9). Only while the match is `review`, only the fixture's coach: list, add,
  correct and remove events. Kind from `VIDEO_EVENT_KINDS`, time inside the video, position on the pitch, track one of OUR side's
  tracks of the match or none (never an opponent, a referee or an athlete id). An edited event has confidence 1 and
  `source` `coach_corrected` / `coach_added` (`detected` otherwise) with `edited_by` / `edited_at`; each change is audited with the
  event's kind and time only (`video_event.added|corrected|removed|restored`). A spot on the pitch is optional (both numbers or neither:
  an event without one counts but has none on the heat map). A removed event is hidden from every read and count for 30 days
  (`removed_at`, migration 10) and can be restored; `video-raw-retention` deletes it for good after that. The timeline's tracks carry a
  name only for a track linked to a player who still has a video consent. At most 3000 events per match. A retry replaces every
  event, edits included. Tests: `events.test.ts`, `events-rules.test.ts`.
- **The operator's runs view** (`operator-runs-api.ts`, served by support as `GET /support/operator/video/runs`, like the AI spend
  view): platform operators only (roster flag, second factor, never inside a support session). Per academy (known tenants, each read
  inside `withTenant`): runs, succeeded, failed, open, GPU seconds, credits; failures by stable error code; the newest 50 runs. Counts,
  runner words, codes and seconds only: no athlete, no video, no name, no error text. Tests: `operator-runs.test.ts`.
- **The sample-results purge** (`sample-purge.ts`, rules in `sample-purge-rules.ts`; CTO ruling 27 Nov 2026), served by support as
  `POST /support/operator/video/sample-purge` (roster `support` + a fresh second factor there; the operator flag and factor again
  here, first). Removes what demo-engine results left before `mayLeaveVideoAnalysis`: development `video.*` readings and PlayerCard
  suggestions of approved sample matches, `skills.*` readings of sample attempts (development `purgeSampleDerived`), and Coach Studio
  boards opened from a sample moment, archived (studio `archiveSampleBoards`; found through the open's own audit entry, audit
  `videoMomentBoards`). Only by the keys each copy was written with, never by value; a key a real result shares is left alone.
  Development and staging delete; production reports counts unless `ownerConfirmedProduction` (decided from the server's environment).
  Idempotent; audited `video_match.sample_purged` with ids and counts. Tests: `sample-purge-rules.test.ts`, `sample-purge.test.ts`.
- **A failed analysis and its retry.** Match states: `awaiting_upload` → `processing` → `review` → `approved`, or `failed`
  (a failed job moves a `processing` match to `failed`: runner error, invalid result, timeout, lost callback, GPU stack refusal).
  The coach is told once per job (`video_analysis_failed`: "Video analysis not finished" / "The analysis could not finish. Open the
  match to try again.", in-app + push, no name, no error text; the error code stays on the job and in the operator's view). From
  `failed` the coach presses "Try again" (`POST /video/matches/:id/retry`, `retryMatchAnalysis`): only the fixture's coach, only a
  `failed` match, only while the raw video is kept (else "delete this analysis and start a new one"), at most `MAX_ANALYSIS_ATTEMPTS` (3) jobs per match; one
  request moves the match `failed` → `processing` atomically (two requests never start two jobs), and a start refused before a job
  existed (budget, allowance, runner) puts the match back to `failed`. The same gates as the first start apply again (runner,
  `ai.admitExternal`, Video Analytics allowance); the old job's reservation was already released. Tests: `retry.test.ts`.
- **Retention.** Raw video: 30 days after upload (`video-raw-retention` cron → `files.purgeMatchVideo`);
  an upload started but never completed goes once its parts are 30 days old (`pendingBefore`), and
  a replaced pending upload loses its parts at once. Derived numbers: the academy's retention.
  Deleting a match removes its video and rows; approved readings stay in development. Closing the
  academy (tenant erasure `due`) deletes every row here and its `known_tenants` row (`erasure.ts`).
- **Budget before GPU.** `startWorkflow` and `scoreAttempt` ask `ai.admitExternal` first (the
  `ai.engine` kill switch, the academy's AI switch, the month's credits incl. GPU credits against
  the cap, plan allowance and top-ups); refused, no job starts. A player starts at most
  `MAX_ATTEMPTS_PER_DAY` skills attempts in 24 hours.
- **Paid in videos.** A match analysis job is paid from the Video Analytics allowance (allowance.ts,
  `AiVideoAllowance` → `ai.reserveVideo` / `settleVideo` / `releaseVideo`, ref = the job id):
  reserved after `ai.admitExternal` (switches only for `video.analysis`), settled when the result
  loads, released on failure, timeout or deletion. The fake runner is never metered. Its GPU seconds
  stay on the job for cost tracking; they are never metered into Sidekick credits.
- **The coach hears when an analysis settles** (`analysis-notice.function.ts`): staff kinds
  `video_analysis_ready` / `video_analysis_failed` (ready: in-app only; failed: in-app + push; ids only), sent only to the coach
  who started the job (`VideoJobRow.startedBy`), once per job and outcome (dedupe key
  `video-analysis:<job>:<outcome>:<user>`), from `ingestResult` (ready), `failJob` and `settleJob`
  (failed, only when it moved the job out of queued / running). Best effort, never fails the job.
  The copy is kind-only: no child, team, opponent, count or error detail.
- Tenant and scope come from the session; the coach check is competition's answer
  (`competition.fixture` as the caller → `canEnterResult`). Never recompute it here. **Who that is:** the fixture's team
  coaches, and also the academy's owner and admins, because competition lets them enter the team's result (probed by the
  check lane, 17 Nov; `retry.test.ts` pins it). Guardians, athletes and another team's coach get `not_found`. The PII rows and
  the DPIA say "the team's coaches"; owner and admins of the same academy reading or running the analysis is open for the
  owner's decision (restrict `coachedFixture` to the team's coaches, or add owners and admins to the DPIA wording).
- **Player highlight reels** (`highlights*.ts`, `highlight-*.ts`, migration `4_highlights`; flag
  `video.highlights`, on in staging, off in production until a real runner exists, on top of `video.analysis`; DPIA §14). Rules: cut only after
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
- **The season in review reel** (L-C1, ACA-1452; `season-reel*.ts`, migration `16_season_reels`;
  flag `video.seasonReel`, off everywhere; board mobile-canvas `MobileFamilySeasonReel`). Families
  only: the child's guardian, or an adult athlete for themself (`safety.relations` as the caller);
  staff, other families, a child for themself and other academies get not_found. Made only after a
  guardian agrees against the current words (`SEASON_REEL_CONSENT_TEXT_VERSION`), recorded in the
  append-only `video_season_reel_consents` (who, display name, role, when, version). The content is
  the child's own records read from the owners after those checks (attendance, development and
  competition internal reads) plus the ids of coach-approved highlight reels; a highlight shows only
  while `video.analysis` + `video.highlights` are on, it is still approved, and the child and
  everyone visible keep their video consents (re-checked on every read). No model is used. The
  shared picture is numbers only. Withdrawing (or the family consent withdrawn) deletes the child's
  reels; `video-season-reel-retention` deletes them 60 days after the season ends. The notification
  names no child.
- **Trial-day assessment** (`trial-day*.ts`, `trial-entities.ts`, `trial-wire.ts`, migration
  `5_trial_day`; flag `video.trialDay`, on in staging, off in production until a real runner exists, on top of `video.analysis`; DPIA §15). Who:
  `registrations.review` at the trial's team, answered by people (`people.trialVideoContext` as the
  caller); everyone else `not_found`. A trialist is linked, measured or clipped only with a valid video
  consent on the trial registration (people's `consentValid`), re-checked at link, cut, read and play.
  Each trialist's clip keeps only their track (`trialKeepTracks`); `checkHighlightResult` refuses
  anything else. Clips are `trial_clip` file slots owned by the assessment. Retention: raw video 30
  days; `video-trial-retention` deletes a trialist's clips, stats and link at the trial's purge date
  (`trialVideoPurgeAt` with the academy's `video_trial_settings` days, default 30); the
  `video-trial-consent` subscription does it at once on `people.trial-video-consent-changed`. No names
  are stored here; no Claude step.

## Pass map and the coach's spoken note (ACA-1430, `pass-map-api.ts`, `match-note*.ts`)

- **Two flags, both off everywhere** (`video.passMap`, `video.matchNote`, tenant, on top of `video.analysis`, in no all-on list): off →
  the endpoints answer `not_found` before the match is looked at. Their screens wait for a board (none exists for a pass map, a
  quadrant chart or a spoken note yet); the server half and the contract are here.
- **Pass map** (`GET /video/matches/:id/pass-map`, rules in the domain's `buildPassMap`, `pass-map.ts`): made on every read from the
  match's stored `pass` events (a coach's corrections on the timeline show at once); nothing new is stored and nothing is asked of
  the worker. A pass is linked to the next pass of another of our players within `PASS_LINK_MAX_GAP_MS`: the receiver and end spot
  are inferred, never measured, and no direction of play is assumed (sides change ends). Patterns: pairs, length bands, along / across,
  origin grid and halves; the quadrant chart plots players by passes against mean linked length (tokens `busy_long` ...; the apps say
  the words). Only the fixture's coach (`coachedMatch`), once the match is `review` or `approved`.
- **Who is named**: a track carries a shirt number and a short label only when a coach confirmed it (`confirmedAt`, `athleteId`) AND the
  athlete still has a video consent (`consentedAthletes`, re-read per call). Every other track of ours is its track id; a pass with no
  track (an opponent's, or an unlinked child's after approval) is only counted in `totals.unattributed`. No athlete id on the wire. Never
  loosen this to "OCR number is enough".
- **Spoken note** (`match-note.ts`, table `video_match_notes`, migration 17): the voice-note recording of messages, kept with a match.
  The app records, uploads through files with purpose `match_note` (+ length), then `PUT /video/matches/:id/note` attaches the caller's
  own clean upload to the match (`files.attachFiles` as the caller, owner = the match id, one owner for good) and replaces an earlier
  note (its file is removed). Playback is `POST .../note/play`: a five-minute link through `files.ownedFileUrl` after the coach check,
  audited per five minutes and person; the generic files download answers nobody for a `match_note` file. **Staff only, never
  families**: do not add a family read, a notification body, a transcript or a model step without making this HIGH (the voice may name a
  child). Deleting the match removes the file first (`match-note-files.ts`); the row goes by cascade and with the academy.
- Tests: `pass-map.test.ts`, `match-note.test.ts`, `notes-isolation.test.ts` (Encore), the domain's `pass-map.test.ts`,
  `match-note.test.ts` (pure); the spoken-note helper is `test-fixtures.ts`.

## Skills challenges (AI scope wave 2, `skills-*.ts`)

- **Behind its own flag**, `video.skillsChallenges` (tenant, on in staging, off in production until a real runner exists): off → every skills
  endpoint is `not_found` and nothing is scored. The runner is its own global
  `video.skills.runner`: `"fake"`, or `"cloudrun"` once the video privacy assessment is signed and the
  job is wired (`CloudRunSkillRunner`, a kind job; it fails `engine_not_configured` until the pose
  weights are on the worker image); `BatchSkillRunner` refuses everywhere.
- **Who.** The team, the coach check (`development.tests.record` on the team) and the caller's own
  athletes (children; themself when 18 or over) come from `development.skillsTeam` as the caller.
  A coach sets / closes challenges (kinds from `skillChallengesFor(sport)`) and checks uncertain
  attempts; a guardian or adult athlete records. Never recompute any of it here.
- **Consent.** Skills have their own consent kind, `skills_challenges` (`safety.skillsConsents`;
  a child also needs `video`): the field-camera `video_analysis` text does not cover a phone clip
  filmed at home, its sound or a rank. Checked at start, before scoring, before a coach accepts,
  and on every leaderboard / attempts / counts read (`boardAllowed`), so a withdrawal shows at
  once even before the subscriber runs. A first name on a family's leaderboard needs the
  academy's `skills.leaderboard.showNames` AND `safety.leaderboardConsents`; the rule is
  `skillBoardFor` in @academorix/domain, applied only in `leaderboardFor` (`skills-pipeline.ts`).
  A withdrawal deletes the athlete's attempts, clips and skills readings (`onSkillsConsentChanged`).
- **Numbers only.** `SkillResultV1` is strict (no frames, keypoints, faces or ids); a result for
  another counter or unit fails the attempt (`invalid_result`). Results at or above 0.7 confidence
  with no doubt flag count at once and go to development (`skills.<kind>` readings); others wait
  for the coach.
- **Retention.** Raw clip: `skills.clips.retentionDays` (1–30, default 30) after scoring, by the
  `skills-clip-retention` cron (`files.purgeSkillClip`); results stay. Settings in
  `settings-definitions.ts`, read through `skills-settings.ts`.
- **Allowance.** `skills-allowance.ts` is the Video Analytics allowance hook (one short video per
  attempt): a no-op, because the pool has no short-video unit yet (owner item). GPU seconds are
  metered into credits through `ai.meterExternal` (capability `video.skills`, ref = the attempt)
  meanwhile, admitted by `ai.admitExternal` against the month's credits.

## The Doha blur pass (ADR 0073 phase B, `blur*.ts`)

- A GPU job (`"cloudrun-gpu"`) reads only a face-blurred copy made first by a Doha CPU job of kind
  `blur` (`blur.ts`); it is held until the blur succeeds and refused at its signed start otherwise
  (`blur-rules.ts` `gpuBlurRefusal`, `batch-runner.ts`). **Fail closed:** only the Doha CPU job
  (`"cloudrun"`, `runner-choice.ts` `rawInputAllowed`) is ever given `videoJobInputUrls` of `raw/`;
  every other runner, known or added later, goes through `gpuBlurRefusal` (`attemptInput`).
- A held GPU job is released only once its worker spec is stored (`heldSpecRecorded`): the match
  pipeline creates the row first and stores the spec just after (`recordHeld`), so a blur finishing
  in between leaves it held for the next settle (the 10-minute poll).
- A blur's copy goes with its owner: a match or trial session deleted, and a skills attempt deleted,
  its clip purged, or its athlete's `skills_challenges` / `video` consent withdrawn (`purgeBlursOf`;
  `skills-blur-purge.test.ts`).
- The blur parameters are versioned (`BLUR_VERSIONS`, mirrored in `workers/vision/video-analysis/src/worker/face_blur.py`
  with the same SHA-256): change a parameter only by adding a version, in both places.
- The match pipeline and the kind jobs reach the blur pass through `blur-hold.ts` (no import cycle);
  `blur.ts` registers itself when `kind-loaders.ts` loads.
- A blur pass counts with its GPU job against the open-job cap, never on its own.

## Worker links and stopping (V4)

- Every link the worker gets lives 15 minutes (`WORKER_URL_TTL_S`, `batch-plan.ts`), reads and uploads.
  The signed `input` call answers fresh read links for the attempt the runtime still runs, through
  `attemptInput` (the same checks as `start`: the stored file, a GPU job's usable blur); never add a
  path that hands out a longer-lived link.
- The worker refreshes before a transfer when its links expire within a minute and retries a refused
  transfer once (`worker/batch.py`); after SIGTERM it is gone within 10 seconds (bounded child stop,
  cleanup, a hard-exit timer). Tests: `cloudrun.test.ts` (input), `src/worker/__tests__/batch_test.py` (the worker).

## PII

| Data | Table | Class | Who | Notes |
| --- | --- | --- | --- | --- |
| Match video reference (file id + private object key, never a URL; where it came from: `source` upload or session_recording, the camera and session ids, a copy claim time) | `video_matches` | internal | the team's coaches | the raw video itself is a `match_video` file slot (platform/files: the local fake today, or the real video bucket in Qatar (Doha), GCP me-central1, signed links only, closed until `video.privacy.assessmentSigned`), never downloadable, purged after 30 days, also from the real bucket whatever the provider flag says; processed in Doha (the CPU job) or, with the owner's assessments, as a transient copy on the GPU job in europe-west4 (us-central1 only as the declared fallback, off), which keeps nothing; every read says where (`processedIn`) |
| Season reel content (sessions per team, award names, best moments, approved highlight ids) and the agreement record (decider's id, display name, role, time, words' version) | `video_season_reels`, `video_season_reel_consents` | pii | the child's guardians and an adult athlete | made only with a guardian's yes; video only while everyone in it consents; no model; picture numbers only; deleted on withdrawal, on the family consent withdrawn, and 60 days after the season |
| Tracked identities (track id, team side, shirt number, average position, the linked athlete id) | `video_track_identities` | pii | the team's coaches; the athlete's guardians / the adult athlete see only their own child's numbers | only video-consented athletes are linked or suggested; a withdrawal unlinks and clears the shirt number; no face data |
| Events (kind, time, track, pitch position, confidence, source, who edited and when) | `video_events` | internal | the team's coaches | track ids only, no athlete id; edits only in review, audited with kind and time; `edited_by` is the coach's user id |
| Per-player metrics (metric, value, confidence, athlete id while linked) | `video_player_metrics` | pii | coaches; families after approval, own child, confident numbers only | deleted for an athlete whose consent is withdrawn; never sent to a model unless `ai.video.summaries` and the child's AI consent allow it |
| Job record (stage, runner, attempts, GPU seconds, credits, error code, AWS job id, deadline, worker spec; one row per try, at most three per match) | `video_jobs` | internal | the team's coaches | no frames, no logs with content; the worker spec holds sizes, rates and shirt numbers only; the error code is never in a notice |
| Consent snapshot (who the job may identify: athlete or trial candidate ids, the shirt numbers it may read, how many stay anonymous; when it was read) | `video_jobs.consent_record`, `consent_read_at` | pii | the team's coaches (through the job), operators | ids, numbers and a count only, never a name or a consent text; read strictly back (`parseConsentSnapshot`); goes with the job (match deletion, academy erasure) |
| Analysis notices to the coach (match id and fixture id in the inbox row's data; kind-only title and body) | `services/platform/notifications` (written through `notifications.emitIntents`; nothing stored here) | internal | the coach who started the job only | no child, team, opponent, count or error text; in-app (ready) or in-app + push (failed) |
| Squad snapshot of a batch job (athlete ids + shirt numbers) | `video_jobs.roster_snapshot` | pii | the service only (identity suggestions at ingest) | cleared when the job settles; consent re-checked at ingest |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only; deleted on tenant erasure |
| Heat maps (track id, grid of per-mille shares of time; migration 2) | `video_track_heatmaps` | pii (while the track is linked) | the team's coaches (`video.analysis.playerStats` on) | positions only, never an image; deleted with the match and on the linked (or suggested) athlete's consent withdrawal; dropped at ingest while the flag is off |
| Sampled positions (track id or "ball", step, flat x / y metres with nulls; migration 3) | `video_track_paths` | internal | the team's coach through the moment endpoints (`video.studioMoment` on) | no athlete id, never an image; deleted with the match and, for a track, on its linked (or suggested) athlete's consent withdrawal; replaced on re-analysis; dropped at ingest while the flag is off |
| Venue calibrations (venue name, sport, landmark keys with u / v shares of the frame, pitch size, who set it; migration 2) | `video_venue_calibrations` | internal | the academy's coaches of that venue's fixtures | never a frame; set by a coach in their own browser; replaced on re-marking |
| Highlight reels (featured athlete id, confirmed track, status, reel file id, clip count, length, blur count, retention date) | `video_highlight_reels` | pii | the team's coaches; after approval the featured child's guardians / the adult athlete | deleted at the season's end, on rejection (files), on any featured / visible athlete's consent withdrawal, and with the match |
| Highlight clips (window, kind, clip file id, blur counts) | `video_highlight_clips` | internal | as the reel | the files are private `highlight_clip` slots; no frame, face or URL stored |
| Who is in a reel (athlete id, featured / visible) | `video_highlight_people` | pii | the team's coaches; families see a count of others visible, never who | drives the consent re-check and the withdrawal |
| Trial session video (slot id, team, raw video file id + private object key, status, moments) | `video_trial_sessions` | internal | `registrations.review` staff at the trial's team | raw video purged 30 days after upload; a session with no video and nobody linked is deleted |
| Trial tracks (track id, bib number, the linked trial candidate id) | `video_trial_tracks` | pii | as above | only a consented trialist is linked; a withdrawal or the retention unlinks |
| Trial metrics (track, metric, value, confidence) | `video_trial_metrics` | pii (once linked) | as above; shown for consented, linked trialists only, confident numbers only | the linked track's metrics are deleted with the trialist |
| Trialist assessments + clips (candidate id, track, purge date, clip windows, blur counts, `trial_clip` file ids) | `video_trial_assessments`, `video_trial_clips` | pii | as above | deleted with their files at the trial's retention date or at once on refusal / withdrawal |
| Trial video retention (days) | `video_trial_settings` | internal | owners / admins edit; reviewers read | default 30, 1–90 |
| Spoken note (file id, length, recorder, time; migration 17; flag `video.matchNote`) | `video_match_notes` | pii (the file is a recording of a coach's voice that may name a child) | the team's coaches and the staff who may open the match (the academy's logged owner / admin policy); never families | the audio is a private `match_note` slot in platform/files (scanned, sealed from the generic download); never transcribed, analysed, sent to a model or named in a notice; each opening audited (ids and length only); replaced when the coach records again; deleted with the match (file first) and with the academy |
| Pass map, patterns, quadrant chart (nothing stored; flag `video.passMap`) | computed per read from `video_events` | internal (names only for a confirmed, consented track) | the team's coach | a number and a short label only for a coach-confirmed track whose athlete still has a video consent (re-read per call); opponents are counted, never drawn; no athlete id |
| Skills challenges (team, kind, coach's note ≤ 200 chars) | `skill_challenges` | internal | the team's coaches; families of the team's athletes | no child data |
| Skills attempts (athlete id, recorder, clip file id + object key, count / time, confidence, doubt flags, coach check) | `skill_attempts` | pii | coaches: all; families: their own child; other families: rank + score, a first name only with show names + `leaderboard_name` | clip purged after the academy's retention (≤ 30 days after scoring); a consent withdrawal deletes the rows; never a frame, keypoint or face |
| Match data (ACA-2829; migration 13): an event's side, half, a pass's receiver / end point / direction / outcome, a set piece's type, pressers, detail confidence | `video_events` columns | internal | the team's coaches (`video.analysis.matchData`) | positions, words and confidences only; the receiver is a track of our side (never an opponent), cleared when the track is excluded or its athlete's consent is withdrawn; opponents keep no track |
| Periods (video time, source coach / detected, confidence) | `video_match_periods` | internal | the team's coaches | a detected break waits for a coach to confirm it; replaced on a new run; deleted with the match |
| Numbers per period and for the whole match (distance, high-speed distance, top speed, sprints, completed passes, shots, minutes, involvements, passes received, presses) | `video_period_metrics` | pii (while the track is linked) | the team's coaches | our side's tracks only; never a development reading; deleted for a track excluded at approval or whose athlete's consent is withdrawn |
| Coach tags, tagged moments and playlists (a tag's name, a mark's window and note, a playlist's title and note, the ordered moments) | `video_tags`, `video_tag_marks`, `video_playlists`, `video_playlist_items` | pii (free text a coach types can name a child) | the team's coaches only | never shared with a family, never in a notification, analytic or model; a mark's track is cleared like any track of ours; deleted with the match; audit records ids and counts, never a label or a note |
| Tracking file record (ADR 0080; migration 14): file id, track ids it holds, tracks owed a rewrite, deadlines, job ids | `video_tracking_stores` | internal | the service only (the coach sees its state) | the file itself is the sealed `video_tracking` slot (every track's position per frame, Parquet; no id, name or image), kept with the raw video, minimised at approval, rewritten or deleted on withdrawal |
| Windows, pass edges, who-played-with-whom, network numbers | `video_window_metrics`, `video_pass_edges`, `video_together_edges`, `video_network_metrics` | pii (while a track is linked) | the team's coaches | our side's tracks only; a track's rows go when it is excluded or its athlete's consent is withdrawn; deleted with the match |
| Aggregates per player / team / season | `video_agg_player_match`, `video_agg_player_window`, `video_agg_team_match`, `video_agg_season` | pii (player rows) | the team's coaches | consented, linked athletes of approved matches only; an athlete's rows go on withdrawal and the team / season rows are rebuilt; never development readings |
| Search entries (an event's text, a coach's tag and note, a playlist's title and notes; the linked athlete; a TEXT vector) | `video_search_entries` | pii (coach free text) | the team's coaches | text only (`hash-256-v1`, in-process; never an image or face vector); erased by athlete on withdrawal and rebuilt; deleted with the match |
