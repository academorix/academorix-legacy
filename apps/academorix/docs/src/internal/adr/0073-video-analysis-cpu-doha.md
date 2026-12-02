# 0073 — Video analysis on CPU in Doha (GCP me-central1): a Cloud Run job, generic RF-DETR Small weights, the fake engine as rollback

- Status: Proposed (CTO ruling 27 Nov 2026; the owner accepts it with the video DPIA)
- Date: 2026-11-27
- Amended: 2026-11-28, "Addendum: EU GPU processing" at the end (owner decision 27 Nov 2026, FIG-88):
  storage stays in Doha; processing may also run on a GPU job in the EU, US fallback off by default
- Deciders: Idris (CTO), the owner (pending); drafted by Claude
- Supersedes: [ADR 0045](0045-video-worker-deployment.md) (AWS Batch on GPU in AWS me-central-1 with
  an eu-west-1 fallback) and the region recommendation in section 2 of
  `cbc6fc6270:docs/plans/ai-video-runner-2026-11-25.md` (ACA-2269)
- Builds on: ADR 0041 (video analysis pipeline), ADR 0042 (detector licence), ADR 0046 (regional
  cells), the owner's rule that children's footage stays in the production region, GCP me-central1
  (Doha), and the CTO's phase-1 assessment of the video engine (27 Nov 2026, sections 2 to 5)
- Linear: ACA-2269 (runner design), ACA-847 (CPU job), ACA-841 / ACA-891 (GCS store), ACA-844
  (runners and flags), ACA-850 (detector and evaluation), ACA-866 (DPIA), ACA-868 (licences),
  ACA-871 (B12 wording), ACA-907 (operator view, cost per job and footage-minute metering)

## Context

- **Video analysis is a fake in every deployed environment.** `video.analysis.runner` is `"fake"` in
  development, staging and production: `LocalFakeRunner` returns a fixed result and never reads the
  video. The real pipeline (RF-DETR, ByteTrack, kit colour, PaddleOCR) has run only on the owner's Mac
  (runner `"rfdetr"`). The pipeline around it is real: upload, job, signed callback, coach review,
  consent, retention and allowance.
- **ADR 0045 put the worker in the wrong place.** It chose AWS Batch on GPUs in AWS me-central-1, with
  eu-west-1 (Ireland) as the fallback. The product now runs on Google Cloud in Doha
  (production-gcp), and the owner's rule is that children's footage is stored and processed in GCP
  me-central1 (Doha) only. ADR 0045 can't be deployed without moving footage out of Doha.
- **There is no GPU in me-central1 by any route** (read 27 Nov 2026): Cloud Run GPUs are offered
  elsewhere only ([services](https://docs.cloud.google.com/run/docs/configuring/services/gpu),
  [jobs](https://docs.cloud.google.com/run/docs/configuring/jobs/gpu),
  [locations](https://docs.cloud.google.com/run/docs/locations)); GKE GPU node pools follow the
  Compute Engine list ([GKE GPUs](https://docs.cloud.google.com/kubernetes-engine/docs/how-to/gpus)),
  which does not list me-central1
  ([GPU regions](https://docs.cloud.google.com/compute/docs/gpus/gpu-regions-zones)). Analysis in
  Doha runs on CPU.
- **The football fine-tunes can't be shipped.** `rfdetr-small-football-v2` (the code's default today,
  sha256 `884bb351…c600`) and the owner's v1 file were both trained on the Roboflow Universe dataset
  `roboflow-jvuqo/football-players-detection-3zvbc`. Roboflow's own repository says that dataset's
  frames come from the DFL Bundesliga Data Shootout competition on Kaggle
  ([roboflow/sports README](https://raw.githubusercontent.com/roboflow/sports/main/examples/soccer/README.md),
  lines 17-19), and the competition rules reportedly limit the data to use in the competition
  (**unverified**: the rules page needs JavaScript; counsel reads
  [the rules](https://www.kaggle.com/competitions/dfl-bundesliga-data-shootout/rules) directly). A
  CC BY 4.0 label on a Universe copy can't pass on rights the uploader never had (Roboflow terms
  s.18, s.23(B)). The code and the generic weights are clean: `rfdetr` 1.12.1 and the RF-DETR Small
  base weights (COCO) are Apache-2.0.

## Decision

1. **One region: GCP me-central1 (Doha).** Children's raw video, frames, working copies, results,
   clips, reels, model weights, the worker image, the job logs and any evaluation set live and run in
   me-central1 only. There is no fallback region: if Doha can't run a step, the step does not run.
   The owner sets the organisation policy that limits resource locations to me-central1 for the video
   and evaluation resources (an owner bootstrap step; nothing is applied in this phase). staging-gcp
   runs in europe-west1, so it never receives children's footage: it takes synthetic video or the
   openly licensed adult clip of ADR 0042 only, and its runner stays `"fake"` until a later step says
   otherwise.
2. **Compute: a CPU Cloud Run job.** One job per environment in me-central1: 8 vCPU and 32 GiB per
   task (the Cloud Run job maximum at 8 vCPU,
   [CPU limits](https://docs.cloud.google.com/run/docs/configuring/jobs/cpu)), one task per match, a
   12-hour task timeout (CPU tasks may run up to 168 hours,
   [task timeout](https://docs.cloud.google.com/run/docs/configuring/task-timeout)), at most one
   retry, scale to zero when idle. The image is a CPU image (no CUDA) pulled by digest from an
   Artifact Registry repository in me-central1. The job runs as its own service account with no
   project permissions; the Encore service account holds `run.jobs.runWithOverrides` on that one job
   only, so submitting needs no key. Planning figure: about 1 to 2.8 hours of CPU per 60-minute match
   at 5 frames a second (**estimate**, never measured on a server CPU); the first measurement is on
   the licensed adult clip, never on children's footage. Throughput scales by running several
   matches at once, not by splitting one match (the tracker needs its frames in order).
3. **Detector: the generic RF-DETR Small weights (COCO), Apache-2.0.** The worker uses two COCO
   classes: `person` (players, goalkeepers and referees) and `sports ball`. Which side a person is on
   comes from the kit-colour step, as today; COCO has no goalkeeper or referee class, so telling them
   apart from outfield players is left to kit colour and is measured in the evaluation. The weights
   are a configuration value: one record holds the weights key, the SHA-256 the worker checks before
   it reads any video, the class map and the per-class thresholds. Changing the detector is a one-line
   change of that record plus an evaluation run on the harness (`worker/evaluation/`), never a code
   change.
4. **v1 and v2 are not shipped.** `rfdetr-small-football-v2` stops being the default in the
   configuration (a later code step in this phase); its file stays on the owner's Mac only and is
   never put in a bucket, an image or a CI cache. The owner's v1 file is not registered or uploaded.
   Both stay out of every environment because of their training data's provenance (Context), whatever
   their accuracy; only written clearance from counsel or the DFL would reopen that.
5. **v3 comes later, under its own consent and DPIA row.** A football detector trained on footage we
   hold the rights to is a separate purpose: it needs its own consent kind and wording, its own row in
   the video DPIA and the owner's signature before a single frame is used. **No training on academy
   footage until then** (DPIA decision 10 stands), and none of it in this phase.
6. **Tracker, team and number reader stay as they are:** ByteTrack (`supervision` 0.29.1, MIT, no
   weights), kit-colour clustering (our code) and PaddleOCR with the PP-OCRv5 mobile recogniser
   (Apache-2.0), read from a local directory with no model hoster contacted at run time.
7. **The fake engine is the rollback.** `"fake"` stays the default runner in every environment and
   for every kind. Going back from a real runner is one flag change, with no deploy. A fake result is
   labelled as sample data on every screen that shows it (a later step in this phase).
8. **One runner flag per kind.** Today `video.analysis.runner` drives match analysis, highlight clips
   and skills together, so a real match runner would make every highlight and skills request throw.
   Each kind (match analysis, highlight clips, skills challenges, trial day) gets its own runner flag,
   each defaulting to `"fake"` (names fixed in the code step). A new value, `"cloudrun"`, is accepted
   only when `video.privacy.assessmentSigned` is on, the environment has its job configured and a
   Video Analytics allowance is registered; otherwise it is refused before any job or reservation
   exists, as `"batch"` is today.
9. **Storage: a private GCS bucket in me-central1 with resumable uploads.** A new
   `GcsResumableVideoStorage` behind `video.storage.provider` = `"gcs"` (the default stays `"fake"`).
   The bucket has uniform bucket-level access, public access prevention, a 30-day lifecycle on raw
   video, CORS for the app's own origins only, and encryption with a key in me-central1 (proposed).
   Uploads use GCS resumable sessions: the session URI is a bearer credential valid for up to a week,
   so it is made for one object and one uploader, sent only to that uploader, never logged and never
   stored past the upload; chunks go in order, so the client gets a sequential upload mode beside
   today's parallel parts. The worker holds no bucket credentials: it gets a signed read URL for the
   one video and short-lived signed write URLs for `result.json` and, for a job that cuts clips, one
   blurred MP4 per clip and reel its own stored spec names (decision 13), all in the job's own prefix
   of this bucket.
10. **Callbacks stay signed.** The worker reports through `POST /video/worker/callback` with the
    protections of ADR 0045 decision 3 (HMAC enrol token and per-attempt key, ±5 minutes, single-use
    nonce, idempotent settle), with a Cloud Run execution attempt in place of a Batch attempt; a poll
    asks Cloud Run about open executions for lost callbacks and deadlines.
11. **Speed path: ONNX, OpenVINO and INT8, each behind the evaluation.** If the measured CPU time is
    too long: export RF-DETR to ONNX (`model.export`), run it on ONNX Runtime CPU or OpenVINO, then
    INT8 (post-training quantisation, calibrated on synthetic or licensed adult frames only). bf16 or
    INT8 on Intel AMX needs C4 machines (Compute Engine or GKE Standard in me-central1), because Cloud
    Run does not let us choose the CPU type; that move needs its own decision. Each switch ships only
    if the evaluation shows its accuracy within the agreed tolerance of the FP32 model.
12. **Cost guard.** Planning formula: job seconds × (8 × the vCPU-second price + 32 × the GiB-second
    price) at the me-central1 rate, about US$1 to 3 per 60-minute match from remembered list prices
    (**unverified**; read the current rate before any switch). A budget alert on the project, the
    allowance reservation before a job exists, and at most two open jobs per academy stay the guards.

13. **Every kind of video work runs on the same job, as its own kind** (G-7, G-9). A highlight cut,
    a skills clip and a trial day's analysis and clips each run as one execution of the same Cloud
    Run job when that kind's own flag says `"cloudrun"` (decision 8); `"fake"` stays the default for
    every kind. Each is one `video_jobs` row with a `kind` (`match`, `highlights`, `skills`,
    `trial_analysis`, `trial_clips`) and the record it works for, through the same signed protocol
    (decision 10): the signed `start` answers the row's kind and spec and read URLs for that kind's
    one file (the match video, the trial session's video or the skills clip); the poll, the deadline,
    the outputs sweep and the per-academy cap of two open jobs cover every kind.
    - **What a job may write.** `result.json`, and for a clip job (`highlights`, `trial_clips`) one
      `<clip or reel id>.mp4` per clip and reel its own stored spec names, decided by the service
      from its row, never by the worker. Nothing else (no boxes, no frames). When the result is
      loaded, each MP4 is copied into its file slot (`highlight_clip`, `highlight_reel`,
      `trial_clip`), which carries the existing retention, consent-withdrawal deletion and signed
      playback; the job's prefix is removed when the job settles, as for a match.
    - **Boxes for the clip step.** Blurring needs every person's box. The worker re-runs the
      analysis that made the stored tracks (the match's or the trial session's own run on this job,
      same weights and rate) and refuses with `tracks_mismatch`, before any clip is cut, unless it
      finds exactly the stored track ids (and, for a match, each one's average position within
      0.5 m). A cut of a match analysed by anything else is refused before any row exists. Every box
      the run did not keep is blurred.
    - **Skills.** The worker scores the attempt's own clip with the real pose source. Until its
      weights are on the image (a later step with its own licence check) it answers
      `engine_not_configured` and the attempt fails with that code; it never makes up a score.
14. **Metering per footage minute** (G-5, G-6). Every job records the footage it reads
    (`footage_seconds`) and the footage minutes it is metered for (`footage_minutes`), by the
    catalogue's rule for `video.footage_minutes` (`ceil_minute_min10`: per job, rounded up to the
    minute, at least 10). A match and a trial day's analysis are metered; a highlight cut and a trial
    day's clips re-read footage already metered, and a skills clip counts in the short-video pool,
    so those are metered 0 minutes (the owner may change this table). The fake is never metered. A
    metered kind reserves its minutes on the Video Analytics allowance before the job exists, like a
    match. The CPU job's compute seconds are recorded on the row for the cost per job and are not
    turned into Sidekick credits. Two platform settings, both with **no default value**, price
    them: `video.metering.footageMinutePrice` (the owner's price of a footage minute, integer minor
    units of one currency; decision D5) and `video.metering.cloudRunMicrosPerHour` (the job's rate,
    read from Google's me-central1 list price, rule 12). Until each is set, the operator view shows
    minutes and seconds and says "No price set"; it never estimates with a guessed number.

**ffmpeg is a GPL build** (G-17). The worker image installs Ubuntu 24.04's `ffmpeg` package, which is
configured with `--enable-gpl` and links x264 and x265
([Debian rules](https://salsa.debian.org/multimedia-team/ffmpeg/-/raw/debian/master/debian/rules)), so
the binary is GPL, not LGPL as earlier documents said. We run it as a separate program on our own
servers and do not distribute the image, so no source offer arises. If the image is ever shipped to a
customer or an on-site box, either give the GPL source offer or build an LGPL ffmpeg first. The clip
step's choice of encoder (`libopenh264` or `mpeg4`, never `libx264` / `libx265`) does not change the
licence of the binary.

## Not in this phase

- Any apply: no Terraform, bucket, job, repository, service account or organisation policy is created,
  and nothing is planned against a real project. Infrastructure comes only through CI after the
  owner's bootstrap steps.
- Any children's footage, anywhere, including the evaluation set. Measurement uses synthetic video
  and the licensed adult clip only.
- Any production switch: every runner flag stays `"fake"` and `video.storage.provider` stays
  `"fake"` in every environment.
- v3 training, any GPU, any region other than me-central1, live analysis (ADR 0041 5b / 5c) and
  keyframes to any vision model. *(GPU processing in the EU is added by the addendum below; storage
  outside me-central1 stays excluded.)*

## Consequences

- A coach waits hours, not minutes, for a match: analysis is an overnight job until the speed path
  is measured. The product copy says so before any real runner is on.
- Accuracy drops against the football fine-tunes (no goalkeeper or referee class, a generic ball
  class) and is unknown on youth footage. The 0.7 family confidence floor and the coach's
  confirmation stay the guard; the evaluation decides when a real runner is good enough.
- Idle cost is close to zero (an image in Artifact Registry, an empty bucket); a match costs CPU time
  only.
- `infra/video-analysis` (the AWS CDK stack) and the `"batch"` runner stay in the repository, refused
  everywhere, until a later step removes them; nothing deploys them.
- The DPIA, the consent texts and the third-party models register name Doha only and the generic
  weights; they are drafts for the owner and counsel.

## Alternatives considered

- **AWS Batch on GPU in AWS me-central-1, eu-west-1 fallback (ADR 0045).** Rejected: the footage
  would leave Doha.
- **A GPU in another Google region (me-central2 Dammam, europe-west4, and so on).** Rejected on
  27 Nov: the owner's rule kept children's footage in Doha. Revisited the same day by the owner's EU
  GPU decision for processing only (storage stays in Doha): see the addendum.
- **Ship v1 (higher precision than v2 on the supplier's test split).** Rejected: the same training
  data as v2, so the same licence problem.
- **A C4 VM or GKE Standard pool from the start.** Deferred: more to run and secure; chosen only if the
  Cloud Run time is unacceptable after ONNX and OpenVINO.

## Revival trigger

- Google offers a GPU in me-central1: revisit the job shape.
- The measured CPU time stays unacceptable after the speed path: move to C4 with AMX (decision 11).
- Counsel or the DFL clears the fine-tunes in writing, or v3 exists under its own consent and DPIA
  row: swap the weights record and run the evaluation.

## Addendum: EU GPU processing (2026-11-28, Proposed)

- Decision source: the owner, 27 Nov 2026, recorded on FIG-88: "GPU processing in the EU (US fallback)
  is allowed and always disclosed; stored data stays in Doha." Drafted by Claude; the owner accepts it
  with the video DPIA (section 17a). **Conditional on video going live**: nothing here is switched on,
  applied or deployed.
- Linear: ACA-847, ACA-2269 (engine and infrastructure), ACA-866 (DPIA), ACA-871 (B12 wording).

**Decisions.**

1. **Storage stays in Doha.** Raw video, results, clips, reels, model weights and logs of record stay in
   GCP me-central1. There is **no EU bucket**, disk or database; nothing is at rest outside Doha.
2. **A second runner, `"cloudrun-gpu"`.** A GPU Cloud Run job, `academorix-vision-gpu`, in
   **europe-west4** (the Netherlands; NVIDIA L4, 8 vCPU / 32 GiB, one task, no zonal redundancy), built
   from `workers/video-analysis/Dockerfile.gpu` and pinned by digest from an EU Artifact Registry
   repository that holds **code only** (no footage, no weights, no personal data). The CPU job in Doha
   stays as the runner that never leaves Doha, and as the rollback with the fake. In code the region is
   `GPU_REGIONS.eu` (cloudrun-client.ts) and `VIDEO_GPU_REGION` (batch-config.ts, which said AWS
   me-central-1 from ADR 0045 until 28 Nov 2026); `gpu-region.test.ts` and `batch-client.test.ts` tie
   both to `gpu_region` in `infra/gcp-vision`, so they cannot drift.
3. **US fallback, off by default.** The same job in **us-central1**, used only while
   `video.gpu.usFallback` is on, and then only when the EU job refuses a run for capacity or is not
   wired. The infrastructure job exists only when its own switch (`enable_gpu_us_fallback`) is on.
4. **Two gates.** `"cloudrun-gpu"` is refused at selection, before any row or upload changes, unless the
   server reads both `video.privacy.assessmentSigned` and `video.privacy.gpuTransferAssessed` (the
   transfer section of the DPIA signed; mirrors the infrastructure variable `gpu_transfer_assessed`),
   the environment has its GPU job (public ids in env-config `VIDEO_GPU_JOBS_BY_ENV_NAME`, empty) and the
   allowance is registered. Every runner flag stays `"fake"`.
5. **Signed URL into RAM.** The GPU job's service account has no grant on `raw/`. At its signed `start`
   the API mints ONE V4 signed GET URL (15 minutes, keyless IAM `signBlob`) of the one `raw/` object
   for that attempt. The worker (`VIDEO_SOURCE=signed-url`) accepts only one https Cloud Storage URL,
   reads it into `/scratch` (an in-memory `emptyDir`), keeps every working file and frame there, writes
   only `result.json` (and a clip job's named MP4s) back to Doha through signed PUT URLs, never to a
   `raw/` path, and deletes everything under `/scratch` in a `finally` (success, failure, crash,
   SIGTERM).
6. **Always disclosed.** Every analysis read carries `processedIn` (`doha` | `eu` | `us` | null),
   computed by the server from the job's runner and its execution's region; the console and the app
   show "Analysed on secure servers in the EU" (or "in the US"), never worked out by a client
   (`apps/academorix/docs/src/internal/standards/ui.md` "Processing location"). The privacy notice and the DPA name the places (the
   v1.1 processing addendum's [PUBLISH WHEN VIDEO GOES LIVE] items), and the guardian text B12 is
   redrafted to say so (a new text version asks every guardian again).
7. **Same protocol, same records.** The same `CloudRunJobRunner`, signed callback, kind jobs, poll and
   cancel; each execution is routed to its own job's client by its name (project id or configured
   project number, region, job). Job rows store `"cloudrun-gpu"`; the operator view counts GPU runs as
   not priced until an operator sets a rate.
8. **No training, no evaluation** on academy footage, in any region, until that use has its own consent
   purpose and DPIA row (unchanged).

**Consequences.** Analysis is expected to be much faster than on the CPU job (unmeasured until the first licensed-clip run); images of children are
processed outside Doha for the life of a job, which is why both gates, the disclosure and the new consent
text version come first. Idle cost stays near zero (an image in the EU repository).

## Addendum: phase B — raw/ and derived/, and the Doha blur pass before any GPU job (2026-11-28, Proposed)

- Decision source: the owner's blur ruling, 28 Nov 2026 (CTO Vision track ACA-2506): "a face-blur pass in
  Doha runs BEFORE anything leaves for the GPU; the GPU switch stays off until the blur pass is in".
  Drafted by Claude. **Conditional on video going live**: every runner flag stays `"fake"`, every GPU
  flag stays false, the storage provider stays `"fake"`; nothing here is switched on.
- Linear: ACA-2506. Code: branch `feat/vision-phase-b-2026-11-28`.

**Decisions.** They replace decision 5 of the EU GPU addendum: the GPU job never gets a URL of the
original.

1. **Two prefixes in the one Doha bucket.** `raw/` holds the original upload (the file row keeps the
   academy key `<tenant uuid>/(video|skills)/<file uuid>`; the object is that key under `raw/`) and never
   leaves Doha. `derived/` holds what the Doha jobs made from it: every job's outputs at
   `derived/<tenant uuid>/<job uuid>/<attempt>/<name>` and, among a blur job's outputs, the
   face-blurred copy `blurred.mp4`. Erasure and its count sweep `raw/<t>/`, `derived/<t>/` and the bare
   layout from before phase B; deletion of a file still removes an object at its bare key.
2. **Writes only through API-signed, create-only PUTs.** Output URLs are V4 signed PUTs of one
   `derived/` object each, with the content type and `x-goog-if-generation-match: 0` signed: the holder
   can create its object once and never overwrite one; a key outside `derived/` is refused before
   anything is signed. Outputs are kept per attempt; results and clips are read back bounded.
3. **A Doha blur job (kind `blur`) before any GPU job.** A GPU job (`"cloudrun-gpu"`) is created only
   with a blur of the very file it reads (`video_blurs`, migration 12): a reusable one (same file,
   current version and parameters, running, or succeeded with its copy usable for the GPU job's whole
   queue allowance) or a new blur job on the Doha CPU job. While the blur runs the GPU job is held
   (queued, no execution, no deadline); the blur's result releases it, a failed blur fails it
   `blur_unavailable`. No Doha CPU job wired: GPU work is refused before anything is created.
4. **The server refuses a GPU start without a usable blur.** At the signed `start` the job fails
   `blur_unavailable` unless its blur succeeded, is of the current blur version and parameter hash, is of
   the file the job reads, has its copy's attempt recorded and has not expired (blur-rules.ts
   `gpuBlurRefusal`). It is then served ONE signed GET (15 minutes) of the blurred copy in `derived/`
   (files `videoJobDerivedInputUrl`, key built from the blur job's ids), never `videoJobInputUrls` of the
   original. The worker refuses any input without a `derived` path and any upload outside `derived/`.
5. **Blur parameters are versioned.** `face-blur-1`: the head area (top 32 % of each person box, padded
   25 %) of every person the shipped detector finds at a low score floor (0.2), looked at every 200 ms
   and held 400 ms, replaced by a mosaic of at most four blocks across; audio dropped. The service and
   the worker hold the same table and its SHA-256 (canonical JSON); the worker refuses another version or
   hash (`blur_version_unknown`). A changed parameter is a new version and old copies are never reused.
6. **Per-job log.** The GPU job row records its `blur_id` and the `blur_version` it ran on; every
   match job and every trial day's analysis job records `consent_record` / `consent_read_at` (decision 8).
7. **Short-lived copies.** A blurred copy is usable 20 hours after its job finished (under the 2-day
   lifecycle on `derived/`, which covers the GPU deadline), then the poll removes it; it goes with its match or trial session too.
8. **Consent gate (V3).** Who a job may identify is read server-side when it starts and kept on the job
   (`consent-snapshot.ts`; public ids, shirt numbers and a count, never a name). A match: the roster
   athletes with a current video consent (`safety.videoConsents`) are identified, and the worker is told
   ONLY their shirt numbers (a number also worn by another roster athlete is never read); everyone else
   is an anonymous track with no number, no suggestion and no name/number mapping. The consent is read
   again at the worker's signed `start` and the snapshot only narrows. At load a number is kept, and a
   suggestion made, only for an athlete in the snapshot who is still consented; a job without a snapshot
   identifies nobody. A withdrawal stops identification on that job and every later one (a later job
   starts from the later consent); a consent given after a job started counts from the next job, though a
   coach may still link a currently consented athlete by hand. A trial day's video is analysed only when
   at least one live trialist has a valid video consent on the registration; otherwise the upload is not
   completed and nothing is analysed.
9. **No long-lived link, bounded stop (V4).** Every link the worker gets lives 15 minutes, the CPU job's
   reads included; a step that outlasts its links asks again before the next transfer (a signed `input`
   call for fresh read links of the attempt the runtime still runs, with start's checks; `outputs` for
   the files still to go), and a transfer refused for its link is retried once with a fresh one. After
   SIGTERM the worker is gone within 10 seconds: its analysis processes get 4 seconds in all, then
   SIGKILL; the cleanup runs, and a timer ends the process at 9 seconds if anything still hangs.
10. **Blur recall is a hard condition for the GPU switch (owner / CTO ruling, 28 Nov 2026).** The GPU
    switch — the global `video.privacy.gpuTransferAssessed` and, in infrastructure, `enable_gpu_job` /
    `gpu_transfer_assessed` — may be turned on **only after** the Doha face-blur pass has met its
    measured head recall threshold on the synthetic evaluation set. The repository defines no threshold:
    it is **a threshold the CTO sets, recorded on ACA-2506**, together with the evaluation set's version,
    the blur version (`face-blur-1` or later), the measured recall and the date. This is a precondition,
    not advice: an operator never sets the switch, in staging or production, while ACA-2506 does not
    record a measured recall at or above the threshold for the blur version deployed, and a new blur
    version needs its own measurement before the switch may stay on. The production GPU stays off
    globally whatever is measured, until the owner says otherwise; no real children's footage is used
    for the measurement (synthetic media only).
11. **A consent withdrawal reaches `derived/` at once (ACA-2506).** A withdrawal of `video_analysis` or
    `video` removes, immediately, every face-blurred copy and job output in `derived/` of every match that
    can show the athlete (a track linked or suggested to them, or any job of the last 31 days whose
    consent snapshot or recorded squad names them), cancels those matches' open jobs on their own runtime
    (analysis, blur, highlight cut, held GPU job; failed `cancelled`, videos given back) and clears settled
    jobs' leftover outputs without waiting for the sweep (`consent-purge.ts`). A `skills_challenges` (or
    `video`) withdrawal does the same for the athlete's attempts: their scoring and blur jobs are
    cancelled, their clips and blurred copies removed. The 2-day lifecycle on `derived/` is only the
    backstop. The purge is audited as `video_match.consent_purged`: the athlete's id, the consent kind and
    four counts, never a key, a frame or a name.
12. **Kill switches stop running jobs (ACA-2506).** Every signed worker call that moves a job on
    (`start`, the `input` refresh, `outputs`, a succeeded `complete`) and every release of a held GPU job
    reads the switches again on the server (`kill-switch-rules.ts`): the academy's switch for the job's
    kind (`video.analysis` for a match and its blur; also `video.highlights` for a cut;
    `video.skillsChallenges`, `video.trialDay`), the global `video.privacy.assessmentSigned` for every
    Cloud Run job and the global `video.privacy.gpuTransferAssessed` for a GPU job. Off: the call answers
    409 `{ "error": "stopped", "code": "switched_off" }`, the execution is cancelled, the job fails
    `switched_off` with its outputs removed and its videos given back, and a stored result is never
    loaded. A switch that can't be read answers 503 (the worker retries); a held GPU job stays held.
13. **Held GPU jobs: one release, a bounded wait for the spec.** Two releases at once (the blur's result
    and the poll) run a held job once: the run is claimed by a conditional update that sets its deadline.
    A held job whose worker spec never came (its request died between the row and `recordHeld`) is
    failed `held_spec_missing` by the 10-minute poll once it is an hour old, its videos given back, instead
    of waiting for the day-long deadline. Two upload calls at once for one match create one job (a
    per-match lock; the other is answered `aborted`).

**Infrastructure (on the infra branch, not here).** The API's role on `derived/` needs
`storage.objects.create` (it signs the PUTs); the GPU account keeps read on `derived/` only; the Doha
CPU job gets an in-memory `emptyDir` and `VIDEO_SCRATCH_DIR` (the worker honours it when set); the
runbook and `gpu.tf` comments say "signed URL of the blurred derived/ object".

**Limits (written down).** A detector misses some heads (occlusion, tiny figures far from the camera):
the low score floor and the hold lower that, never to zero. The miss rate is measured as head recall on
the synthetic evaluation set before any switch, and the GPU switch waits on it (decision 10). The GPU
job sees bodies and shirt numbers, which the analysis needs.
