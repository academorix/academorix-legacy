# 0041 — Video analysis pipeline: deterministic computer vision first, language only over structured stats

> **Superseded by ADR 0073** (`apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md`) for where video is stored and
> processed. Today the video is stored in Qatar (Doha, GCP me-central1) and processed there on the CPU
> job, or, with the owner's assessments, on the GPU job in the EU (europe-west4), with us-central1 only
> as a declared fallback (off by default); nothing is kept where it is processed, and every result says
> where it was processed. Every AWS / me-central-1 / UAE line below is history, kept as the record of
> the earlier plan. The rest of this ADR (the stages, the identity rules, consent, retention) still
> holds.

- Status: Proposed
- Date: 2026-11-12
- Deciders: the owner (pending); drafted by Claude
- Builds on: `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §9 (phase 5), ADR 0007 (AI engine), ADR 0016
  (durable workflows), ADR 0038 (credits ledger), ADR 0042 (detector licence); ADR 0034 (community
  video on Cloudflare Stream, on the community branch) for playback;
  `cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md` (vendors, licences, UAE services, cost per match minute)

## Context

- Phase 5 goal: from cameras at the field, give each athlete measured performance, give parents a
  match summary for their own child, give coaches match reports and "plan versus how we played", and
  merge this with wearables (Footbar today in `services/coaching/wearables`; heart rate later).
- This is the highest-risk data in the product: video of children. Owner decisions so far: no face
  recognition; a separate per-child consent for video analysis; video storage proposed in the UAE
  (AWS me-central-1; history, see the note at the top); raw video kept 30 days (proposed); an Apache-licensed detector unless an
  Ultralytics licence is bought (ADR 0042); under-18 athletes see results only through their guardian.
- (History.) The backend ran in eu-west-1 when this was written (ADR 0004, ADR 0007), with a move to
  me-central-1 planned.
- The language side already exists: the engine (`services/platform/ai`) with its kill switch,
  allow-lists, redaction, US inference and metering, and the assistant's agent loop with tools.
- Community video (ADR 0034, spec 055) chose Cloudflare Stream for short clips and live streams, with
  private, signed playback. Its direct uploads stop at 60 s per clip, and it does not give raw frames
  to our own workers.

## Decision

1. **A new product service, `services/coaching/video-analysis`,** owns matches under analysis, jobs,
   identities, events and per-player time series. GPU work runs outside Encore as batch jobs. The
   service starts them, tracks them and loads their results. A durable workflow per match (ADR 0016)
   drives the stages, retries a failed stage and records each step.
2. **The stages.** Each stage writes its output as a file in private storage; the next stage reads it.

   | Stage | Decision |
   | --- | --- |
   | Ingest (5a) | The coach uploads a recorded match straight to a private bucket with a signed upload; the bytes never pass through our API (history: an S3 bucket in me-central-1; today the Doha bucket, ADR 0073). Live ingest (SRT / RTMP) waits for 5b. |
   | Consent gate | Before any processing, the match has a roster. Only athletes with a current guardian "yes" for video analysis (or an adult athlete's own "yes") can be identified. Everyone else stays unidentified. |
   | Frames | ffmpeg on the GPU worker decodes 5–10 frames per second for analysis. Full frame rate is used only to cut clips. Frames are temporary files, deleted when the job ends. |
   | Detection | One object detector for players, goalkeepers, referees, ball and goals, chosen under ADR 0042, behind a `Detector` interface (frames in, boxes with class and score out). |
   | Tracking | Multi-object tracking (ByteTrack first, from the Apache-2.0 Roboflow `trackers` package; not BoxMOT, which is AGPL-3.0) gives each player a track id across frames. Tracks are joined by position, motion, kit colour and shirt number only. |
   | Identity | Team from kit colour clustering. Shirt number by OCR (PaddleOCR, Apache-2.0). The coach confirms which number is which athlete before anything reaches a family. **No face recognition, no face crops, no appearance embeddings kept after the job.** |
   | Pitch | Pitch keypoints give a homography per camera (per frame if the camera moves) that maps pixels to metres. Pitch size comes from `sport(key)` and the academy's pitch record. |
   | Body | Pose estimation (RTMPose, Apache-2.0) for kicking foot and body direction. Experimental: always shown with its confidence. |
   | Events | Passes, shots, sprints, possession and pressing from tracks and the ball. Rules first; learned models later, each with its own eval. |
   | Fusion | Merge with wearable data on time, through `services/coaching/wearables`' own API, after aligning clocks on the kick-off. |
   | Store | Structured events and per-player time series in the service's Postgres (RLS ENABLE + FORCE). TimescaleDB only if volume needs it. No frames or video in the database. |
   | Clips | Cut from the raw video at full rate. Athletes without consent are blurred using their boxes. Clips are private files with signed URLs; playback may reuse ADR 0034's provider if the region decision allows. |
   | Language | The existing engine writes summaries with tools that read the structured stats, per persona: a parent (own child), a coach (their teams), an adult athlete (self). Numbers in replies come from tools, never from model text. |
   | Plan vs actual | Compare the Studio plan (drills, formations, zones) with tracked positions and events; output as answer blocks and on the board. |

3. **No video or frames go to the language model by default.** Claude vision on a few keyframes is a
   later, separate option: it sends images outside the UAE (US inference), so it needs its own DPIA
   line, its own consent wording and the owner's sign-off. Text read from video by OCR (scoreboards,
   banners) is untrusted content and never shares a turn with write tools (scope rule 4).
4. **People review before families see anything.** Identities and key events are confirmed by the
   coach. Every measured number shows its confidence. Below a set confidence, a number is not shown
   to families at all.
5. **Retention and withdrawal.** Raw video: 30 days (proposed). Frames: deleted at the end of each job.
   Derived stats: the academy's retention. Clips: deleted when the consent is withdrawn; the athlete's
   tracks are then unlinked from their identity.
6. **Region (history; superseded by ADR 0073, see the note at the top).** As first decided: raw video,
   frames, clips and GPU jobs stay in me-central-1. AWS Batch and GPU instances
   (`g5`, `g6`, `g6e`; no `g4dn`) are available there (`cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md`
   §6); GPU work runs as AWS Batch jobs on EC2 GPUs. Derived stats live where the backend database
   lives (eu-west-1 today) and move with the backend.
7. **Cost.** GPU seconds are metered per match into the credits ledger (ADR 0038) and shown as "per
   match minute".
8. **Tools we do not use.**
   - **LangChain / LangGraph: no.** The video side is a fixed pipeline (queue → GPU jobs → events),
     and the language side already has its own agent loop with our safety rules. A framework would
     add a second path that the engine's rules do not cover.
   - **Graph database: no.** Players, teams, sessions and events are already relational.
   - **Vectors: later.** Clip embeddings (pgvector) for "show me all of Omar's sprints" search, only
     over consented clips, after structured event queries work.
9. **Quality gate.** A labelled, consented test set of academy footage per sport, with accuracy
   targets per metric (identity, ball, events, distance, speed). A metric ships only when it meets its
   target on that set.
10. **Rollout.** 5a: recorded match → analysis after the match → coach review → reports. 5b: several
    cameras and live ingest, stats soon after the final whistle. 5c: on-site GPU for a live coach view.
    Each step needs its own review.

### Infrastructure decisions (plan ai-full-scope §18, 2026-11-12)

| Question | Decision |
| --- | --- |
| Graph database | No: the data is relational in Postgres |
| Vectors | Later and small: pgvector for consented clip search |
| vLLM / self-hosted LLM | No: language on the Claude API (US); revisit only for a UAE-only requirement or volume |
| Vision models | Self-hosted, open licences (RF-DETR, ByteTrack, PaddleOCR, RTMPose) as batch jobs (PyTorch / ONNX / TensorRT); Triton only for live (5b / 5c) |
| Python | One video worker only, a worker, not a web service; the Encore backend owns API, permissions, tenancy, consent and credits (history: a container in ECR, AWS Batch on `g6` GPUs in me-central-1; today Cloud Run jobs, ADR 0073) |
| Kafka | No: Encore pub/sub and an AWS Batch queue; live video on MediaConnect → MediaLive → MediaPackage; revisit Kinesis Data Streams or MSK Serverless only at 5b if per-frame events need many real-time consumers |
| LangChain / LangGraph | No |
| Time series | Postgres; TimescaleDB only if volume needs it |

Enforced by `ci/scripts/check-ai-deps.mjs` (LangChain / LangGraph, Kafka clients, graph database
drivers, vLLM, Ultralytics and BoxMOT fail the build in any `package.json` or the worker's
`pyproject.toml`).

### As built (phase 5a skeleton, 2026-11-12; nothing real runs)

- Service `services/coaching/video-analysis` (tables `video_matches`, `video_jobs`,
  `video_track_identities`, `video_events`, `video_player_metrics`), behind `video.analysis`.
- Runner seam `runner.ts`: `LocalFakeRunner` (the shared fixture result) is the only runner;
  `BatchRunner` refuses ("not configured until the video DPIA is signed"); `video.analysis.runner`
  accepts only `"fake"`. The durable workflow library (ADR 0016) replaces the inline run with the
  batch runner.
- Storage: the files service's private `match_video` slot through a local fake; the S3 multipart
  seam refuses until the DPIA is signed.
- Worker skeleton `workers/video-analysis` (Python 3.12, numpy + pydantic, fake detector, stage
  stubs, pytest over the shared fixture). Its Dockerfile is not built in CI.
- Consent kind `video_analysis` (guardian per child, an adult athlete for themself), results into
  development as readings and coach-approved suggestions, GPU seconds metered into credits,
  `video.match-summary` behind `ai.video.summaries`. Details: `docs/AI.md` §10.1.

## Consequences

- New processors: the GPU and storage provider (AWS, existing account) and any video provider for
  playback. Each needs a sub-processor entry and the video DPIA before it is live (scope §10 items 1
  and 7).
- A new consent kind, "video analysis", per child, apart from photo consent and AI consent. Consent
  text in English, Arabic and Russian; Arabic and Russian are drafts for the owner's native read.
- The root `AGENTS.md` PII table gains rows for raw video, clips, identities, events and time series
  when the service is built.
- Results will be wrong sometimes. The coach review step, the confidence on every number, and the
  rule that families never see unreviewed results are what keep that safe.
- The pipeline is ours to run and keep up to date, including model upgrades and GPU capacity.

## Alternatives considered

- **Buy a sports analysis vendor end to end.** Faster to market, but children's video goes to another
  processor, often outside the UAE; identity rules (no face recognition, coach confirmation, consent
  per child) are not ours to enforce; and cost per camera or per match is not under our control. Kept
  as a fallback to compare in the video DPIA; not the plan.
- **Send the video to a multimodal model and ask for stats.** Little code, but numbers would not be
  repeatable, cost per match minute is high, and video would leave the UAE. Rejected.
- **LangGraph (or similar) to orchestrate the stages.** Adds an agent framework to a pipeline that has
  no open-ended decisions. Durable workflows already give retries and steps. Rejected.
- **Cloudflare Stream for analysis storage.** It does not give raw frames to our workers, and storage
  location is not the UAE. Rejected for analysis; possible for playback (ADR 0034).
- **Live first.** The hardest part (on-site GPUs, latency) before the basics are proven. Rejected for
  5a first.

## Revival trigger

- The owner signs off the video DPIA and the detector licence (ADR 0042): start 5a.
- (History.) The backend moves to me-central-1: derived stats move with it, and this ADR's region line
  is updated. ADR 0073 settled the region instead.
- A vendor offers UAE-region processing with our identity rules: compare it again.

## Addendum, 17 Nov 2026: the storage seam, the privacy switch, the coach notice

Built by lane `video-day1`; nothing here is switched on or deployed.

- **Storage seam** (`services/platform/files/video-storage.ts`). Two implementations behind
  `videoStorage()`, chosen by the global flag `video.storage.provider` (`fake` everywhere): the local
  fake, and `S3MultipartVideoStorage`, a real S3 multipart storage over the repo's own SigV4 (no SDK).
  Part links are presigned for 60 minutes with the exact `Content-Length` signed; the part size is
  `max(64 MiB, size / 9000)` (a 3 GB file is 48 parts); the server completes the upload from the part
  ETags it lists, so the browser never sends one. An upload resumes by object key with no database
  column: asking again signs only the missing parts. The GPU worker reads one presigned GET.
- **The privacy switch fails closed.** The real storage answers a request only when the global flag
  `video.privacy.assessmentSigned` is on (off in every environment; an operator sets it after the owner
  signs the video privacy assessment), the environment has its bucket (`VIDEO_BUCKET_BY_ENV_NAME`,
  empty today; region `me-central-1` fixed, history: the Doha bucket replaced it, ADR 0073) and both
  secrets exist. An unreadable flag store, an
  unknown provider or any missing condition is a refusal, never a fall back to the fake.
- **Deleting never needs the switch.** A purge, a removed file and tenant erasure go through
  `videoDeletionStorage()`: the provider's storage and, whenever it is set up, the real bucket too, so
  closing the switch or rolling the provider back to `fake` never leaves a child's video behind.
- **Browser upload.** `packages/academorix/api/src/video-upload.ts`: three parts at a time, retry with
  backoff, fresh links under the same idempotency key when a link expires, resume after a reload (the
  key is kept per match and file in the browser). The size cap stays 8 GB; 3 GB is the tested size.
- **Coach notice.** The staff kinds `video_analysis_ready` and `video_analysis_failed` go to the
  coach who started the job (in-app and push, never text), kind-only copy, one per job and outcome.
- Owner steps (bucket, lifecycle, CORS, IAM user, secrets, the two flags): `apps/academorix/docs/src/internal/runbooks/video-storage.md`.
