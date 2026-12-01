# infra/gcp-vision: the video store and the CPU analysis job in Doha (me-central1), phase 2 of the vision
# engine (CTO ruling, 27 Nov; phase-1 report gaps G-1, G-2, G-12; ACA-841, ACA-847), and the GPU analysis
# job in the EU (gpu.tf; owner decision 27 Nov, FIG-88; ACA-2269).
#
# One state per environment (envs/<env>.gcs.tfbackend + envs/<env>.tfvars), applied by CI only
# (.github/workflows/infra-gcp-vision.yml) and only while the repository variable GCP_VISION_APPLY is
# 'true'. Runbook: apps/academorix/help/src/internal/runbooks/gcp-vision.md.
#
# Rules kept here and checked by packages/academorix/cli/__tests__/ci/infra-gcp-vision.test.mjs:
#   - Storage in me-central1 only, staging included (variables.tf refuses any other region). The GPU job
#     alone runs elsewhere: europe-west4, and us-central1 as the declared fallback (off by default); it
#     stores nothing there and reads video only by a short-lived signed URL of the blurred derived/ object
#     (the face-blur pass runs in the Doha CPU job before anything leaves; owner / CTO ruling, 28 Nov).
#   - Every write to derived/ goes through a V4 signed URL the API mints: neither the worker nor the GPU
#     account holds a create grant on the video bucket.
#   - Every resource sits behind an enable_* switch, false by default and in both tfvars; production
#     creates nothing before assessment_signed (the owner's signed video DPIA).
#   - Buckets: CMEK (a key per bucket, rotated), uniform access, public access prevention enforced,
#     lifecycle deletion; the bucket IAM policies are AUTHORITATIVE (exactly the members below; a member
#     added by hand is removed on the next apply and shows as drift in the plan).
#   - No project-wide role anywhere (no google_project_iam_*): every grant is on one bucket, one prefix,
#     one key or one job. The custom roles referred to here are made by the owner's bootstrap
#     (infra/gcp-vision/scripts/bootstrap.sh), with exact permission lists.
#   - No secret value: the worker's only secret is the per-job enrol token the API passes when it starts
#     an execution (ADR 0045 section 3). The callback secret is referred to by its NAME only
#     (local.callback_secret_name): an Encore secret the owner sets per environment; no value, no Secret
#     Manager version and no secret env var exist in this root, and it never leaves Encore.
#   - The detector weights are a setting (weights_key / weights_sha256 / detector_weights): generic
#     licensed RF-DETR Small only; the football fine-tunes are refused by validation (CTO ruling, 27 Nov).

locals {
  # The Encore secret that signs the worker's callbacks (services/academorix/coaching/video-analysis/src/modules/match_analysis/services/batch-config.service.ts).
  # The owner sets its value with `encore secret set`; this root only names it (output callback_secret_name).
  callback_secret_name = "VideoWorkerCallbackSecret"

  labels = {
    root        = "gcp-vision"
    environment = var.environment
    managed-by  = "terraform"
  }

  names = {
    video  = "${var.project}-vision-video"
    eval   = "${var.project}-vision-eval"
    models = "${var.project}-vision-models"
  }

  any_bucket = var.enable_video_store || var.enable_eval_bucket || var.enable_models_bucket

  # The object layout of the video bucket (the GCS adapter, phase-1 report G-1, writes to it):
  #   raw/<academy>/<match>/<file>                 uploaded match video (resumable session)
  #   derived/<academy>/<job>/<attempt>/<file>     a job attempt's outputs: the face-blurred copy the Doha
  #                                                CPU job writes, and result.json (ADR 0045), each by an
  #                                                API-signed PUT URL
  prefixes = {
    raw     = "raw/"
    derived = "derived/"
  }
  video_bucket_name = "projects/_/buckets/${local.names.video}"
  under = {
    for k, p in local.prefixes : k => "resource.name.startsWith(\"${local.video_bucket_name}/objects/${p}\")"
  }

  # Identities. The worker's runtime account is made by the owner's bootstrap, with no role anywhere:
  # every permission it has is granted in storage.tf: read on raw/ and on the models bucket.
  worker_sa     = "academorix-vision-worker@${var.project}.iam.gserviceaccount.com"
  worker_member = "serviceAccount:${local.worker_sa}"
  api_member    = "serviceAccount:${var.encore_service_account}"

  # Custom roles made by the bootstrap (exact permission lists; runbook section 3).
  roles = {
    # run.jobs.runWithOverrides, run.executions.get, run.executions.list
    job_runner = "projects/${var.project}/roles/academorixVisionJobRunner"
    # storage.objects.create, storage.objects.get, storage.objects.delete, storage.objects.list
    api_uploads = "projects/${var.project}/roles/academorixVisionApiUploads"
    # storage.objects.create, storage.objects.get, storage.objects.delete (derived/ only: create backs the
    # signed PUT URLs for the blurred copy and result.json, get the GPU job's signed GET of the blurred
    # object, delete the cleanup when a job settles)
    api_results = "projects/${var.project}/roles/academorixVisionApiResults"
  }

  # The Cloud Run job's fixed shape (phase-1 report section 2): 8 vCPU / 32 GiB, the Cloud Run jobs maximum.
  job_name   = "academorix-vision-worker"
  job_cpu    = "8"
  job_memory = "32Gi"

  # The job's working space (the raw copy and the face-blurred copy): an in-memory volume of
  # cpu_scratch_gib inside those 32 GiB, mounted here (job.tf).
  job_scratch = "/scratch"

  rotation_period = "${var.kms_rotation_days * 86400}s"
}

# --- keys ---------------------------------------------------------------------------------------------
# One key ring in Doha; one key per bucket, used by Cloud Storage only (the key policies below are
# authoritative: the project's Cloud Storage service agent and nobody else). A key ring cannot be deleted
# in Google Cloud; turning every bucket off only drops it from the state.

resource "google_kms_key_ring" "vision" {
  count    = local.any_bucket ? 1 : 0
  project  = var.project
  name     = "academorix-vision"
  location = var.region
}

resource "google_kms_crypto_key" "video" {
  count                      = var.enable_video_store ? 1 : 0
  name                       = "vision-video"
  key_ring                   = google_kms_key_ring.vision[0].id
  purpose                    = "ENCRYPT_DECRYPT"
  rotation_period            = local.rotation_period
  destroy_scheduled_duration = "2592000s"
  labels                     = local.labels

  version_template {
    algorithm        = "GOOGLE_SYMMETRIC_ENCRYPTION"
    protection_level = var.kms_protection_level
  }

  # Destroying this key makes every stored match video unreadable: never by a switch or a refactor.
  lifecycle {
    prevent_destroy = true
  }
}

resource "google_kms_crypto_key" "eval" {
  count                      = var.enable_eval_bucket ? 1 : 0
  name                       = "vision-eval"
  key_ring                   = google_kms_key_ring.vision[0].id
  purpose                    = "ENCRYPT_DECRYPT"
  rotation_period            = local.rotation_period
  destroy_scheduled_duration = "2592000s"
  labels                     = local.labels

  version_template {
    algorithm        = "GOOGLE_SYMMETRIC_ENCRYPTION"
    protection_level = var.kms_protection_level
  }
}

resource "google_kms_crypto_key" "models" {
  count                      = var.enable_models_bucket ? 1 : 0
  name                       = "vision-models"
  key_ring                   = google_kms_key_ring.vision[0].id
  purpose                    = "ENCRYPT_DECRYPT"
  rotation_period            = local.rotation_period
  destroy_scheduled_duration = "2592000s"
  labels                     = local.labels

  version_template {
    algorithm        = "GOOGLE_SYMMETRIC_ENCRYPTION"
    protection_level = var.kms_protection_level
  }
}

# The project's Cloud Storage service agent encrypts and decrypts objects with the bucket's key.
data "google_storage_project_service_account" "gcs" {
  count   = local.any_bucket ? 1 : 0
  project = var.project
}

locals {
  bucket_keys = merge(
    var.enable_video_store ? { video = google_kms_crypto_key.video[0].id } : {},
    var.enable_eval_bucket ? { eval = google_kms_crypto_key.eval[0].id } : {},
    var.enable_models_bucket ? { models = google_kms_crypto_key.models[0].id } : {},
  )
}

data "google_iam_policy" "key" {
  count = local.any_bucket ? 1 : 0
  binding {
    role    = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
    members = ["serviceAccount:${data.google_storage_project_service_account.gcs[0].email_address}"]
  }
}

resource "google_kms_crypto_key_iam_policy" "bucket_key" {
  for_each      = local.bucket_keys
  crypto_key_id = each.value
  policy_data   = data.google_iam_policy.key[0].policy_data
}
