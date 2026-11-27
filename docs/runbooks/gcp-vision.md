# Vision engine on Google Cloud: video store and CPU job in Doha (ACA-847, ACA-841)

Status: **code only, nothing applied, every switch off.** The Terraform root `infra/gcp-vision` describes
the match video store and the CPU analysis job for phase 2 of the vision engine (CTO ruling, 27 Nov; the
phase-1 report's gaps G-1, G-2 and G-12). Nothing exists in any project until the owner has run the
bootstrap (section 3), set the switch `GCP_VISION_APPLY` (section 5) and, for production, signed the video
DPIA and answered `/approve`.

Binding rules this root keeps (and `ci/scripts/infra-gcp-vision.test.mjs` plus
`infra/gcp-vision/tests/vision.tftest.hcl` check):

- **Doha only.** Children's footage is stored and processed in GCP `me-central1`, nowhere else. The root
  refuses any other region in every environment, staging included, and the bootstrap has no region option.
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

The key ring `academorix-vision` (me-central1) exists while any bucket does.

### Buckets

All three: `me-central1`, CMEK (one key per bucket, rotated every `kms_rotation_days`, 90 by default),
uniform bucket-level access, public access prevention **enforced** (no public URL can exist), no
`force_destroy`. The IAM policies are **authoritative**: exactly the members below; a member added by hand is
removed on the next apply and shows in the plan.

| Bucket | Versioning, soft delete | Lifecycle | CORS |
| --- | --- | --- | --- |
| video | off, 0 days: a deletion is final at once (retention, consent withdrawal, academy erasure) | `raw/`: deleted at `raw_retention_days` (30, never more: a backstop to the app's 30-day timer); `derived/`: deleted at `derived_retention_days` (1; ADR 0045 section 2, outputs never outlive the job); anything else: deleted at 30 days; incomplete multipart uploads aborted after 1 day | PUT from `upload_origins` only (exact origins; Cloud Storage CORS takes no partial wildcard) |
| eval | off, 0 days | everything deleted at `eval_retention_days` (30, never more) | none |
| models | on (weights are not personal data; a swap can be rolled back) | noncurrent versions beyond 3 deleted | none |

Object layout of the video bucket (the contract for the GCS adapter, G-1):

```text
raw/<academy>/<match>/<file>               uploaded match video (resumable session the API opened)
derived/<academy>/<job>/<attempt>/<file>   one attempt's outputs (result.json only, ADR 0045)
```

### Identities and grants (no project-wide role anywhere)

| Who | On what | Role (permissions) | Condition |
| --- | --- | --- | --- |
| API (Encore's runtime account) | video bucket | `academorixVisionApiUploads` (objects create, get, delete, list) | `raw/` only (and the bucket itself, where listing is checked) |
| API | video bucket | `academorixVisionApiResults` (objects get, delete) | `derived/` only |
| API | the job `academorix-vision-worker` only | `academorixVisionJobRunner` (`run.jobs.runWithOverrides`, `run.executions.get`, `run.executions.list`) | that one job (resource-level policy) |
| worker `academorix-vision-worker@` | video bucket | `roles/storage.objectViewer` | `raw/` only |
| worker | video bucket | `roles/storage.objectCreator` (create only: no overwrite, no delete) | `derived/` only |
| worker | models bucket | `roles/storage.objectViewer` | the bucket holds weights only |
| Cloud Storage service agent | each bucket key | `roles/cloudkms.cryptoKeyEncrypterDecrypter` | that key only |

The worker's account is made by the owner's bootstrap **with no role**; everything it has is in the table.
The API's grants exist from `enable_video_store`; the worker's only with `enable_worker_job`.

### The job

A Cloud Run **job** (no service: nothing can call into it): 8 vCPU / 32 GiB (the Cloud Run jobs maximum),
one task per match (the tracker needs the frames in order), task timeout `task_timeout_hours` (12; Cloud Run
allows up to 168 hours for a CPU task), `max_retries` (1; 0 to 10), second-generation environment, the
image pinned by digest from `academorix-vision`. Its environment holds plain settings only:
`VIDEO_CALLBACK_URL`, `VIDEO_BUCKET`, `VIDEO_RAW_PREFIX`, `VIDEO_DERIVED_PREFIX`, `WEIGHTS_BUCKET`,
`WEIGHTS_KEY`, `WEIGHTS_SHA256`. The API passes `VIDEO_JOB_ID`, `VIDEO_TENANT_ID` and `VIDEO_ENROL_TOKEN` per
execution in the run overrides, as `BatchRunner` does today.

**The callback secret is not mounted.** ADR 0045 section 3 (safety review, 13 Nov) keeps
`VideoWorkerCallbackSecret` inside Encore: the job's environment carries only the per-job enrol token, which
signs `start` for one attempt. Mounting the master secret in the job would undo that, so the root creates no
secret and no secret reference.

**Reading video: direct, or by signed URL.** ADR 0045 section 2 has the worker fetch signed URLs from the API.
On GCP the worker can instead read with its own identity (a metadata-server token, never a key in the
environment), limited to `raw/` and to creating under `derived/`. This root grants that; if the runner
(G-2) keeps signed URLs, the two worker grants on the video bucket can go in that change.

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

It enables the APIs, makes the WIF provider, the three service accounts (`tf-vision-plan`,
`tf-vision-deploy`, `academorix-vision-worker`), the custom roles and the CI identities' grants (each limited
by an IAM condition to `<project>-vision-*` buckets, the `academorix-vision` key ring and repository, the
`academorix-vision-worker` job and the state bucket's `gcp-vision/` prefix), and prints three repository
variables per environment. Record them in Infisical, then set them:

```bash
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_WIF_PROVIDER --repo academorix/academorix-legacy --body '<printed value>'
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_DEPLOY_SA --repo academorix/academorix-legacy --body 'tf-vision-deploy@academorix-staging.iam.gserviceaccount.com'
cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_STAGING_PLAN_SA --repo academorix/academorix-legacy --body 'tf-vision-plan@academorix-staging.iam.gserviceaccount.com'
```

(and the same three with `PRODUCTION` / `academorix-prod`).

### 3.1 Owner steps outside Terraform (production project)

These protect children's footage at the project or organisation level, which the deploy identity is not
allowed to change:

1. **Data Access audit logs for Cloud Storage** in `academorix-prod` (who read or wrote which object):
   enable `DATA_READ` and `DATA_WRITE` for `storage.googleapis.com` in IAM → Audit Logs (console), or with
   `gcloud projects get-iam-policy` / `set-iam-policy` and an `auditConfigs` entry.
2. **Resource location policy:** limit `academorix-prod` to `me-central1`:

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy && gcloud resource-manager org-policies allow gcp.resourceLocations in:me-central1-locations --project academorix-prod
   ```

   (Check that the value group `in:me-central1-locations` is offered before running it.) Staging runs the app in europe-west1, so this policy cannot go on `academorix-staging`; there the root's
   own validation is the guard (and staging never holds a child's footage).
3. **VPC Service Controls** perimeter around `academorix-prod` with `storage.googleapis.com`,
   `run.googleapis.com`, `artifactregistry.googleapis.com` and `cloudkms.googleapis.com` restricted (phase-1
   report section 3a). Run it in dry-run mode first: Encore's own services in the project must keep working.
4. **Budget alert** on `academorix-prod` for the labels `root=gcp-vision` (section 9 gives the scale).

## 4. Encore's runtime account (staging)

`envs/staging.tfvars` leaves `encore_service_account` unset: the owner reads it from the project (Cloud Run →
the Encore service → Security → Service account) and a one-line pull request sets it. Production's is already
in `envs/production.tfvars` (`encore-47f7290a@academorix-prod.iam.gserviceaccount.com`).

## 5. Turning it on (one pull request per step, staging first)

1. Owner: bootstrap (section 3) and the six repository variables. Plans then appear on pull requests.
2. Owner: the switch, after the yes on cost (section 9):

   ```bash
   cd ~/Projects/figentra/products/academorix-legacy && gh variable set GCP_VISION_APPLY --repo academorix/academorix-legacy --body true
   ```

3. Staging, in order, each a pull request reviewed on its plan: `encore_service_account`;
   `enable_video_store`; `enable_registry` and `enable_models_bucket`; the CPU image pushed and the weights
   uploaded (section 6); `worker_image`, `callback_url`, `weights_key`, `weights_sha256` and
   `enable_worker_job`. Test with synthetic or licensed adult footage only.
4. Production, only after the owner has signed the video DPIA (Doha only): `assessment_signed = true`, then
   the same switches in the same order. Every production apply waits for the owner's `/approve`.
5. `enable_eval_bucket` goes on with the evaluation job (G-12), under its own consent purpose and DPIA row.

The app keeps the fake runner and fake storage until its own flags change (`video.storage.provider`,
`video.analysis.runner`); this root does not switch anything in the app.

## 6. Detector weights (owner)

The generic RF-DETR Small weights (Apache-2.0, COCO; phase-1 report section 4) only. Download them from
the upstream release, check the SHA-256, record it in `docs/policies/third-party-models.md`, then upload with
the owner's own rights:

```bash
cd ~/Projects/figentra/products/academorix-legacy && sha256sum rf-detr-small.pth
cd ~/Projects/figentra/products/academorix-legacy && gcloud storage cp rf-detr-small.pth gs://academorix-staging-vision-models/models/rf-detr-small/rf-detr-small.pth --project academorix-staging
```

`weights_key = "models/rf-detr-small/rf-detr-small.pth"` and the checksum go in the tfvars. A later swap
(v3, trained on footage we hold rights to) is one line plus an evaluation. The football fine-tunes stay on
the owner's Mac.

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

## 8. Turning things off

`enable_eval_bucket`, `enable_models_bucket`, `enable_registry` and `enable_worker_job` can be switched off
(a non-empty bucket refuses deletion; empty it first). The video bucket and its key carry
`prevent_destroy`: switching the store off fails the plan on purpose. Removing it is a reviewed change that
first proves the bucket is empty; a KMS key ring is never deleted by Google Cloud.

## 9. Cost (estimates, **unverified**)

Doha prices as read by `docs/runbooks/gcp-ops-cost.md` (branch `feat/infra-gcp-ops-apps-2026-11-27`, 27 Nov),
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
