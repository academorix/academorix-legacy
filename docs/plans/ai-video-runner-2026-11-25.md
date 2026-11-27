# Video engine production runner: design note and owner list (lane A4, 25 Nov 2026)

> **Superseded in part by [ADR 0073](../adr/0073-video-analysis-cpu-doha.md) (27 Nov 2026).** Its
> region recommendation (section 2) is replaced: children's footage is stored and processed in Google
> Cloud me-central1 (Doha) only, on a CPU Cloud Run job with the generic RF-DETR Small weights. No
> other region is used for video. The rest of this note is kept as history.

- For: Idris (CTO), to rule before any infrastructure, account or spend. Selim (HoE) for the plan.
- Programme: `/work/state/ai-production-program-2026-11-25.md`, lane A4; Linear ACA-2255.
- Base: `launch/2026-11-25` at `210befa55a`. Builds on ADR 0041 (pipeline), 0042 (detector licence),
  0045 (worker deployment), 0038 (credits ledger), 0007 (engine), 0046 (regional cells); runbook
  `docs/runbooks/video-worker.md`; DPIA draft `docs/policies/dpia-video-analysis.md`.
- Nothing in this note is built, created or paid for. Every price below is from a source named next to it
  and must be read again with the cloud's CLI or price list before the CTO rules (the box has neither CLI).
- `docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md`, named in the programme's reading list, is
  not on this base or any branch on the hub. The video runner sends nothing to a language model, so it
  does not depend on it.

## 1. Where we are

What exists and works:

- **Service** `services/coaching/video-analysis`: jobs, identities, events, metrics, highlights, trial
  day, skills challenges, consent gates, coach review, confidence floor (0.7) for families, retention
  sweeps, tenant erasure. RLS ENABLE + FORCE.
- **Runner seam** (`runner.ts`): `"fake"` (fixture result, everywhere today), `"rfdetr"` (the real
  pipeline as a subprocess on a developer machine only), `"batch"` (AWS Batch, `batch-runner.ts`).
- **Batch runner, built and safety-reviewed (ADR 0045):** submit by STS-assumed role, signed callbacks
  (enrol token in the job env, attempt key only in the HTTPS reply), single-use nonces, the 10-minute
  poll (`video-batch-poll`) for lost callbacks, deadlines and Batch failures, at most 2 open jobs per
  academy under an advisory lock, outputs swept when a job settles, credits at least the wall time.
- **GPU stack as code, not deployed:** `infra/video-analysis` (CDK): Batch queue, spot then on-demand
  compute environments, `g6.xlarge` / `g6.2xlarge` / `g5.xlarge`, scale to zero, `maxVcpus` 16 each,
  ECR, private models bucket, GitHub OIDC CI role, `.github/workflows/video-worker.yml` with the
  production approval gate.
- **Worker** `workers/video-analysis`: ffmpeg frames over a pipe (nothing on disk), RF-DETR Small
  (fine-tuned football weights, sha256 checked), ByteTrack, PaddleOCR on shirts, homography from the
  coach's landmarks, rule-based events, metrics, heat maps; skills challenges on RTMPose. Multi-stage
  CUDA image under `tini`, non-root.
- **Allowance:** `ai.reserveVideo` / `settleVideo` / `releaseVideo` in `services/platform/ai`
  (`video-allowance.ts`), wired through `allowance.ts`; `"batch"` is refused until it is registered.

What blocks production today (each is a finding, with proof):

| # | Gap | Proof |
| --- | --- | --- |
| G1 | **Production runs on Google Cloud in Doha (`me-central1`), and that region has no GPUs.** The owner swap of 22 to 23 Nov moved hosting to Google Cloud; the GPU design assumed the backend in AWS. | `docs/legal/v1.0/dpa.en.md:94`, `infra/gcp-app/envs/production.tfvars` (`me-central1`); Google's GPU region table lists no GPU in `me-central1`; G2 (L4) is in `me-central2` (Dammam) and Europe ([GPU regions](https://docs.cloud.google.com/compute/docs/gpus/gpu-regions-zones)) |
| G2 | **Keyless submit can't work from Google Cloud as built.** `runtimeCredentials` reads ECS / EKS identity variables; Encore on Cloud Run has neither, so `batchRuntime()` returns null and `"batch"` is refused everywhere. ADR 0045 §5 needs the GPU stack in the same AWS account as Encore. | `services/coaching/video-analysis/batch-config.ts:80`, `batch-client.ts:76-89` |
| G3 | **The upload path is a fake in production.** `LocalFakeVideoStorage` is the only implementation: 8 MB parts through our own API (10 MB body cap) into `care-files`; `S3MultipartVideoStorage` is an S3 seam that refuses, and the bucket is GCS now. A 90-minute match (3 to 6 GB) is 400 to 750 requests through the API. | `services/platform/files/video-storage.ts:14-25` |
| G4 | **Metering is in 120-minute "videos", not footage minutes.** Owner decision D5 (15 Nov) prices footage hours (AED 29) metered per job in minutes, rounded up, 10-minute minimum; the catalogue already says so, the ledger doesn't. | `packages/academorix/domain/src/pricing-catalogue.ts:166-172` (`ceil_minute_min10`), `academy-plans.ts:402-431` (`videoUnitsFor`) |
| G5 | **Cost per job isn't recorded.** GPU seconds sit on the job row only; no instance type, capacity type (spot / on-demand), price version or money figure; the operator view can't show cost per job or per academy. | `services/coaching/video-analysis/entities.ts:59` (`gpuSeconds`), `services/platform/ai/video-allowance.ts` |
| G6 | **Skills challenges and highlights have no real runner.** `BatchSkillRunner` is a seam; highlight clips run in-process on the fake result. | `skills-runner.ts:11-18`, `highlight-runner.ts` |
| G7 | **Owner gates still open:** the video DPIA (DRAFT), ADR 0041 / 0042 / 0045 (Proposed), the labelled test set and accuracy targets (ADR 0041 §9). `RUNNER_NOT_CONFIGURED` ("until the video DPIA is signed") is a safety guard and stays until the owner signs. | `docs/policies/dpia-video-analysis.md:3-7`, `runner.ts` |

## 2. Where the GPU runs (CTO / owner decision)

Every option moves video across a border, because the data sits in Doha and Doha has no GPU. Storage stays
in Doha in all three; the worker keeps nothing (presigned URLs, temp volume wiped, ADR 0045 §2).

| | **A. AWS Batch, UAE `me-central-1` (recommended)** | B. Cloud Run jobs, L4, Belgium `europe-west1` | C. GCP Batch, L4, Dammam `me-central2` |
| --- | --- | --- | --- |
| Where video is processed | UAE | EU | Saudi Arabia |
| Covered by an owner decision | UAE is the residency anchor (12 Nov) and the planned hosting (DPA §8) | "AI processing in the EU or US allowed" (exception, 12 Nov); DPIA §1 already names an EU fallback | none: needs a new owner decision |
| Built already | runner, callbacks, poll, CDK stack, CI, runbook, tests | callback protocol reusable; new runner, new Terraform module | new runner, new Terraform, VM image |
| New work | Google-to-AWS keyless identity (§3.2); CDK trust change; GPU quota | `CloudRunJobRunner` (submit, describe, cancel, attempt check); Terraform under `infra/gcp-app`; image in Artifact Registry | as B plus VM templates and drivers |
| Identity | Google service-account ID token → AWS `AssumeRoleWithWebIdentity` (no keys) | the Encore service account, same project (no keys) | same as B |
| Scale to zero, spot | yes; spot first, on-demand second | yes; no spot | yes; spot available |
| GPU price, list | `g6.xlarge` on demand US$0.988/h in me-central-1 (ADR 0045 §1, runbook table) | Cloud Run L4 per second, to read from the price page | G2 price, to read |
| Data transfer | Google internet egress from Doha per GB (to read); AWS ingress free | Google inter-region Doha → Belgium per GB (to read) | Google inter-region per GB (to read) |
| Legal change | add AWS (UAE) as a sub-processor for video processing; DPA lists AWS only as "planned hosting" today (`dpa.en.md:183`) | add Google Cloud Belgium as a processing location | add Google Cloud Dammam |
| When the backend moves to AWS UAE | becomes same-account, the original ADR 0045 design | has to move | has to move |

**Recommendation: A.** It keeps processing in the UAE, reuses the reviewed design and code, and turns into
the original same-account set-up when the backend moves to AWS UAE. B is the fallback if the AWS GPU quota
isn't granted in time, and the better choice for **staging only** if the CTO wants staging on the same cloud
as its made-up data (staging is `europe-west1`). C is not recommended: no owner decision covers Saudi
processing, and it brings nothing A or B lacks.

## 3. The runner, piece by piece (option A)

### 3.1 GPU host and queue

As ADR 0045 §4, unchanged: AWS Batch, managed compute environments from 0 vCPU, spot
(`SPOT_CAPACITY_OPTIMIZED`) first and on-demand second, `g6.xlarge` / `g6.2xlarge` / `g5.xlarge` on the
ECS AL2023 NVIDIA AMI; one job definition (1 GPU, 3 vCPU, 14 GiB); attempt timeout about 3x the video,
at least 15 minutes; 2 retries only on a spot reclaim. Ceiling: 2 x `maxVcpus` 16 = eight GPUs at once.
Per academy, 2 open jobs. Our queue allowance is 2 hours, then the job fails with `timeout` and gives its
minutes back.

### 3.2 Identity: Google Cloud to AWS without a key (new)

- Encore's Cloud Run service gets a Google-signed ID token from the metadata server
  (`http://metadata.google.internal/computeMetadata/v1/instance/service-account/identity?audience=…`), no
  extra role needed.
- It calls `sts:AssumeRoleWithWebIdentity` for `academorix-video-submit-<env>`.
- The role trusts `Federated: accounts.google.com` with conditions `accounts.google.com:aud` = a fixed
  audience string per environment and `accounts.google.com:sub` = the unique numeric id of that
  environment's Encore service account. Nothing else can assume it.
- Code: a third branch in `runtimeCredentials` (`batch-client.ts`) when the platform is Cloud Run; the
  ECS / EKS branches stay for the later move to AWS.
- CDK: the submit role's trust takes `googleServiceAccountSubject` instead of `VIDEO_ENCORE_ROLE_ARN`
  (a context value per stage, not a secret). The permissions don't change: `SubmitJob` on this queue and
  definition, `DescribeJobs`, `TerminateJob` on `component=video-worker` jobs.
- The keyed IAM-user fallback of ADR 0045 §5 is not needed and is not built.

### 3.3 Storage and upload (replaces the fake, G3)

- Video stays in the environment's `care-files` bucket (GCS, Doha), `match_video` slot, as now.
- **Upload: a GCS resumable upload session.** The service opens the session for the exact object key,
  size and content type with its own identity and hands the session URL to the browser or app, which
  uploads straight to Google in chunks (resumable after a dropped connection). The bytes never pass
  through our API.
- The session URL is a bearer credential for that one object. It goes only to the uploader and is never
  logged or stored. The file row stays `pending` until the service checks the finished object's size
  against the declared size. Then the existing malware scan runs (`scan-gcp.ts`).
- The worker reads with presigned GET URLs (1 hour) and writes `result.json` with a presigned PUT
  (15 minutes), minted by `platform/files` (`video-job-files.ts`). Encore's bucket signs these on GCS
  already. Outputs are swept when the job settles, as today.
- Raw video is purged after 30 days, as today.

### 3.4 Model

- **Detector:** RF-DETR Small, Apache-2.0, the owner's fine-tuned football weights
  (`rfdetr-small-football-v2`, sha256 pinned in the job definition, ADR 0045 §4).
- **Other models:** ByteTrack (supervision 0.29.x), PaddleOCR for shirt numbers, RTMPose through
  rtmlib / onnxruntime for skills challenges.
- **Licences (ADR 0042):** no Ultralytics or BoxMOT; `check-ai-deps.mjs` enforces this.
- **Weights:** in the private, versioned models bucket in the GPU region, never in the image.
- **No vision or language model sees a frame** (ADR 0041 §3).
- Owner question O5 (§5) asks about the training footage behind the fine-tuned weights.

### 3.5 Footage-minute metering (G4)

- **Unit:** footage minutes, `minutes = max(10, ceil(seconds / 60))` per job. This is the catalogue's
  `ceil_minute_min10`, put in one function (`footageMinutesFor`) in `@academorix/domain`.
- **Reserve:** at job start, from the uploaded video's duration. The client's figure is never the bill.
  The service reads the duration with a header probe on the stored object, or, failing that, reserves the
  declared figure capped at `MAX_VIDEO_MINUTES` (24 h).
- **Settle:** on the duration the worker measured with ffprobe (`VideoResultV1.durationS`, `result-schema.ts:167`). It never
  settles less than the 10-minute floor. A gap of more than 1 minute from the reservation is logged as a
  code.
- **Release:** on failure, timeout, cancel or deletion, as today.
- **Ledger:** `services/platform/ai` `ai_video_usage` gains `footage_minutes`. The pool is held in
  minutes (plan hours x 60). A migration converts open months from videos (1 video = 120 minutes). The
  80% / 100% alerts and the pause at 100% keep working on minutes.
- **Same ledger for every video job:** match analysis, highlights (no extra charge, part of the match),
  skills challenges (each clip at the 10-minute floor, unless the owner rules otherwise, O3) and trial
  day.
- **Decision needed, O3:** what happens when the measured minutes go past what is left (charge the
  overage at the catalogue price, or refuse at reserve time only).

### 3.6 Cost per job, measured (G5)

- **From the provider, not from the worker:** on settle, the poll's `DescribeJobs` gives each attempt's
  `startedAt` / `stoppedAt`, the compute environment (so spot or on-demand) and the container instance's
  type. The worker's own report is ignored for money.
- **Stored per job** in `services/platform/ai` (new table `ai_video_job_costs`, RLS ENABLE + FORCE):
  `job_id`, `tenant_id`, attempts, GPU seconds per attempt, instance type, capacity type, region, price
  table version, and cost in micro-US$ (instance price x seconds, plus a fixed start-up allowance and a
  transfer estimate of GB x the egress price). Ids and numbers only.
- **Price table:** versioned, in code beside the engine's model price table. An operator updates it from
  the cloud's price list, not from memory. Spot price is read from the price-history API at settle time
  when available, else the table's planning figure, flagged `estimated`.
- **Operator view:** the Ops "video runs" screen (exists, `d9c72b6888` on `feat/video-day1-2026-11-17`)
  adds cost per job, per academy and per month, and cost per footage hour against the AED 29 price.
- **Measuring:** the first 10 staging jobs on the labelled clips give the real GPU hours per video hour.
  The runbook's 0.4 to 1.5 range is replaced by the measured figure.

### 3.7 Failure and retry

| Failure | What happens | Minutes |
| --- | --- | --- |
| Spot reclaim (`Host EC2*`) | Batch retries, up to 2, as a new attempt; the old attempt key retires | kept reserved |
| Attempt timeout / our deadline | `TerminateJob`, job `failed` (`timeout`), outputs swept | released |
| Worker error (bad video, decode error, model error) | worker `complete` with a coded reason; no Batch retry (a retry would fail the same way) | released |
| Lost callback | the poll loads the stored result on a Batch success, fails ours on a Batch failure | settled or released |
| Result fails schema validation | job `failed` (`invalid_result`), result deleted | released |
| Batch refuses the submit / AWS unreachable | job never created, reservation given back, coded error to the coach | never charged |
| Queue wait past 2 hours | `timeout` | released |

- **Coach:** sees "Couldn't analyse this video" with the reason in words and **Try again**. Try again
  starts a new job with a new reservation. The same video is never charged twice for one success.
- **Paging:** 3 failures in a row, or 5% failed in a day, raise an error log the alerting reads. Counts and
  codes only.

### 3.8 Data residency, written down

| Data | Where | Kept |
| --- | --- | --- |
| Raw video, clips, outputs (`care-files`) | Google Cloud, Doha (`me-central1`) | 30 days raw; clips per their retention; outputs until the job settles |
| Video in processing (temp volume, memory) | AWS, UAE (`me-central-1`) | the job only; deleted on exit, on SIGTERM, and the container removed after 1 minute |
| Model weights | AWS, UAE, private bucket | versions, no academy data |
| Derived stats, identities, events | the backend database, Doha | the academy's retention |
| Job ids, timings, costs (AWS Batch, CloudWatch) | AWS, UAE | 30 days of logs, codes only |
| Language summaries | engine, Claude API (US inference), stats only, never a frame | as ADR 0007 |

Changes needed: DPIA §1 and §7 (Doha storage, UAE processing, AWS as the GPU sub-processor), the public
sub-processor list, and the DPA's AWS row (`dpa.en.md:183`, today "planned hosting only"). Owner and
legal, O1.

### 3.9 Skills challenges and highlights on the same runner (G6)

- **One worker image with two entry points**, `match` and `skills`, sharing one job definition and one
  callback protocol.
- **Skills jobs** are short (a clip of 60 s or less) and take the same queue. A lighter instance is not
  worth a second compute environment yet.
- **Highlight clips** are cut by the worker from the raw video at full rate, with blurring from the job's
  boxes. They are written only to the `highlight_clip` slot under its own retention and consent rules
  (ADR 0045 §2: "clip names are refused until the clips lane brings its own retention", which A5 brings).
  A5 owns the features; A4 owns the runner they run on.

### 3.10 Guards that stay

These all stay; this lane removes none:

- the consent gate before any processing;
- no faces, no face recognition, no appearance embeddings;
- under-18 results only through the guardian;
- coach review before families see anything;
- the 0.7 confidence floor;
- the DPIA gate (`RUNNER_NOT_CONFIGURED`);
- `"batch"` refused without the allowance;
- per-academy and stack ceilings;
- no model call outside `services/platform/ai`.

## 4. Build order (after the CTO rules, each piece one PR)

1. **Metering in minutes** (G4): domain `footageMinutesFor`, ledger in minutes, migration, alerts, tests.
   No cloud needed. Strict path (money): two reads.
2. **Real upload** (G3): GCS resumable sessions in `platform/files`, the fake kept only for local and test.
   Strict (files of minors): two reads.
3. **Google-to-AWS identity** (G2): `runtimeCredentials` Cloud Run branch, CDK trust change, tests.
   Strict (identity): two reads.
4. **Cost per job** (G5): price table, `ai_video_job_costs`, settle from DescribeJobs, Ops view columns.
5. **Failure codes and Try again** (3.7), coach-facing words in en and ar.
6. **Skills entry point on the worker and `BatchSkillRunner`** (G6).
7. **Staging deploy** (owner steps in §5, then CI): first 10 measured jobs on the labelled clips, cost
   figures into the runbook.
8. **Production** only after the owner's signatures (G7) and the production approval gate. The flag
   `video.analysis.runner = "batch"` is an operator step.

Pieces 1, 2 and 4 to 6 need no account and no spend and can start as soon as the CTO rules on §2. Piece 3
needs only the CDK change in code; deploying it is piece 7.

## 5. The owner's exact list

**Decisions** (each with my recommendation):

| # | Decision | Recommendation |
| --- | --- | --- |
| O1 | Where video is processed: A (AWS UAE), B (Google Belgium) or C (Google Dammam) | A; B as the fallback and possibly for staging |
| O2 | Sign the video DPIA and accept ADR 0041, 0042 and 0045 (with the §3.2 change) | sign after the §3.8 corrections |
| O3 | Footage past what is left: charge the overage at AED 29 per hour, or refuse at reserve time; skills clips at the 10-minute floor or their own price | refuse at reserve time for day 1; skills clips at the floor |
| O4 | Monthly GPU budget: US$150 (AI-OWNER-DECISIONS item 4) is right for staging and a pilot, not for every academy's allowance | keep US$150 for staging; set production from the first measured cost per footage hour |
| O5 | Confirm the footage the fine-tuned weights were trained on may be used for this, and where it is kept | written confirmation in ADR 0042 |
| O6 | Add AWS (UAE) as a video-processing sub-processor in the DPA, privacy notice and sub-processor list | yes, with the notice the DPA sets out |

**AWS** (KS account, me-central-1; option A):

1. Confirm the account id the GPU stack goes into, and that the platform bootstrap (ADR 0044: boundary
   `academorix-cdk-boundary`, GitHub OIDC provider) is deployed in it.
2. Raise **"Running On-Demand G and VT instances"** to at least 16 vCPU (Service Quotas → Amazon EC2 →
   me-central-1).
3. Raise **"All G and VT Spot Instance Requests"** to at least 16 vCPU, same place. Memory note: the
   account showed 5 vCPUs, too few for one `g6.xlarge` alone.
4. Run `cdk deploy AcademorixVideoCi -c stages=staging,production` once (runbook step), which makes the
   CI roles.
5. Put the role ARN it prints into GitHub as `VIDEO_CI_ROLE_ARN` (per GitHub Environment). Encore's
   Google service-account subject is a context value, not a secret, so `VIDEO_ENCORE_ROLE_ARN` goes away.

**Google Cloud** (no new account; values to read, not secrets):

6. For staging and production, the **unique numeric id** of Encore's Cloud Run service account:
   `gcloud iam service-accounts describe <account email> --format='value(uniqueId)'`. The email comes
   from step 0 of `docs/runbooks/gcp-infra.md`. These go into the CDK context.

**Secrets** (Infisical `/services/backend`, per environment, then `tools/scripts/secrets/sync-to-encore.sh`):

7. `VideoWorkerCallbackSecret` for staging and production: 32 random bytes, base64
   (`openssl rand -base64 32`). It is the only secret. There are no AWS or Google keys anywhere.

**Files:**

8. The fine-tuned weights file (`rfdetr-small-football-v2/weights.pt`, sha256 `884bb351…c600`) to upload
   into the models bucket once the stack exists. The owner holds it; it never goes in the repository.

**Nothing else is needed:** no new SaaS account, no video vendor, no API key.

## 6. Risks

- **GPU quota in me-central-1** can take days. If it isn't granted, option B for staging lets the
  measuring start.
- **Spot capacity in one region can run dry.** On-demand is the second environment, and a job past the
  2-hour queue allowance gives its minutes back.
- **Accuracy:** the labelled, consented test set (ADR 0041 §9) doesn't exist yet. A metric ships only when
  it meets its target. A4 measures cost; A5 and A8 own accuracy and evals.
- **Cross-cloud transfer** cost per GB is unmeasured. A 90-minute match is about 3 to 6 GB, and the first
  staging jobs give the real figure.
