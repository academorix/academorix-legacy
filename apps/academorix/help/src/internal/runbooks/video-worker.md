# Video worker on AWS Batch — owner runbook

> **RETIRED 27 Nov 2026 (Vision runs on GCP).** The AWS GPU stack this runbook sets up is gone from the
> repository: `infra/video-analysis` was removed and `.github/workflows/video-worker.yml` now only runs the
> worker's pytest job (workflow name `video-worker-tests`). `workers/academorix/vision-worker` stays. Vision's worker
> runs on Google Cloud (`infra/gcp-vision`). The steps below are history; do not run them.
>
> **Pre-removal commit:** `18f4e7162d508ce687de79767ec025afab94588a` (the last tree with `infra/video-analysis`).
>
> **Owner clean-up: not needed: never deployed (owner check, 27 Nov).** The owner checked the KS account
> (393764321955) on 27 Nov 2026: no `AcademorixVideo*` stack exists in me-central-1, eu-west-1 or us-east-1,
> so there is nothing to destroy, no ECR repository, weights bucket or CI role to empty, and no `cdk destroy`
> to run.
>
> - If a GitHub Environment or Infisical `/ci` still holds `VIDEO_CI_ROLE_ARN` or `VIDEO_ENCORE_ROLE_ARN`,
>   delete the entry (a leftover setting, not a resource).
> - The platform's `academorix-video-worker` budget (US$150) is removed from `AcademorixBudgets`
>   (`infra/platform/src/config.ts` has no `video-worker` component). If the platform stack was deployed
>   earlier with it, the next `infra-platform` deploy (after `/approve`) deletes that budget.

> **Superseded (27 Nov 2026).** The AWS Batch path in sections 1 to 13 and "Costs" is history: ADR 0073
> replaced it with Cloud Run jobs on Google Cloud, and the owner's EU GPU decision (27 Nov 2026, FIG-88;
> ADR 0073 "Addendum: EU GPU processing") added a GPU job in the EU. **Today:** every stored byte
> (raw video, results, clips, weights) stays in GCP `me-central1` (Doha). Analysis runs either on the
> CPU job in Doha (runner `"cloudrun"`) or on the GPU job in `europe-west4` (the Netherlands, runner
> `"cloudrun-gpu"`), with a GPU job in `us-central1` only as a fallback that is off by default
> (`video.gpu.usFallback`). The GPU job reads the one video through a short-lived signed URL into a
> RAM-only scratch volume and deletes it when the job ends; there is no bucket outside Doha. Every
> runner stays `"fake"` until the video privacy assessment is signed. Read "The Doha CPU job" and
> "The EU GPU job" below, `apps/academorix/help/src/internal/runbooks/gcp-vision.md` (infrastructure) and "For the DPIA" at the end.
> Nothing below about AWS, `me-central-1` (AWS UAE) or `eu-west-1` (Ireland) describes where video
> is processed today.

The video analysis GPU worker (`workers/academorix/vision-worker`) runs as AWS Batch jobs on NVIDIA GPU
instances, deployed by `infra/video-analysis` (AWS CDK) through `.github/workflows/video-worker.yml`.
Decision record: `apps/academorix/help/src/internal/adr/0045-video-worker-deployment.md`. Design of the pipeline: ADR 0041; the
detector licence: ADR 0042.

Where the match video itself is stored (the real bucket, its privacy switch and the owner's steps) is in `apps/academorix/help/src/internal/runbooks/video-storage.md`; the worker reads it through presigned links only.

Nothing here turns analysis on. The runner flag `video.analysis.runner` stays `"fake"` in every
environment until step 12, and the tenant flag `video.analysis` stays off until the video privacy
assessment is signed. Even then "batch" is refused until the Video Analytics allowance is wired in
the service (`services/academorix/coaching/video-analysis/src/modules/match_analysis/services/allowance.service.ts`, fail closed: no GPU spend without
metering); that is a code change from the allowances lane, not an owner step.

**Who does what.** The owner does every step below once per AWS account (and the per-environment
ones for staging, then production). Agents never see or set a value: they only use names.
No `encore secret set` by hand and no `.env` file: values live in Infisical and are synced.

## Overview

| # | Step | Where | Time |
| --- | --- | --- | --- |
| 1 | Pick the AWS account and check the GPU region | AWS console | 10 min |
| 2 | Raise the GPU instance quotas | AWS Service Quotas | 5 min + AWS review (hours to 2 days) |
| 3 | Find the IAM role Encore runs video-analysis under | Encore Cloud + AWS IAM | 10 min |
| 4 | Check the platform bootstrap covers the GPU region | AWS console | 5 min |
| 5 | Deploy the GitHub OIDC roles (once per account), taking the platform's OIDC provider | your Mac | 5 min |
| 6 | Put the CI values in Infisical `/ci` | Infisical | 5 min |
| 7 | Put the callback secret in Infisical `/services/backend` and sync to Encore | Infisical + your Mac | 10 min |
| 8 | First deploy (staging) | GitHub Actions | 30–60 min (image build) |
| 9 | Upload the model weights | your Mac | 5 min |
| 10 | The platform budgets the `video-worker` component | infra/platform (a PR) | 5 min |
| 11 | Check the budget | AWS Budgets | 2 min |
| 12 | Turn the runner to `batch` (staging), smoke test | Operator console | 15 min |
| 13 | Production | GitHub Actions + Operator console | 30 min |

## 1. AWS account and region

- **Account: the same AWS account as the Encore environment** (`staging-aws` for staging, `prod-aws`
  for production). The Encore service assumes the GPU stack's submit role without any key, and that
  only works inside one account (ADR 0045 §5). If staging and production share one account, both
  stacks go there. Today that is account **393764321955**, which the platform infrastructure
  (`infra/platform`, PR #887, `apps/academorix/help/src/internal/runbooks/infra-platform.md`) also uses: its bootstrap sets the
  account rules every CDK app here follows (steps 4 and 5).
- **Region: Middle East (UAE) `me-central-1`.** It offers the GPU types the stack uses (`g6.xlarge`:
  1× NVIDIA L4; `g5.xlarge`: 1× A10G). Sources in ADR 0045 §1.
- Click path: AWS console → top-right region menu → **Middle East (UAE) me-central-1**. If it is
  greyed out: account menu (top right) → **Account** → **AWS Regions** → `me-central-1` → **Enable**.
  It is already enabled when Encore's `staging-aws` runs there.
- *History (superseded by ADR 0073):* this AWS path once named `eu-west-1` (Ireland) as its fallback
  region. That fallback is withdrawn: no AWS region processes video. Processing outside Doha today is
  the GCP GPU job in `europe-west4`, with `us-central1` as its declared fallback, off by default
  ("The EU GPU job" below; ADR 0073 addendum).

## 2. GPU instance quotas

New accounts often have a GPU quota of 0, and Batch then waits forever.

1. AWS console (region `me-central-1`) → **Service Quotas** → **AWS services** → **Amazon Elastic
   Compute Cloud (Amazon EC2)**.
2. Search **Running On-Demand G and VT instances** → **Request increase at account level** →
   **16** (vCPUs: four `g6.xlarge`) → Request.
3. Search **All G and VT Spot Instance Requests** → request **16**.
4. Wait for the "approved" email. The stack's `maxVcpus` (16) is per compute environment (spot and
   on-demand each), and the quotas above cap them together; raise both together later.

## 3. The Encore service role (the submit role's only trusted principal)

The video-analysis service runs under an IAM role that Encore creates in the account.

1. Encore Cloud → **academorix-xt52** → **Environments** → **staging-aws** → **Infrastructure**:
   find the compute (task) role of the `video-analysis` service and copy its **ARN**
   (`arn:aws:iam::<account>:role/…`).
2. If the dashboard doesn't show it: AWS console → **IAM** → **Roles** → search `video-analysis` (or
   the environment name) → open the role Encore created → copy the **ARN**.
3. Keep it for step 6 (`VIDEO_ENCORE_ROLE_ARN`). It is not secret, but it is per environment.

If Encore later recreates that role (a new ARN), re-run the deploy (step 8) after updating
`VIDEO_ENCORE_ROLE_ARN`; until then "batch" jobs fail to submit with `AccessDenied`.

## 4. CDK bootstrap: the platform's (once per account, GPU region)

This app does **not** run its own `cdk bootstrap`. The platform bootstrap
(`infra/platform/scripts/bootstrap.sh`, `apps/academorix/help/src/internal/runbooks/infra-platform.md` §2) bootstraps the account
with a bounded CloudFormation execution policy and the permissions boundary
**`academorix-cdk-boundary`**. After it, the account refuses any role created without that boundary,
any role passed, re-trusted or assumed that isn't named `Academorix*` / `academorix-*` (or the CDK
deploy and file-publishing roles), any new IAM user, and any secret read outside `academorix/*`. This
app follows those rules: `cdk.json` sets `"@aws-cdk/core:permissionsBoundary": { "name":
"academorix-cdk-boundary" }` so every role it creates (custom-resource roles included) carries the
boundary, every role is named `Academorix*` / `academorix-*`, and its policies are inline (no
customer-managed policy, no user, no secret). The template tests check all three.

The platform bootstrap runs in me-central-1, eu-west-1 and us-east-1. This (superseded) app used
**only the GPU region** (AWS me-central-1; the old eu-west-1 fallback is withdrawn, see the banner):
its budget is the platform's (step 10), so it
deploys nothing to us-east-1. AWS console → **CloudFormation** → the GPU region → a stack named
**CDKToolkit** exists. If it is missing, run the platform bootstrap for that region (its runbook),
never a plain `cdk bootstrap` (which would give the execution role AdministratorAccess and no
boundary).

The app follows the platform app's other conventions too (ADR 0045 §7): the same `cdk.json` feature
flags and CDK versions, every stack pinned to account 393764321955 (`-c account=` overrides it; a
profile for another account can't deploy by mistake) with termination protection, the platform's
tags and `SecureBucket`, and `scripts/ci-context.sh` for the CDK context.

## 5. GitHub OIDC roles (once per account)

The account has **one** GitHub OIDC provider (one per URL). The platform stack (`AcademorixInfraCi`,
PR #887) creates it first, so this stack takes its ARN; `scripts/ci-context.sh ci` finds it (the
SSM record the platform's `bootstrap.sh` writes, else the account's provider) with read-only calls,
and refuses credentials for another account. On your Mac in a checkout of `main`:

```bash
cd infra/video-analysis
pnpm install --frozen-lockfile
export AWS_PROFILE=academorix-admin
# staging and production share account 393764321955 today:
mapfile -t CTX < <(scripts/ci-context.sh ci staging,production)
pnpm exec cdk deploy AcademorixVideoCi "${CTX[@]}"
```

- The stages argument is required. In an account that runs only one stage pass only that stage
  (`ci-context.sh ci production`), so a production account never holds a staging role.
- If the account has no provider yet (the platform stack not deployed there), the script passes
  none: this stack then creates it, and the platform's `bootstrap.sh` finds it and passes its ARN
  instead. Never two providers.
- The outputs `CiRoleArn-staging` / `CiRoleArn-production` are the role ARNs for step 6.
- **Who can use a role.** `academorix-video-ci-<stage>` trusts exactly one OIDC subject, the
  repository's immutable subject plus the Environment and this workflow on `main`:
  `repo:academorix@298895523/academorix-legacy@1394036842:environment:<stage>:job_workflow_ref:academorix/academorix-legacy/.github/workflows/video-worker.yml@refs/heads/main`.
  Another workflow file, a branch, a fork or a pull request can't use it. GitHub only puts
  `job_workflow_ref` in the subject after the repository's OIDC subject customisation
  (`apps/academorix/help/src/internal/runbooks/infra-platform.md` §3: `use_immutable_subject=true` with the `repo`, `context` and
  `job_workflow_ref` claim keys). Do that step first, or the video deploy jobs get "Not authorized to
  perform sts:AssumeRoleWithWebIdentity".
- **What a role can do.** Assume only the CDK `deploy-role` and `file-publishing-role` of the GPU
  region (never the lookup role, which reads the whole account, nor the image-publishing role,
  which writes any repository); read its own stage's worker stack for `cdk diff`; push the worker image
  to its own ECR repository (production may also read staging's, to promote the same digest). No
  keys exist anywhere.

## 6. CI values in Infisical `/ci`

Infisical → project **academorix-legacy** → **Secrets** → environment **Staging** → folder **/ci** →
**Add secret**, then the same in environment **Production**:

| Name | Staging value | Production value |
| --- | --- | --- |
| `VIDEO_CI_ROLE_ARN` | output `CiRoleArn-staging` (step 5) | output `CiRoleArn-production` |
| `VIDEO_ENCORE_ROLE_ARN` | the `staging-aws` role ARN (step 3) | the `prod-aws` role ARN |

Infisical's GitHub sync copies them to the GitHub Environments `staging` and `production`. Check:
GitHub → repo → **Settings** → **Environments** → `staging` → both names are listed. (An earlier
version also used `BUDGET_ALERT_EMAIL`; the budget is the platform's now, which uses its own alert
email. Delete it from `/ci` if you added it.)

## 7. Callback secret (Encore)

The worker's calls are signed with keys derived from `VideoWorkerCallbackSecret`. The Batch job's
environment (visible to anyone who can describe the job, and in CloudTrail) holds only the job's
enrol token: it signs `start` and nothing else, the service accepts `start` once per Batch attempt
while Batch reports that attempt running, and answers the attempt's own key (in memory only) for the
rest. Nothing to set for this beyond the secret below.

1. Generate one value **per environment** on your Mac (`openssl rand -base64 32`), and paste it
   straight into Infisical (never into a file or chat).
2. Infisical → **academorix-legacy** → **Secrets** → folder **/services/backend** → add
   `VideoWorkerCallbackSecret` in **Development** (may stay empty: batch is never used locally),
   **Staging** and **Production**.
3. Sync to Encore (from the repo root):

   ```bash
   pnpm academorix secrets sync-to-encore dev local,dev,pr VideoWorkerCallbackSecret
   pnpm academorix secrets sync-to-encore staging env=staging VideoWorkerCallbackSecret
   pnpm academorix secrets sync-to-encore staging env=staging-aws VideoWorkerCallbackSecret
   pnpm academorix secrets sync-to-encore prod prod VideoWorkerCallbackSecret
   ```

**Do this before the backend change that declares the secret is deployed**: Encore refuses to
provision an environment while a declared secret is undefined (an empty value is fine). An empty
value keeps the batch runner unavailable (fail closed).

## 8. First deploy (staging)

GitHub CI is down repo-wide at the time of writing (2026-11-13): wait until it is back before
running or re-running the workflow.

Once the change is on `main`, the push runs `video-worker.yml`: tests → image (built and pushed to
ECR `academorix-video-worker-staging`, scanned on push) → `cdk diff` → `cdk deploy
AcademorixVideoWorker-staging`. To run it by hand: GitHub → **Actions** → **video-worker** → **Run
workflow** → branch `main`, env `staging`.

The deploy creates: the VPC (public subnets, no NAT), the S3 gateway endpoint, the Batch compute
environments (spot, then on-demand; 0 vCPU when idle), the queue `academorix-video-staging`, the job
definition `academorix-video-worker-staging`, the submit role `academorix-video-submit-staging`, the
weights bucket (and its access-log bucket) and the log group `/academorix/video-worker/staging` (30
days). No budget here: step 10.

## 9. Upload the model weights

> **Gate (CTO, 27 Nov 2026, ADR 0073): do not upload any weights yet.** The detector is the generic RF-DETR Small COCO
> checkpoint (`rfdetr-small-coco`); the football fine-tunes (v1, v2) are not shipped and are never uploaded. The weights go
> to the models bucket in me-central1 (Doha) once the Cloud Run job exists; this AWS section is kept for history (ADR 0045
> is superseded). Where the match video itself is stored is a separate bucket decision: `apps/academorix/help/src/internal/runbooks/video-storage.md`.

The image never contains weights. The worker downloads them at job start and refuses to run if
their sha256 differs from the job definition's `WEIGHTS_SHA256`.

```bash
shasum -a 256 ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth
# must print d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33
```

Bucket name: AWS console → **CloudFormation** (me-central-1) → stack
**AcademorixVideoWorker-staging** → **Outputs** → `WeightsBucketName` (the output
`WeightsUploadCommand` is the full command). Then:

```bash
AWS_PROFILE=academorix-admin aws s3 cp \
  ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth \
  s3://<WeightsBucketName>/models/rfdetr-small-coco/rf-detr-small.pth --region me-central-1
```

A new model later: upload under a new key, then deploy with `-c weightsKey=<key>
-c weightsSha256=<digest>` (and record it in `apps/academorix/help/src/internal/policies/third-party-models.md`, ADR 0042 rule 4).

## 10. The budget: the platform's AcademorixBudgets

The video worker's budget is one more component of the platform's budgets stack (`AcademorixBudgets`,
us-east-1, ADR 0044 §8 / ADR 0045 §8): one budget per `component` tag, alerts at 50 / 80 / 100% and on
the forecast to the platform's alert email, and the platform already activates the `component`, `env`
and `app` cost allocation tags. Every resource here is tagged `component=video-worker`.

The platform's `infra/platform/src/config.ts` lists `video-worker` in `COMPONENTS` with a default of
US$150 a month (`DEFAULT_COMPONENT_BUDGET_USD`; `-c budget.video-worker=<amount>` changes it). The
platform app's next deploy (after `/approve`) creates the budget `academorix-video-worker`. Until it
is deployed the account budget covers the video worker. The Video Analytics allowance is wired
(each GPU job reserves videos before it starts), but it meters only while `ai.video.allowance` is
on: turn that on for an academy before switching it to "batch", or its jobs run unmetered.

## 11. Check the budget

AWS console → **Billing and Cost Management** → **Budgets** → `academorix-video-worker`: limit US$150 /
month, alerts at 50%, 80% and 100% (and the forecast) to the platform's alert email. A budget alerts;
it does not stop anything. What stops spending is the service: "batch" needs the allowance, an
academy has at most two GPU jobs open, and `maxVcpus` (16 per compute environment, two
environments) is the hard ceiling.

## 12. Turn the runner to `batch` (staging) and smoke test

> **History only.** `"batch"` is refused by the service whatever is wired (`video_batch_runner_refused`,
> the Doha blur rule of 28 Nov 2026: no runner outside Doha reads an original, and video is never
> processed on AWS). Steps 12 and 13 describe the superseded design; do not run them. The pilot's
> switch is `apps/academorix/help/src/internal/runbooks/vision-pilot.md`.

1. Operator console (`staging.ops.academorix.com`) → **Flags** → `video.analysis.runner` → global
   override **`batch`** → reason "video worker smoke test".
2. On a test academy with `video.analysis` on, as a coach: start an analysis for a fixture and
   upload a short clip (1–2 minutes).
3. Watch: AWS console → **Batch** → **Jobs** → queue `academorix-video-staging` (RUNNABLE →
   STARTING → RUNNING → SUCCEEDED; the first job waits a few minutes for an instance and the image).
   Logs: **CloudWatch** → **Log groups** → `/academorix/video-worker/staging` (step names and codes
   only).
4. The match moves to "review" in the console. The job's GPU seconds and credits show on the match.
5. If the upload answers "The batch video runner isn't set up…": the callback secret is empty, or
   the environment isn't `staging`/`production`, or the service has no AWS runtime identity. If it
   answers "The batch video runner needs the Video Analytics allowance…": the allowance isn't wired
   in this build (the allowances lane; see the top of this runbook). If it answers "This academy
   already has 2 analyses waiting for a GPU": the per-academy cap; wait for one to finish. If the
   job fails at submit with `AccessDenied`: step 3's ARN doesn't match the role the service runs
   under. Set the flag back to `fake` while you look.
6. To switch off at any time: set `video.analysis.runner` back to `fake` (jobs already submitted
   finish or time out; nothing new is sent).

## 13. Production

1. Steps 3, 6 and 7 for production (if not done), and step 2 if production is another account.
2. GitHub → **Actions** → **video-worker** → **Run workflow** → branch `main`, env **prod**. The run
   opens the issue **Approve production: video-worker `<sha>` video-worker → AWS production** (the
   shared gate `.github/workflows/approve-production.yml`, as `infra-platform.yml` and `backend.yml`
   use; `apps/academorix/help/src/internal/runbooks/ci.md` "Production approval"). Read it and comment exactly `/approve` (or
   `/deny`). Then the job promotes the image staging built for that commit (same digest, never
   rebuilt) and deploys `AcademorixVideoWorker-production`. No answer in 24 hours is a no.
   (`apps/academorix/help/src/internal/runbooks/ci.md` "What is gated" gets the row: `video-worker.yml` | Run workflow, `env` =
   `prod` | `deploy-production`.)
3. Step 9 with the production stack's bucket.
4. Operator console (`ops.academorix.com`) → **Flags** → `video.analysis.runner` → `batch`, only
   after the video DPIA is signed.

## Costs

| Item | Idle (no video) | Per video hour |
| --- | --- | --- |
| Batch compute environments | US$0 (0 vCPU) | — |
| GPU `g6.xlarge`, on demand (US$0.988/h in me-central-1) | — | US$0.40–1.48 (0.4–1.5 GPU hours) |
| GPU `g6.xlarge`, spot (assumed ~US$0.40/h; check the Spot price history) | — | US$0.16–0.60 |
| Start-up per job (instance boot, ~8 GB image pull, weights), ~7 min | — | ~US$0.05 spot / ~US$0.12 on demand |
| EBS 100 GB gp3 + public IPv4 while running | — | ~US$0.02 |
| S3 → GPU transfer (same region) | — | US$0 |
| ECR (two repositories, ≤ 20 images each, shared layers) | ~US$1–3 / month | — |
| Weights bucket (+ its access-log bucket), logs, VPC, S3 gateway endpoint | < US$0.50 / month | — |
| **Total** | **~US$1.5–3.5 / month** | **~US$0.25–0.70 spot, ~US$0.55–1.60 on demand** |

GPU hours per video hour: 1.5 is the planning figure (`cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md`
§7, conservative); RF-DETR Small at 5 analysis frames a second on an L4 should need about 0.3–0.5.
The real figure is measured by the first staging jobs: each result reports the GPU seconds the job
actually used (`video_jobs.gpu_seconds`). At the planning figure on demand, US$150 a month buys
about 90 video hours.

## The Doha CPU job (Cloud Run, me-central1; ADR 0073)

ADR 0073 supersedes the GPU path above for children's footage: GCP me-central1 (Doha) has no GPU, so
one runner is a **CPU Cloud Run job in me-central1**: on it, the footage is stored and processed in
Doha. Since the owner's EU GPU decision (27 Nov 2026) there is a second runner, the GPU job in the EU
("The EU GPU job" below); storage stays in Doha either way. Everything below is code and docs only:
nothing is applied, no job exists, and every flag stays `"fake"`.

**What exists in code (step 3, ACA-847 / ACA-2269):**

| Piece | Where | State |
| --- | --- | --- |
| Runner `"cloudrun"` (match analysis) | `services/academorix/coaching/video-analysis/src/modules/cloudrun/services/cloudrun-runner.service.ts`, `cloudrun-client.ts`, `cloudrun-config.ts` | Refused unless the server reads `video.privacy.assessmentSigned` as on, the environment has its job in `VIDEO_CLOUD_RUN_JOB_BY_ENV_NAME` (empty; validated to me-central1 at load), the callback secret and a GCP runtime identity, and the Video Analytics allowance is registered. |
| Other kinds on the same job (ADR 0073 decision 13) | `kind-jobs.ts`, `kind-loaders.ts`, `kind-jobs-rules.ts`; `CloudRunClipRunner` (`video.highlights.runner`, `video.trialDay.runner` for clips), `CloudRunSkillRunner` (`video.skills.runner`), a trial day's analysis (`video.trialDay.runner`) | The same refusals per kind flag. One `video_jobs` row per job with its `kind`; `start` answers the kind and serves that kind's one file; a clip job may write `<clip or reel id>.mp4` only for ids its own spec names, copied into the highlight / trial slots when the result loads (`files.storeVideoJobOutput`). A clip cut needs the match or trial session analysed on this job (the worker re-runs it for the boxes and refuses `tracks_mismatch` if the tracks differ). Skills answers `engine_not_configured` until the pose weights are on the image. |
| Footage-minute metering (decision 14) | `video_jobs.footage_seconds` / `footage_minutes` (migration 11), `metering-rules.ts`, Ops "Video analysis runs" | Per job, the catalogue's `ceil_minute_min10`; a match and a trial day's analysis are metered (and reserve on the allowance), other kinds 0, the fake never. The two rates are platform settings with no default (`video.metering.footageMinutePrice`, `video.metering.cloudRunMicrosPerHour`): unset, Ops shows minutes and seconds and "No price set". |
| Run / poll / cancel | Cloud Run Admin API v2 (`jobs.run` with overrides: task count 1, the attempt timeout, the job id, the academy's public id, the callback URL, the enrol token), execution read and cancel | The service's own runtime service account from the metadata server; no key. The `video-batch-poll` cron also settles lost callbacks, failures (`timeout` / `cancelled` / `worker_failed`) and deadlines for Cloud Run executions. |
| Signed callback | `POST /video/worker/callback`, unchanged | `start` is accepted once per task attempt while Cloud Run reports the execution running (attempt = retries + 1); a pending execution answers 503 (the worker retries). |
| CPU image | `workers/academorix/vision-worker/Dockerfile.cpu`, `requirements-cpu.txt` | No CUDA, no NVIDIA library (PyTorch CPU wheels); ffmpeg is Debian's **GPL** build (a hosted subprocess, never distributed); tini; weights from the Doha models bucket with the job's own service account (`WEIGHTS_STORE=gcs`), SHA-256 checked. |
| Detector backends | `worker/detectors/backends.py` (`ACADEMORIX_DETECTOR_BACKEND`: `torch`, `onnx`, `onnx-int8`, `openvino`; `ACADEMORIX_CPU_THREADS`) | The artifact is exported at job start from the verified checkpoint into the job's temporary directory. INT8 = ONNX Runtime dynamic quantisation on MatMul / Gemm (no calibration frames; static INT8 was refused, see below). The image defaults to `torch` until the benchmark picks. |

**Parity (measured on build box 1, 27 Nov 2026; `src/worker/detectors/__tests__/export_parity_test.py`, synthetic frames, no
footage):** Xeon Platinum 8488C, 8 threads, rfdetr 1.12.1, the generic COCO Small weights, 8
synthetic scenes, 169 reference detections from PyTorch.

| Backend | Matched (same class, IoU ≥ 0.7) | Largest score difference | Bar (`PARITY`) |
| --- | --- | --- | --- |
| `onnx` (fp32) | 169 / 169 | 0.0002 | 100 %, 0.01 |
| `openvino` (bf16 hint) | 169 / 169 | 0.072 | 95 %, 0.12 |
| `onnx-int8` (dynamic) | 165 / 169 (97.6 %) | 0.129 | 85 %, 0.2 |
| static INT8 (rfdetr QDQ, synthetic calibration) | 1 / 33 | — | refused, not offered |

Parity is not speed and not accuracy on real footage.

**Speed (fps per stage, minutes per 60-minute match): UNMEASURED.** `measured-on-box: false`. The
CTO ruling allows the CPU benchmark only on the licensed adult clip of ADR 0042, and that clip is on
the owner's Mac only (`~/.cache/academorix/video-samples/`), not on the build box and not in the
repo; no footage was downloaded. The numbers below stay empty until the owner step runs.

| Backend | Prepare (s) | Decode fps | Detect fps | Track (s) | OCR (s) | Whole fps | Est. min / 60-min match |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `torch` (PyTorch CPU) | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured |
| `onnx` | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured |
| `onnx-int8` | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured |
| `openvino` (bf16) | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured | unmeasured |

The planning estimate stays ADR 0073's (about 1 to 2.8 hours per match on 8 vCPU, never measured).

**Owner step: the CPU benchmark on the licensed adult clip (your Mac, ~10 minutes).** Once the
branch `feat/vision-engine-phase2-2026-11-27` is on GitHub:

```bash
cd ~/Projects/figentra/products/academorix-legacy
git fetch origin feat/vision-engine-phase2-2026-11-27
git worktree add ../academorix-vision-bench origin/feat/vision-engine-phase2-2026-11-27   # once
cd ../academorix-vision-bench/workers/vision/video-analysis
~/.cache/academorix/video-venv/bin/python -m pip install onnx==1.23.2 onnxruntime==1.32.0 openvino==2026.4.1
~/.cache/academorix/video-venv/bin/python -m worker.evaluation.cpu_bench \
  --video ~/.cache/academorix/video-samples/sample-adult-football-17s.webm \
  --licence ~/.cache/academorix/video-samples/LICENCE.txt \
  --weights ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth \
  --licensed-adult-clip --threads 8 --out ~/.cache/academorix/video-samples/cpu-bench.json
```

It runs the whole pipeline once per backend on the CPU only (PyTorch pinned to the CPU, 8 threads =
a Cloud Run job's vCPUs) and writes numbers only (`cpu-bench.json`: stage seconds, frames a second,
estimated minutes per 60-minute match, CPU model). Send the file to the lane; the table above is
filled from it, marked as measured on an Apple CPU (Cloud Run's CPU is x86 and can't be chosen).
For x86 numbers instead, copy the clip and its `LICENCE.txt` into the build box worktree's
gitignored `workers/academorix/vision-worker/.bench/samples/` and ask the lane to run the same command there.

**Not built or applied yet (later steps, owner or CI):** the Artifact Registry repository and the
Cloud Run job in me-central1 (Terraform in `infra/gcp-app`), the job's own service account and the
`run.jobs.runWithOverrides` / execution read and cancel grant for the Encore service account on that
job only, the models bucket in me-central1 with the weights uploaded, the CI workflow that builds and
pushes `Dockerfile.cpu`, the PaddleOCR recogniser in the cloud job (the GPU image lacks it too), the
cost per job at CPU prices (the operator view names `"cloudrun"` runs and counts them as not
priced until the me-central1 rate is read, ACA-907).

## The EU GPU job (Cloud Run, europe-west4; ADR 0073 addendum)

Owner decision 27 Nov 2026 (FIG-88): GPU processing in the EU, a US fallback, always disclosed; stored
data stays in Doha. Infrastructure: `infra/gcp-vision/gpu.tf` and `apps/academorix/help/src/internal/runbooks/gcp-vision.md` section 10
(branch `feat/vision-gcp-infra-2026-11-27`). Everything below is code and docs only: nothing is applied,
no job exists, every runner flag stays `"fake"` and both new switches stay off.

**What exists in code (ACA-847 / ACA-2269):**

| Piece | Where | State |
| --- | --- | --- |
| Runner `"cloudrun-gpu"` for every kind (`video.analysis.runner`, `video.highlights.runner`, `video.skills.runner`, `video.trialDay.runner`) | `runner-choice.ts`, `cloudrun-config.ts` (`gpuRuntime`, `cloudRunSelection`), the same `CloudRunJobRunner` | Refused unless the server reads `video.privacy.assessmentSigned` **and** `video.privacy.gpuTransferAssessed` (mirrors `gpu_transfer_assessed`), the environment has its GPU job ids in `services/platform/service-kit/env-config.ts` `VIDEO_GPU_JOBS_BY_ENV_NAME` (empty; project id, project number, job name, all public) and the allowance is registered. Job rows store `"cloudrun-gpu"` |
| US fallback | `video.gpu.usFallback` (global, off) | Off: the EU job only. On: the US job when the EU job refuses a run for capacity (429, `RESOURCE_EXHAUSTED`, `UNAVAILABLE`; never a permission error), or while the EU job isn't wired |
| Regions | `cloudrun-client.ts` | The CPU job may only be in me-central1; a GPU client only in europe-west4 or us-central1, asked for exactly; an execution is accepted only under its own job, region and the project id or the configured project number |
| Signed URL | `batch-runner.ts` `start` / `input` (`attemptInput`), `services/platform/files/src/modules/files/functions/video-job-ttl.function.ts` | Every worker link lives 15 minutes, the CPU job's included (V4; a read that outlasts it asks `input` again). The GPU job's one GET is of the head-blurred copy in `derived/` (the Doha blur pass, below), never the original; only the Doha CPU job is given links of `raw/`. Signed keylessly by the API's service account (IAM `signBlob`) |
| Worker | `worker/batch.py` signed-url mode, `Dockerfile.gpu` | One https Cloud Storage URL only, read into `/scratch` (RAM), TMPDIR there too, only `result.json` and a clip job's MP4s uploaded (never to `raw/`), every entry under `/scratch` deleted in a `finally` (also on SIGTERM). `/scratch` must be a mounted volume (`os.path.ismount`): a plain directory of the image's disk stops the job before `start`, so nothing is read |
| Disclosure | `processing-place.ts` (`processedIn`), `processed-in-reads.ts`, `ProcessedInNotice` (console, mobile) | "Analysed on secure servers in the EU" (or "in the US") beside every video analysis output: match review (only with results), the phone's results, who is who and family summary, highlight reels, skills scores and boards, trial-day sessions, trialists and clips; only from the succeeded run whose result is shown; nothing for Doha, the demo engine or a run that has not succeeded. The second line says the video stays stored in Qatar (Doha) |
| Build-context guard | `workers/academorix/vision-worker/.dockerignore`, `src/worker/__tests__/build_context_test.py` | No footage, weights, data or `.env*` file can reach any worker image; Dockerfiles copy code only |

**An unused grant to remove later.** `infra/gcp-vision/storage.tf` (branch `feat/vision-gcp-infra-2026-11-27`)
gives the GPU job's account `roles/storage.objectCreator` on the Doha video bucket's `derived/` prefix ("gpu job
writes job outputs only"), and `gpu.tf`'s header says it writes `result.json` there. The worker never uses it: in
signed-url mode everything it uploads goes through the API's signed PUT URLs to the job's outputs, and its own
identity writes nothing. The grant is removable (with its check in `__tests__/vision.tftest.hcl`) on the infra branch;
this branch changes no Terraform.

**Weights in images: none.** No image ships model weights. The generic RF-DETR Small COCO checkpoint
(Apache-2.0, ADR 0042 and 0073) is downloaded at job start from the Doha models bucket and checked against
`WEIGHTS_SHA256`.

**Owner steps (in order, after the infrastructure steps of `apps/academorix/help/src/internal/runbooks/gcp-vision.md` section 10):**

1. The signing permission for the API's runtime account (keyless V4 URLs need `iam.serviceAccounts.signBlob`
   on itself): `apps/academorix/help/src/internal/runbooks/gcp-vision.md` section 10, "Owner steps" item 3 (check first whether Encore's
   account already has it).
2. A pull request fills `VIDEO_GPU_JOBS_BY_ENV_NAME` for the environment with the public ids the infra
   outputs give (project id, project number, `academorix-vision-gpu`).
3. CI builds `Dockerfile.gpu` and pushes it to the EU repository; the job pins the digest (infra).
4. Sign the DPIA addendum (`apps/academorix/help/src/internal/policies/dpia-video-analysis.md` section 17a), approve the redrafted B12 and
   the v1.1 processing addendum's video items, make the new consent text version live.
5. **Hard precondition, not advice (owner / CTO ruling, 28 Nov 2026; ADR 0073 phase B decision 10):** the
   Doha face-blur pass has met its measured head recall threshold on the synthetic evaluation set — a
   threshold the CTO sets (the repository defines none), recorded on ACA-2506 with the evaluation set's
   version, the blur version, the measured recall and the date. Without that record for the blur version
   deployed, no one turns the GPU switch on, in any environment. The production GPU stays off globally.
6. Only then an operator sets `video.privacy.gpuTransferAssessed` (and `video.privacy.assessmentSigned`),
   then one runner flag to `"cloudrun-gpu"` in staging first; `video.gpu.usFallback` only if counsel keeps
   the US.

## The Doha blur pass (ADR 0073 phase B)

- Job kind `blur`, always the Doha CPU job; no flag of its own. A GPU job waits on it (held, no
  execution) and starts only once the blur succeeded; the API then signs ONE 15-minute GET of the
  blurred copy (`derived/<tenant>/<blur job>/<attempt>/blurred.mp4`), never the original in `raw/`.
- Codes: a GPU job failed `blur_unavailable` had no usable blur (missing, failed, expired, another file
  or an old version); a blur job failed `blur_version_unknown` ran a worker image whose blur table
  differs from the service's (deploy the matching image, never edit the parameters in place).
- Copies live 20 hours, then the 10-minute poll removes them (`sweepBlurs`); the bucket's 2-day
  lifecycle on `derived/` (covers the GPU deadline) is the backstop.
- Outputs of every job are create-only signed PUTs under `derived/…/<attempt>/`; a 412 from GCS means
  something tried to overwrite an output and is a bug to report, not to retry around.
- Consent (V3): a match job keeps the consent it ran under (`video_jobs.consent_record`, read when the
  job was created and again at the worker's start; ids, shirt numbers and a count). The worker's spec
  lists only the consented players' numbers (`squadNumbers`; empty means no number of ours is kept). A
  trial upload with no consented trialist answers "No trialist on this session has a video consent
  yet" and is analysed once one has: ask the front desk to record the consent, then complete again.
- Links and stopping (V4): every worker link lives 15 minutes; a log line `video-batch: input refused`
  means a refresh was refused (the job settled, or the runtime moved to another attempt) and the job
  fails `input_unavailable`. A stop (timeout, cancel) ends the worker within 10 seconds of SIGTERM; a
  task that outlives that is a bug to report.
- Kill switches (ADR 0073 phase B decision 12): `start`, `input`, `outputs` and a succeeded `complete`
  read the academy's switch for the job's kind, `video.privacy.assessmentSigned` and, for a GPU job,
  `video.privacy.gpuTransferAssessed`. Off: 409 `{ "error": "stopped", "code": "switched_off" }`, the
  execution cancelled, the job failed `switched_off` (outputs removed, videos given back, no result
  loaded); the worker logs `video-batch: <action> refused (status 409)` and stops. Unreadable flags: 503,
  the worker retries.
- Held GPU jobs: released once (a conditional update claims the run, so the blur's result and the poll
  can't both start it); never released while a switch is off (failed `switched_off`); a held job with no
  stored spec an hour after it was created is failed `held_spec_missing` by the poll, its videos given
  back.
- Consent withdrawal (decision 11): every blurred copy and job output that can show the athlete is
  deleted at once, the open jobs of those matches (or of the athlete's skills attempts) are cancelled
  `cancelled`, and the purge is audited `video_match.consent_purged` (ids and counts).

## For the DPIA

Facts for `apps/academorix/help/src/internal/policies/dpia-video-analysis.md` and the guardian text B12 (both edited by their own
owners; this section is the source). They describe the GCP design of ADR 0073 and its EU GPU addendum
(owner decision 27 Nov 2026, FIG-88): **storage in Doha, processing in Doha (CPU) or the EU (GPU), a US
fallback off by default, always disclosed.** Nothing is live: every runner is `"fake"` until the owner
signs the assessment.

- **Storage location:** GCP `me-central1` (Doha) only. The raw video (`raw/` in the Doha video bucket),
  each job's outputs (`result.json`, and for a clip job the MP4s its own spec names) and the model
  weights (the Doha models bucket) are stored there and nowhere else. There is **no bucket, disk or
  database outside Doha**: the EU Artifact Registry repository holds the worker image (code only: no
  footage, no weights, no personal data).
- **Processing location:** either the CPU Cloud Run job in `me-central1` (runner `"cloudrun"`: stored
  and processed in Doha), or the GPU Cloud Run job in `europe-west4` (the Netherlands, runner
  `"cloudrun-gpu"`). The GPU job in `us-central1` is a declared fallback only: off unless an operator
  turns `video.gpu.usFallback` on, and then used only when the EU job is not wired or refuses the run
  for capacity. `"cloudrun-gpu"` is refused unless both `video.privacy.assessmentSigned` and
  `video.privacy.gpuTransferAssessed` are on (the transfer assessment for EU / US processing).
- **Disclosure:** every analysis read carries the server's `processedIn` (`doha`, `eu`, `us`, or null
  for the demo engine); the console and the app say "Analysed on secure servers in the EU" (or "in the
  US") wherever such a result or its analysis is shown. The privacy notice and the DPA name the
  processing place ([PUBLISH WHEN VIDEO GOES LIVE] items of the v1.1 processing addendum draft).
- **Transient processing (GPU job):** at its signed `start` the worker gets one short-lived V4 signed
  URL (15 minutes, signed keylessly through IAM `signBlob` by the API's own service account) for the
  head-blurred, soundless copy of its job's video in `derived/`, made first in Doha by the blur pass
  (DPIA section 17b); never a URL of the original in `raw/`, which only the Doha CPU job reads. The GPU
  job's own service account can read no video (no grant on `raw/`).
  The worker streams the video into `/scratch`, an in-memory `emptyDir` (RAM only, part of the task's
  32 GiB, never a disk), analyses it, uploads `result.json` (and a clip job's named MP4s) to Doha
  through 15-minute signed PUT URLs, and deletes everything under `/scratch` in a `finally` block,
  success or failure, also when Cloud Run stops the task (SIGTERM under `tini`, the same handler). The
  instance's end clears the volume in any case.
- **Transient processing (CPU job):** the same protocol inside Doha (15-minute signed GET URL, asked
  again while a read outlasts it, a temporary directory on the task's in-memory filesystem, deleted when
  the job ends).
- **What the worker never gets:** an athlete id, a name, a face crop, a photo, bucket credentials or a
  URL anyone could open later. The execution's environment has the job id, the academy's public id,
  the callback URL and the job's enrol token, which can start the job once per Cloud Run task attempt;
  the key for the rest of the attempt comes back over HTTPS and is held in memory only.
- **Logs:** Cloud Logging for the job, step names and error codes only (no URL, no spec field, no
  result number, no video content).
- **Retention of outputs:** everything a job writes is deleted when the job settles, whatever the
  outcome, except a succeeded blur job's `blurred.mp4`, kept 20 hours for its GPU job (the 2-day
  lifecycle on `derived/` is the backstop); the poll's sweep deletes outputs again 20 minutes later
  (after the last upload URL expired) and records it; deleting a match, a trial session or a skills
  attempt deletes its jobs' outputs and its blurred copies; a consent withdrawal (`video`,
  `video_analysis`, `skills_challenges`) deletes at once every blurred copy and job output that can show
  the athlete and cancels the open jobs that can (never left to the 2-day lifecycle; ADR 0073 phase B
  decision 11); erasing an academy deletes its `raw/<tenant>/` and
  `derived/<tenant>/` prefixes. Raw video 30 days after upload (ADR 0041); derived numbers per the academy's
  retention.
- **Model weights:** the generic RF-DETR Small COCO checkpoint (Apache-2.0, ADR 0042 and 0073), stored
  in the Doha models bucket and downloaded by the job at start (SHA-256 checked); never baked into an
  image (the build-context guard `workers/academorix/vision-worker/src/worker/__tests__/build_context_test.py` fails if weights,
  footage or an `.env` file could reach an image). Not personal data.
- **Training and evaluation:** none on academy footage until that use has its own consent purpose and
  its own DPIA row (ADR 0073).
- **Access:** the API's runtime service account may run the jobs with overrides and read or cancel
  their executions, nothing else, and nobody else may (authoritative job policies, `infra/gcp-vision`).
  CI deploys keylessly (workload identity federation).
- **Sub-processor:** Google Cloud (Cloud Run, Cloud Storage, Artifact Registry, Cloud Logging):
  storage in `me-central1`; processing in `me-central1` or `europe-west4`, and `us-central1` only as the
  declared fallback.

*History:* the AWS Batch design of ADR 0045 (sections 1 to 13 above) stored video in AWS `me-central-1`
and named `eu-west-1` (Ireland) as a processing fallback, with an encrypted EBS volume and CloudWatch
logs. It was never applied and is superseded; none of its facts describe the system today.
