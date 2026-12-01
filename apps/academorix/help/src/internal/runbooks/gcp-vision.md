# Vision engine on Google Cloud: video store and CPU job in Doha, GPU job in the EU (ACA-847, ACA-841, ACA-2269)

Status: **code only, nothing applied, every switch off.** The Terraform root `infra/gcp-vision` describes
the match video store and the CPU analysis job for phase 2 of the vision engine (CTO ruling, 27 Nov; the
phase-1 report's gaps G-1, G-2 and G-12). Nothing exists in any project until the owner has run the
bootstrap (section 3), set the switch `GCP_VISION_APPLY` (section 5) and, for production, signed the video
DPIA and answered `/approve`. The GPU job in the EU (section 10, owner decision 27 Nov, FIG-88) follows the same
gate and needs, in production, the owner's signed EU / US processing addendum as well.

Binding rules this root keeps (and `packages/academorix/cli/__tests__/ci/infra-gcp-vision.test.mjs` plus
`infra/gcp-vision/__tests__/vision.tftest.hcl` check):

- **Stored in Doha only.** Children's footage, job outputs, weights and keys are stored in GCP `me-central1`,
  nowhere else. The root refuses any other storage region in every environment, staging included, and the
  bootstrap has no region option.
- **Processed in Doha (CPU) or the EU (GPU).** Owner decision 27 Nov (FIG-88): GPU processing outside the
  Middle East is allowed and **always disclosed**. The GPU job runs in `europe-west4` only, with
  `us-central1` as the one declared fallback (off by default). It stores nothing there and reads only a
  signed URL of the blurred `derived/` object: the face-blur pass runs in Doha before anything leaves, and
  `enable_gpu_job` stays off until that pass is in (owner / CTO ruling, 28 Nov; section 10).
- **Off by default.** Every resource sits behind an `enable_*` switch that defaults to `false` and is
  `false` in both tfvars. Production creates nothing before `assessment_signed = true` (the owner's signed
  video DPIA).
- **No real children's footage in this phase.** Staging takes synthetic or licensed adult footage only.
- **Detector weights:** the generic licensed RF-DETR Small weights (COCO, Apache-2.0). The football
  fine-tunes v1 and v2 are never deployed; validation refuses a `football` key and the v2 checksum.

## 1. What the root makes (once switched on)

| Switch | Resources | Notes |
| --- | --- | --- |
| `enable_video_store` | bucket `<project>-vision-video`, KMS key `vision-video`, the bucket's IAM policy | needs `encore_service_account` and `upload_origins` |
| `enable_eval_bucket` | bucket `<project>-vision-eval`, KMS key `vision-eval`, an empty IAM policy | nobody is bound until the evaluation job exists (G-12) |
| `enable_registry` | Artifact Registry `academorix-vision` (docker, me-central1, immutable tags) | cleanup: keep the 10 newest, delete others after 30 days |
| `enable_models_bucket` | bucket `<project>-vision-models` (versioned), KMS key `vision-models` | the weights file, uploaded by the owner (section 6) |
| `enable_worker_job` | Cloud Run job `academorix-vision-worker`, its IAM policy, the worker's grants | needs the four switches above, an image by digest, the callback URL and the weights |
| `enable_gpu_registry` | Artifact Registry `academorix-vision-gpu` (docker, **europe-west4**, immutable tags) | the GPU image: code only, no footage, no weights |
| `enable_gpu_job` | Cloud Run job `academorix-vision-gpu` in **europe-west4** (NVIDIA L4), its IAM policy, the GPU account's grants | needs `enable_worker_job` (the CPU job stays as the second runner), the GPU registry and `gpu_worker_image` by digest |
| `enable_gpu_us_fallback` | the same job in **us-central1** | off by default; needs `enable_gpu_job` |

The key ring `academorix-vision` (me-central1) exists while any bucket does.

### Buckets

All three: `me-central1`, CMEK (one key per bucket, rotated every `kms_rotation_days`, 90 by default),
uniform bucket-level access, public access prevention **enforced** (no public URL can exist), no
`force_destroy`. The IAM policies are **authoritative**: exactly the members below; a member added by hand is
removed on the next apply and shows in the plan.

| Bucket | Versioning, soft delete | Lifecycle | CORS |
| --- | --- | --- | --- |
| video | off, 0 days: a deletion is final at once (retention, consent withdrawal, academy erasure) | `raw/`: deleted at `raw_retention_days` (30, never more: a backstop to the app's 30-day timer); `derived/` (the face-blurred copy and `result.json`): deleted at `derived_retention_days` (2, so the blurred copy outlives the GPU deadline, `gpu_task_timeout_hours` × (`max_retries` + 1), which validation checks; ADR 0045 section 2, outputs never outlive the job); anything else: deleted at 30 days; incomplete multipart uploads aborted after 1 day | PUT from `upload_origins` only (exact origins; Cloud Storage CORS takes no partial wildcard) |
| eval | off, 0 days | everything deleted at `eval_retention_days` (30, never more) | none |
| models | on (weights are not personal data; a swap can be rolled back) | noncurrent versions beyond 3 deleted | none |

Object layout of the video bucket (the contract for the GCS adapter, G-1):

```text
raw/<academy>/<match>/<file>               uploaded match video (resumable session the API opened)
derived/<academy>/<job>/<attempt>/<file>   one attempt's outputs: the face-blurred copy and result.json (ADR 0045), each by an API-signed PUT URL
```

### Identities and grants (no project-wide role anywhere)

| Who | On what | Role (permissions) | Condition |
| --- | --- | --- | --- |
| API (Encore's runtime account) | video bucket | `academorixVisionApiUploads` (objects create, get, delete, list) | `raw/` only (and the bucket itself, where listing is checked) |
| API | video bucket | `academorixVisionApiResults` (objects create, get, delete): create backs the signed PUT URLs for the blurred copy and `result.json`, get the GPU job's signed GET of the blurred object, delete the cleanup | `derived/` only |
| API | the job `academorix-vision-worker` only | `academorixVisionJobRunner` (`run.jobs.runWithOverrides`, `run.executions.get`, `run.executions.list`) | that one job (resource-level policy) |
| worker `academorix-vision-worker@` | video bucket | `roles/storage.objectViewer` (kept, unused by the read path: "Reading and writing by signed URL" below) | `raw/` only |
| worker | models bucket | `roles/storage.objectViewer` | the bucket holds weights only |
| Cloud Storage service agent | each bucket key | `roles/cloudkms.cryptoKeyEncrypterDecrypter` | that key only |
| API | the GPU jobs `academorix-vision-gpu` (EU, and US when on) | `academorixVisionJobRunner` | each job (resource-level policy) |
| GPU account `academorix-vision-gpu@` | video bucket (Doha) | **none** | it reads a signed URL of the blurred `derived/` object and writes `result.json` by a signed PUT URL; both carry the API's grants |
| GPU account | models bucket (Doha) | `roles/storage.objectViewer` | the bucket holds weights only (not personal data) |

The worker's and the GPU account are made by the owner's bootstrap **with no role**; everything they have is
in the table. Neither creates anything in the video bucket with its own identity: every `derived/` object
arrives through a V4 signed PUT URL the API mints per attempt (signed with `x-goog-if-generation-match: 0`,
so a URL can only create, never overwrite). The API's grants exist from `enable_video_store`; the worker's only with `enable_worker_job`;
the GPU account's only with `enable_gpu_job`.

### The job

A Cloud Run **job** (no service: nothing can call into it): 8 vCPU / 32 GiB (the Cloud Run jobs maximum),
one task per match (the tracker needs the frames in order), task timeout `task_timeout_hours` (12; Cloud Run
allows up to 168 hours for a CPU task), `max_retries` (1; 0 to 10), second-generation environment, the
image pinned by digest from `academorix-vision`. Its environment holds plain settings only:
`VIDEO_CALLBACK_URL`, `VIDEO_BUCKET`, `VIDEO_RAW_PREFIX`, `VIDEO_DERIVED_PREFIX`, `VIDEO_SCRATCH_DIR`,
`WEIGHTS_BUCKET`, `WEIGHTS_KEY`, `WEIGHTS_SHA256`. Its working space is an in-memory `empty_dir` at
`/scratch` (`VIDEO_SCRATCH_DIR`, `cpu_scratch_gib`, 12 GiB of the 32 GiB, never above 16; RAM, never a
disk): the raw copy and the face-blurred copy of one attempt, deleted at the end. The API passes `VIDEO_JOB_ID`, `VIDEO_TENANT_ID` and `VIDEO_ENROL_TOKEN` per
execution in the run overrides, as `BatchRunner` does today.

**The callback secret is not mounted.** ADR 0045 section 3 (safety review, 13 Nov) keeps
`VideoWorkerCallbackSecret` inside Encore: the job's environment carries only the per-job enrol token, which
signs `start` for one attempt. Mounting the master secret in the job would undo that, so the root creates no
secret and no secret reference.

**Reading and writing by signed URL.** The CPU job reads the one `raw/` object of its attempt through
**15-minute V4 signed GET URLs the API mints** (keylessly, as Encore's runtime account, through IAM
`signBlob`) and answers in the worker's signed `start` (`services/platform/files` `videoJobInputUrls`, TTL
900 s); a read that outlasts them asks again with the signed `input` call, which re-checks the job and the
kill switches before it mints fresh ones. The worker runs in `VIDEO_SOURCE=parts` (its default on this job):
it has no mode that reads the bucket with its own identity (`SOURCES = ("parts", "signed-url")` in
`workers/academorix/vision-worker/src/worker/batch.py`). It runs the face-blur pass in Doha and writes the blurred copy
and `result.json` under `derived/` through V4 signed PUT URLs the API mints (create only,
`x-goog-if-generation-match: 0`; ADR 0045 section 2); it holds no create grant of its own.

**The worker's `objectViewer` on `raw/`: kept for now, not relied on.** No code path uses it, so it is not
a fallback either: if the API cannot sign (the `signBlob` permission, section 10 owner step 3), the job gets
no input and fails, whatever this grant says. It stays only because removing it is a reviewed Terraform
change (the `video_bindings` entry in `storage.tf`, its checks in `__tests__/vision.tftest.hcl` and the guard
`packages/academorix/cli/__tests__/ci/infra-gcp-vision.test.mjs` "the worker reads raw/ only"), not a documentation one, and it is
narrow: `raw/` of the Doha bucket only, read only, and only while `enable_worker_job` is on. Least privilege
says remove it: the follow-up is recorded on ACA-2506, for after the first staging run has proven the
signed read path.

## 2. CI: plan on pull requests, apply only on the owner's switch

`.github/workflows/infra-gcp-vision.yml` (kept apart from `infra-gcp.yml`):

- **Pull request:** `test` (terraform fmt, validate, `terraform test` with a mocked provider, shellcheck,
  bootstrap dry run) and `plan` per environment with the read-only `tf-vision-plan`, posted as a sticky
  comment. Skipped with a notice until the environment is bootstrapped.
- **Push to main, switch on** (`GCP_VISION_APPLY` is `true`): `apply-staging` → `approve-production` (track
  `gcp-vision`) → `apply-production` (Environment `production`).
- **Push to main, switch off** (unset or anything else): the apply jobs are skipped; `apply-off` runs a
  read-only plan per environment and writes **"apply off: owner's yes pending (GCP_VISION_APPLY)"** in the job
  summary. `ci.sh ready-apply` checks the switch again, so an edited workflow condition alone cannot apply.
- **Run workflow on main with `images` ticked** (ACA-2506; nothing is planned or applied): `images-staging`
  (Environment `staging`, `tf-vision-deploy`) runs the build-context guard
  (`workers/academorix/vision-worker/.dockerignore`, `src/worker/__tests__/build_context_test.py`), builds the CPU image
  (`Dockerfile.cpu`) and the GPU image (`Dockerfile.gpu`), pushes each under a tag that is never reused and
  reads back the registry's digest; then `images-pr` (GITHUB_TOKEN with `contents: write` and
  `pull-requests: write`, no Google access) opens or updates the pull request from `bot/vision-images-staging`
  that sets `worker_image` and `gpu_worker_image` in `envs/staging.tfvars` to `<repository>@sha256:<digest>`,
  those two lines only (`packages/academorix/cli/src/core/scripts/ci/vision-image-pin.script.mjs`). It runs from `refs/heads/main` only: the gate
  gives the deploy identity, the only one with `artifactregistry.admin` on the two vision repositories, to a
  job of this workflow on `main` in an Environment, and refuses the token exchange from any other ref. A pull
  request opened by GITHUB_TOKEN starts no workflow; the commit that switches the jobs on (section 5) runs
  its checks and plan. The repository setting "Allow GitHub Actions to create and approve pull requests"
  must be on for `images-pr`.
- **The pin pull request is only created by Actions, never approved or merged by it.** `images-pr` runs
  `gh pr list`, `gh pr create` and `gh pr edit --body-file` and nothing else: no `gh pr review`, no
  `--approve`, no `gh pr merge`, no `--auto`, no `gh api` or other call to a review or merge endpoint, no
  label; its permissions are `contents: write` and `pull-requests: write` only
  (`packages/academorix/cli/__tests__/ci/infra-gcp-vision.test.mjs` pins all of this). GitHub's setting above cannot split create from
  approve: once it is on, a token with `pull-requests: write` could approve. So the workflow is what keeps
  approve and merge out, and the pin pull request goes through the normal gate like any infra pull request:
  an independent review by a person or the attest review, green **verify** and **encore tests** on its
  latest commit, and the `ready-to-merge` label when its risk class is high (`AGENTS.md` rule 9,
  `CONTRIBUTING.md`).
  An approval by `github-actions[bot]` never counts, and nobody merges the pin pull request on it.
- **Who owns `infra/gcp-vision/**`:** nothing on GitHub enforces it today. The repository has no
  `CODEOWNERS` (the root file was removed in `4b596e2` on the owner's word; spec 034 moves approver authority
  to an Approval Policy file, not CODEOWNERS), and the `main` ruleset is not enforced on the GitHub Free plan
  (`apps/academorix/help/src/internal/runbooks/ci.md`). No CODEOWNERS line is added here, since there is no file or pattern to match and
  bringing it back is the owner's call. Until GitHub enforces a ruleset or an Approval Policy covers the path,
  the review above is discipline, as for every infra pull request.
- **Auth:** Workload Identity Federation only (no JSON key). The provider `academorix-vision` maps
  `attribute.gate` to `vision-apply-<environment>` only for a job of this workflow on `main` in that
  Environment, otherwise `vision-plan`. These values never overlap the gcp-app / gcp-ops gates, so no root
  can take another's deploy identity.

## 3. Owner bootstrap (once per project; agents never run these)

Prerequisite: the gcp-app bootstrap has run for the project (it made the state bucket and the pool
`github`). Read the dry run first; it prints every command and changes nothing:

```bash
cd ~/Projects/figentra/products/academorix-legacy && infra/gcp-vision/scripts/bootstrap.sh --env staging --dry-run
```

Then, signed in with the owner's account:

```bash
cd ~/Projects/figentra/products/academorix-legacy && infra/gcp-vision/scripts/bootstrap.sh --env staging
cd ~/Projects/figentra/products/academorix-legacy && infra/gcp-vision/scripts/bootstrap.sh --env production
```

It enables the APIs, makes the WIF provider, the four service accounts (`tf-vision-plan`,
`tf-vision-deploy`, `academorix-vision-worker`, `academorix-vision-gpu`), the custom roles and the CI
identities' grants (each limited by an IAM condition to `<project>-vision-*` buckets, the `academorix-vision`
key ring, the repositories `academorix-vision` (me-central1) and `academorix-vision-gpu` (europe-west4), the
jobs `academorix-vision-worker` and `academorix-vision-gpu`, and the state bucket's `gcp-vision/` prefix), and
prints three repository variables per environment. (Re-run it once on a project bootstrapped before the GPU
job: it adds the GPU account and widens the two conditions; everything else is left as it is.) Record them in Infisical, then set them:

```bash
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_WIF_PROVIDER --repo academorix/academorix-legacy --body '<printed value>'
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_DEPLOY_SA --repo academorix/academorix-legacy --body 'tf-vision-deploy@academorix-staging.iam.gserviceaccount.com'
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_PLAN_SA --repo academorix/academorix-legacy --body 'tf-vision-plan@academorix-staging.iam.gserviceaccount.com'
```

(and the same three with `PRODUCTION` / `academorix-prod`).

IAM conditions (bootstrap and Terraform) use only `startsWith`, `endsWith`, `extract` and `==` on `resource.name`, e.g. `resource.name.extract("/jobs/{job}/") == "academorix-vision-gpu"`: IAM rejects `.contains()` / `.matches()` (the 28 Nov staging run stopped on it); the guard test is `packages/academorix/cli/__tests__/check/check-iam-conditions.test.mjs` (in `pnpm academorix test ci`).

### 3.1 Owner steps outside Terraform (production project)

These protect children's footage at the project or organisation level, which the deploy identity is not
allowed to change:

1. **Data Access audit logs for Cloud Storage** in `academorix-prod` (who read or wrote which object):
   enable `DATA_READ` and `DATA_WRITE` for `storage.googleapis.com` in IAM → Audit Logs (console), or with
   `gcloud projects get-iam-policy` / `set-iam-policy` and an `auditConfigs` entry.
2. **Resource location policy:** limit `academorix-prod` to `me-central1`, plus the GPU job's regions
   once the GPU job is turned on (a Cloud Run job is a located resource):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy && gcloud resource-manager org-policies allow gcp.resourceLocations in:me-central1-locations --project academorix-prod
   ```

   (Check that the value group `in:me-central1-locations` is offered before running it. With the GPU job,
   also allow `in:europe-west4-locations`, and `in:us-central1-locations` only if the US fallback is on. A
   bucket in those regions stays impossible through this root's validation and tests.) Staging runs the app in europe-west1, so this policy cannot go on `academorix-staging`; there the root's
   own validation is the guard (and staging never holds a child's footage).
3. **VPC Service Controls** perimeter around `academorix-prod` with `storage.googleapis.com`,
   `run.googleapis.com`, `artifactregistry.googleapis.com` and `cloudkms.googleapis.com` restricted (phase-1
   report section 3a). Run it in dry-run mode first: Encore's own services in the project must keep working.
4. **Budget alert** on `academorix-prod` for the labels `root=gcp-vision` (section 9 gives the scale).

## 4. Encore's runtime account (staging)

`envs/staging.tfvars` sets `encore_service_account` to `encore-c49a95df@academorix-staging.iam.gserviceaccount.com`
(owner input, 28 Nov via the CTO), read from the project (Cloud Run → the Encore service `encore-0f0fb8ac` →
Security → Service account). Production's is in `envs/production.tfvars`
(`encore-47f7290a@academorix-prod.iam.gserviceaccount.com`).

## 5. Turning it on (one pull request per step, staging first)

1. Owner: bootstrap (section 3) and the six repository variables. Plans then appear on pull requests.
2. Owner: the switch, after the yes on cost (section 9):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_APPLY --repo academorix/academorix-legacy --body true
   ```

3. Staging (V6, CTO Vision track ACA-2506, 28 Nov): the switches are already set in `envs/staging.tfvars`, in
   two stages, because an image can only be pushed once its registry exists. While an input is missing,
   `ci.sh ready staging` names it and CI skips the plan with a notice (no red check).
   - **Stage 1 (on):** `enable_video_store`, `enable_registry`, `enable_models_bucket`, `enable_gpu_registry`,
     with `callback_url`, `detector_weights`, `weights_key` and `weights_sha256` already set, and the one owner
     input, `encore_service_account` (section 4), in since 28 Nov: `ci.sh ready staging` passes.
   - **Stage 2**, once stage 1 is applied (the registries exist):
     1. Run the image job: Actions → `infra-gcp-vision` → Run workflow on `main` with `images` ticked
        (section 2). It builds and pushes both images and opens the pull request that pins
        `worker_image` and `gpu_worker_image` by digest (a tag is refused by validation and by `ci.sh ready`).
     2. Owner: upload the detector weights (section 6).
     3. Owner: the signing permission for Encore's runtime account (`iam.serviceAccounts.signBlob`, section
        10, owner steps, item 3), if the G-1 adapter needs it.
     4. A commit on the image pull request's branch sets `enable_worker_job = true`; that commit runs the
        checks and the plan, and the merge applies under the switch.
     5. `enable_gpu_job = true` is a later pull request of its own, only once the blur recall precondition
        of section 10 is recorded on ACA-2506.
   - The callback secret is the Encore secret `VideoWorkerCallbackSecret` (output `callback_secret_name`). The
     owner sets or confirms its value for the `staging-gcp` environment in Encore Cloud (Encore listed values
     for three environments on 28 Nov; which ones was not read). It is never in a file, a tfvars, the state or
     a job.
   - The app's side is already named: env-config `VIDEO_GPU_JOBS_BY_ENV_NAME` holds the GPU job's public ids
     for `staging-gcp` (academorix-staging, its project number, `academorix-vision-gpu`), read from this
     root's config; production stays empty. The project number (`689451457252`) is confirmed in GCP 28 Nov
     (CTO, `gcloud projects describe academorix-staging`), not only derived from the OAuth client ids.

   Test with synthetic or licensed adult footage only (owner: the footage).
4. Production, only after the owner has signed the video DPIA (Doha only): `assessment_signed = true`, then
   the same switches in the same order. Every production apply waits for the owner's `/approve`.
5. `enable_eval_bucket` goes on with the evaluation job (G-12), under its own consent purpose and DPIA row.
6. The GPU job, after the CPU job works in that environment and **only once the blur recall precondition
   is met and recorded on ACA-2506** (section 10, a hard precondition): `enable_gpu_registry`; the GPU image
   pushed (staging: the image job, section 2); `gpu_worker_image` and `enable_gpu_job`. `enable_gpu_us_fallback`
   only if the EU lacks capacity.
   In production, first `gpu_transfer_assessed = true` (the owner's signed EU / US processing addendum, and the
   disclosure live in the product).

The app keeps the fake runner and fake storage until its own flags change (`video.storage.provider`,
`video.analysis.runner`); this root does not switch anything in the app.

## 6. Detector weights (owner)

The generic RF-DETR Small weights (Apache-2.0, COCO; phase-1 report section 4) only: the worker's weights
register record `rfdetr-small-coco` (`workers/academorix/vision-worker/src/worker/detectors/weights.py`, ADR 0073), whose
SHA-256 is `d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33`. Download the file from the
register's source URL, check that the SHA-256 matches, record it in `apps/academorix/help/src/internal/policies/third-party-models.md`,
then upload with the owner's own rights:

```bash
cd ~/Projects/figentra/products/academorix-legacy && sha256sum rf-detr-small.pth
cd ~/Projects/figentra/products/academorix-legacy && gcloud storage cp rf-detr-small.pth gs://academorix-staging-vision-models/models/rfdetr-small-coco/rf-detr-small.pth --project academorix-staging
```

The config is already in `envs/staging.tfvars`: `detector_weights = "rfdetr-small-coco"`,
`weights_key = "models/rfdetr-small-coco/rf-detr-small.pth"` (the register's object key) and
`weights_sha256` (the register's SHA-256). Both jobs get them as `ACADEMORIX_DETECTOR_WEIGHTS`, `WEIGHTS_KEY`
and `WEIGHTS_SHA256`, with `WEIGHTS_BUCKET` the Doha models bucket, `WEIGHTS_STORE=gcs` and
`VIDEO_RUNNER=cloudrun`. The worker hashes the fetched file and stops with `weights_mismatch` before it reads
any video when it differs. A later swap (v3, trained on footage we hold rights to) is one register record,
three tfvars lines and an evaluation. The football fine-tunes stay on the owner's Mac.

### Worker changes for V2 (TODO; the worker code is on `feat/vision-engine-phase2-2026-11-27`)

This root sets the config only. The engine branch already fetches the weights from GCS when
`WEIGHTS_STORE=gcs` and compares their SHA-256 with `WEIGHTS_SHA256` before any video (`batch.py`,
`_fetch_weights`). V2 adds, in `workers/academorix/vision-worker/src/worker/batch.py` `Settings.from_env` (with tests in
`src/worker/__tests__/batch_test.py`):

1. Refuse to start (`SystemExit`) when `WEIGHTS_SHA256` differs from the register record's `sha256` for
   `ACADEMORIX_DETECTOR_WEIGHTS`, or `WEIGHTS_KEY` differs from its `object_key`: config and register must
   name the same file, so a tfvars edit alone can never swap the weights.
2. Read `VIDEO_SOURCE=signed-url` (GPU job): take the video only through the presigned GET the API answers
   in `start`, the signed URL of the blurred `derived/` object, never a `raw/` object and never through the
   job's own identity.
3. Read `VIDEO_SCRATCH_DIR` (both jobs, `/scratch`, in-memory volume) as the work root for the video copies,
   and delete it in a `finally` at the end of every attempt, success or failure.
4. Write every `derived/` object (the blurred copy, `result.json`) through the signed PUT URL the API
   answers, in both jobs: neither account can create in the video bucket by itself.
5. Log `VISION_PROCESSING_REGION` in the `complete` call's metadata (no personal data), so the disclosure
   ("Analysed on secure servers in the EU", or the US fallback) can be shown per job.

## 7. Unverified (check on the first staging apply)

- That an empty authoritative bucket policy (eval) is accepted by Cloud Storage as written.
- That `run.jobs.runWithOverrides` alone lets the API start an execution with overrides. If Cloud Run also
  checks `run.jobs.run`, the bootstrap's `academorixVisionJobRunner` gains that one permission (a reviewed
  change). Cancelling an execution (`run.executions.cancel`) is not granted; the runner (G-2) asks for it in
  its own change if it needs it.
- Which permission Cloud Storage's `projects.serviceAccount.get` checks (the bootstrap grants
  `resourcemanager.projects.get`).
- That the CORS response headers suffice for a resumable upload resumed from the browser (G-1 tests this).
- Whether Cloud KMS offers HSM keys in me-central1 (`kms_protection_level` stays `SOFTWARE` until checked).
- GPU job (section 10): that a 2-hour GPU task timeout is accepted without a launch-stage annotation (Google
  marks long-running GPU jobs, up to 12 hours, as preview); that the in-memory `empty_dir` volume with
  `size_limit` is accepted on a GPU job and on the CPU job; that a signed-URL GET started before expiry
  finishes after it; that a V4 signed PUT with `x-goog-if-generation-match: 0` creates under `derived/` with
  only the API's `academorixVisionApiResults` grant; that
  the US job imports the EU image at deploy (Google's deploy page says Cloud Run keeps its own copy of the
  image, so a cross-region repository should only cost the import).

## 8. Turning things off

`enable_eval_bucket`, `enable_models_bucket`, `enable_registry` and `enable_worker_job` can be switched off
(a non-empty bucket refuses deletion; empty it first). The video bucket and its key carry
`prevent_destroy`: switching the store off fails the plan on purpose. Removing it is a reviewed change that
first proves the bucket is empty; a KMS key ring is never deleted by Google Cloud.

## 9. Cost (estimates, **unverified**)

Doha prices as read by `apps/academorix/help/src/internal/runbooks/gcp-ops-cost.md` (branch `feat/infra-gcp-ops-apps-2026-11-27`, 27 Nov),
not re-read for this root: Cloud Run jobs US$0.0000216 per vCPU-s and US$0.0000024 per GiB-s; Cloud Storage
Standard US$0.023 per GiB-month; Artifact Registry US$0.10 per GiB-month. Cloud KMS (from memory, unverified):
US$0.06 per active key version a month, US$0.03 per 10,000 operations.

| Item | Estimate |
| --- | --- |
| Job hour (8 vCPU × 3,600 s × 0.0000216 + 32 GiB × 3,600 s × 0.0000024) | about US$0.90 |
| One 60-minute match (1.0 to 2.8 h on CPU, phase-1 report section 2, never measured) | about US$0.90 to 2.50 |
| 100 matches a month | about US$90 to 250 |
| Video storage, 100 matches × about 4 GB kept at most 30 days | about US$9 a month |
| Image storage, up to 10 versions of a CPU image of about 3 GB | about US$3 a month |
| KMS, 3 keys with a version every 90 days | under US$1 a month |
| Idle (everything on, no job running) | about US$5 to 15 a month |

Read the current rates (pricing calculator or the billing export) and measure the CPU time on the licensed
adult clip (G-4) before the owner's cost yes.

## 10. The GPU job in the EU (owner decision 27 Nov, FIG-88; ACA-2269)

GPU processing outside the Middle East is **allowed and always disclosed**; **stored** data stays in Doha
(`me-central1`). The GPU job is a faster first runner; the CPU job in Doha stays as the second runner.

**Blur first (owner / CTO ruling, 28 Nov).** A face-blur pass runs in Doha, in the CPU job, **before**
anything leaves for the GPU. The GPU only ever receives the signed URL of the blurred `derived/` object.
`enable_gpu_job` stays `false` until that pass is in; in production it stays `false` globally. No real
children's footage anywhere in this phase: synthetic media only.

**Blur recall is a hard precondition (owner / CTO ruling, 28 Nov; ADR 0073 phase B decision 10).** The GPU
switch — `enable_gpu_job`, `gpu_transfer_assessed` here and the app's global
`video.privacy.gpuTransferAssessed` — may be turned on only after the Doha face-blur pass has met its
measured head recall threshold on the synthetic evaluation set. The repository defines no threshold: it is
a threshold the CTO sets, recorded on ACA-2506 with the evaluation set's version, the blur version, the
measured recall and the date. No pull request turns a GPU switch on, in staging or production, without
that record for the blur version deployed. This is a condition, not advice.

### Disclosure (product wording)

- Default: **"Analysed on secure servers in the EU. Your videos are stored only in Doha (Qatar)."**
- With the US fallback on: **"Analysed on secure servers in the EU, or in the US when EU capacity is short.
  Your videos are stored only in Doha (Qatar)."**

The wording goes wherever the video consent and the privacy notice describe analysis; the production switch
`gpu_transfer_assessed` stays `false` until the owner has signed the DPIA addendum naming the EU and the US
fallback and the disclosure is live. The result screen can name the runner's region
(`VISION_PROCESSING_REGION` in the job's environment).

### Data flow: signed URL of the blurred object, nothing at rest outside Doha

Choice: **a short-lived signed URL of the blurred `derived/` object in the Doha bucket**, not a transient EU
bucket and never a `raw/` object.

1. The CPU job in Doha reads the `raw/` object through the API's 15-minute signed GET URLs (section 1, "Reading
   and writing by signed URL") into `/scratch` (in-memory), blurs every face, and writes the blurred copy under `derived/<academy>/<job>/<attempt>/` through a V4 signed
   PUT URL the API mints (create only: `x-goog-if-generation-match: 0`). Nothing leaves Doha before this
   copy exists.
2. The API starts one execution of `academorix-vision-gpu` (EU; US only when the EU run cannot start) with
   the per-job values, as for the CPU job.
3. The worker asks the API, with its per-job enrol token, for a V4 signed URL of the blurred `derived/`
   object (ADR 0045 section 2: the worker fetches signed URLs from the API), valid for minutes, minted per
   attempt (a retry gets a fresh one). The API mints no GPU URL for a `raw/` object.
4. It reads the blurred video into `/scratch`, an in-memory `empty_dir` (`gpu_scratch_gib`, 12 GiB of the
   job's 32 GiB; RAM, never a disk), analyses on the L4, writes `result.json` under `derived/` in Doha by a
   second API-signed PUT URL, calls back, and deletes `/scratch`. The instance's end clears it in any case.
5. The API deletes the outputs (the blurred copy and `result.json`) when the job settles; the Doha
   lifecycle rule deletes `derived/` at `derived_retention_days` (2) as the backstop, which outlives the GPU
   deadline (`gpu_task_timeout_hours` × (`max_retries` + 1); validation refuses a shorter retention while
   the GPU job is on).

Why not a transient EU bucket: it would put footage **at rest** outside Doha (up to its 1-day lifecycle),
need its own CMEK key ring in the EU, a copy step and a second deletion path, and give the GPU account
read access to stored footage. With a signed URL of the blurred `derived/` object the GPU account holds
**no** grant on the video bucket at all: both URLs carry the API's own `derived/` grants
(`academorixVisionApiResults`: create, get, delete), each covers one object for minutes, and there is
nothing in the EU to expire, leak or forget. The tests pin it: the only buckets are the three Doha ones,
the GPU file creates no bucket, key or disk, the GPU account has no binding on the video bucket, and no
runtime account holds `objectCreator` there.

Needed outside this root: the GCS adapter (G-1) mints V4 signed URLs as Encore's runtime account, which
needs `iam.serviceAccounts.signBlob` on itself when it has no key (owner step below, **unverified** whether
Encore already has it); the engine branch runs the face-blur pass in the CPU job, reads
`VIDEO_SOURCE=signed-url` on the GPU job, writes `derived/` only through signed PUT URLs and deletes
`/scratch` at the end.

### The EU image repository holds code only (CTO ruling 27 Nov 2026)

The Artifact Registry repository `academorix-vision-gpu` in `europe-west4` holds the GPU worker image and
nothing else: **code only, no footage, no model weights, no personal data**. Weights are downloaded at job
start from the Doha models bucket (SHA-256 checked); footage only ever reaches the job as the one signed URL
above, into RAM. The guard is on the engine branch (`feat/vision-engine-phase2-2026-11-27`):
`workers/academorix/vision-worker/.dockerignore` keeps footage (`*.mp4`, `*.mov`, `*.mkv`, clips, samples), weights
(`*.pt`, `*.pth`, `*.onnx`, `models/`, `weights/`), data and every `.env*` file out of each worker image's
build context, and `workers/academorix/vision-worker/src/worker/__tests__/build_context_test.py` fails if any of them could reach
`docker build` or a Dockerfile copies more than code. The image is built from
`workers/academorix/vision-worker/Dockerfile.gpu`.

Engine notes for this section: the GPU worker reads `VIDEO_SOURCE=signed-url` and `VIDEO_SCRATCH_DIR=/scratch`
(baked into `Dockerfile.gpu` too); the signed GET URL it gets at `start` lives 15 minutes; it uploads
`result.json` (and a clip job's named MP4s) through the API's signed PUT URLs to the job's outputs in Doha,
so the GPU account's own `objectCreator` grant on `derived/` is not used by the engine today; and every
entry under `/scratch` is deleted in a `finally`, on success, failure and SIGTERM.

### The job (Google's docs, read 27 Nov 2026)

| Setting | Value | Source |
| --- | --- | --- |
| GPU | NVIDIA L4 (`nvidia-l4`, 24 GB), one per task | GPU jobs page: L4 offered in `asia-southeast1`, `asia-south1` (invitation), `europe-west1`, **`europe-west4`**, **`us-central1`**, `us-east4` |
| CPU / memory | 8 vCPU / 32 GiB (minimum with an L4: 4 vCPU / 16 GiB; Google recommends 8 / 32) | GPU jobs and GPU services pages |
| Zonal redundancy | off (`gpu_zonal_redundancy_disabled = true`): required for GPU jobs; failover best-effort | GPU jobs page |
| Task timeout | `gpu_task_timeout_hours`, 2 by default, never above 12 (the maximum for a task with a GPU, preview) | task timeout page |
| Retries | `max_retries` (1). GPU tasks are not live-migrated: maintenance ends them | task timeout page |
| Image | `europe-west4-docker.pkg.dev/<project>/academorix-vision-gpu/worker-gpu@sha256:<digest>`, both jobs | deploy page (Artifact Registry recommended; Cloud Run keeps its own copy of the image) |
| Weights | read from the Doha models bucket (not personal data) | |
| Driver | NVIDIA 580.x (CUDA 13.0), mounted at `/usr/local/nvidia/lib64` | GPU jobs page |

Pages read on 27 Nov 2026 (no "last updated" date shown on any of them):

- <https://docs.cloud.google.com/run/docs/configuring/jobs/gpu>
- <https://docs.cloud.google.com/run/docs/configuring/services/gpu>
- <https://docs.cloud.google.com/run/docs/configuring/task-timeout>
- <https://docs.cloud.google.com/run/docs/deploying>
- <https://docs.cloud.google.com/run/docs/configuring/services/gpu-best-practices>

### Cost (estimate, **unverified**)

L4 without zonal redundancy: about **US$0.0001867 per GPU-second, about US$0.67 per hour**, as read on 27 Nov
2026 from a mirror of <https://cloud.google.com/run/pricing> (the table cells did not name a region; confirm
the `europe-west4` row before the owner's cost yes). CPU and memory are billed on top for the whole instance
life (8 vCPU and 32 GiB at roughly the section 9 rates: about US$0.70 to 0.90 an hour). Egress of the
blurred match video from Doha to the EU is extra (inter-region rates, not read; a 4 GB match at about US$0.08 to 0.12 per
GiB would be about US$0.30 to 0.50).

| Item | Estimate |
| --- | --- |
| GPU job hour (L4 + 8 vCPU + 32 GiB) | about US$1.40 to 1.60 |
| One 60-minute match (GPU time never measured; assume 0.25 to 1 hour) | about US$0.70 to 2.10 with egress |
| EU image storage (up to 10 versions of a GPU image of about 8 GB) | about US$8 a month |

Measure the GPU time on the licensed adult clip in staging before the owner's cost yes.

### Owner steps

1. **GPU quota in `europe-west4`** (and `us-central1` only if the fallback goes on): Google grants new
   projects 3 L4 GPUs per region (without zonal redundancy); check in IAM & Admin → Quotas (service Cloud Run
   Admin API, the L4 GPU quota without zonal redundancy, region `europe-west4`) and request more if a match
   load needs more than 3 at once. The job runs one task per match, so the quota is the number of matches
   analysed at the same time.
2. Re-run the bootstrap for each project (section 3): it adds `academorix-vision-gpu` and widens the CI
   conditions to the EU repository and the GPU job.
3. The signing permission for Encore's runtime account, if the G-1 adapter needs it (check first):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy && gcloud iam service-accounts add-iam-policy-binding encore-47f7290a@academorix-prod.iam.gserviceaccount.com --member=serviceAccount:encore-47f7290a@academorix-prod.iam.gserviceaccount.com --role=roles/iam.serviceAccountTokenCreator --project academorix-prod
   ```

4. Production only: sign the DPIA addendum (EU processing, US fallback, nothing stored there), make the
   disclosure live, then a pull request sets `gpu_transfer_assessed = true` — and in every environment only
   with the blur recall record on ACA-2506 (above). The production GPU stays off globally until the owner
   says otherwise.
5. The location policy (section 3.1, item 2) gains `europe-west4` (and `us-central1` only with the
   fallback).
6. The cost yes on the measured GPU time (above).

