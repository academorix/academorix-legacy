# The buckets. All three: in me-central1 (var.region; the GPU job in the EU stores nothing there), CMEK, uniform bucket-level access, public access prevention
# enforced (no allUsers / allAuthenticatedUsers can ever be granted, no public URL), force_destroy off.
#
# The two buckets that may hold children's footage (video, eval) keep no deleted copy: versioning off
# and soft delete 0, so a deletion (retention, consent withdrawal, academy erasure) is final the moment
# it happens. Their lifecycle rules delete everything at the stated retention whatever the app did.

# --- match video --------------------------------------------------------------------------------------

resource "google_storage_bucket" "video" {
  count                       = var.enable_video_store ? 1 : 0
  project                     = var.project
  name                        = local.names.video
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = merge(local.labels, { data = "children-video" })

  encryption {
    default_kms_key_name = google_kms_crypto_key.video[0].id
  }

  versioning {
    enabled = false
  }

  soft_delete_policy {
    retention_duration_seconds = 0
  }

  # Uploaded match video: deleted raw_retention_days after upload (the app's 30-day timer is first).
  lifecycle_rule {
    condition {
      age            = var.raw_retention_days
      matches_prefix = [local.prefixes.raw]
    }
    action {
      type = "Delete"
    }
  }

  # A job's outputs (the blurred copy and result.json): deleted derived_retention_days after they were
  # written (ADR 0045: outputs never outlive the job; the app deletes them when the job settles). 2 days by
  # default, so the blurred copy outlives the GPU deadline (variables.tf checks it).
  lifecycle_rule {
    condition {
      age            = var.derived_retention_days
      matches_prefix = [local.prefixes.derived]
    }
    action {
      type = "Delete"
    }
  }

  # Anything else that ever lands here is gone at the same age as the video itself.
  lifecycle_rule {
    condition {
      age = var.raw_retention_days
    }
    action {
      type = "Delete"
    }
  }

  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  # Resumable uploads straight from the browser to a session the API opened (phase-1 report G-1). PUT
  # only; Range is exposed so the client can resume at the stored offset.
  cors {
    origin          = var.upload_origins
    method          = ["PUT"]
    response_header = ["Content-Type", "Content-Range", "Range"]
    max_age_seconds = 3600
  }

  # Children's footage: never removed by a switch or a refactor (a reviewed state removal only, runbook
  # section 8).
  lifecycle {
    prevent_destroy = true
  }

  depends_on = [google_kms_crypto_key_iam_policy.bucket_key]
}

# Who may touch match video, and nothing more (authoritative: the whole policy of the bucket):
#   - the API (Encore's runtime account): open upload sessions, read, delete and list under raw/
#     (listing is checked on the bucket itself, so the bucket name is in the condition too); create, read
#     and delete under derived/. Create is there for the V4 signed PUT URLs the API mints per attempt: the
#     Doha CPU job writes the blurred copy and result.json through them, and a signed URL carries only its
#     signer's permissions (the adapter signs PUTs with x-goog-if-generation-match: 0, so a URL never
#     overwrites). Read and delete: the GPU job's signed GET of the blurred object and the cleanup when a
#     job settles (ADR 0045 section 2).
#   - the worker (only while the job exists): read under raw/, nothing else. Kept but unused: the worker reads
#     its input through the API's 15-minute signed GET URLs and has no mode that reads with its own identity
#     (runbook section 1, "Reading and writing by signed URL"; removal is a follow-up on ACA-2506). It writes
#     nothing with its own identity: every derived/ object arrives through an API-signed URL.
#   - the GPU job's account: NOTHING on this bucket. The face-blur pass runs in Doha before anything leaves
#     (owner / CTO ruling, 28 Nov); the GPU job reads only the blurred derived/ object, by the signed GET URL
#     the API mints, and writes result.json by the signed PUT URL. Both URLs carry the API's grants, so the
#     GPU account needs none of its own (gpu.tf).
locals {
  video_bindings = concat(
    [
      {
        role       = local.roles.api_uploads
        member     = local.api_member
        title      = "raw uploads only"
        expression = "resource.name == \"${local.video_bucket_name}\" || ${local.under.raw}"
      },
      {
        role       = local.roles.api_results
        member     = local.api_member
        title      = "job outputs only"
        expression = local.under.derived
      },
    ],
    var.enable_worker_job ? [
      {
        role       = "roles/storage.objectViewer"
        member     = local.worker_member
        title      = "worker reads raw uploads only"
        expression = local.under.raw
      },
    ] : [],
  )
}

data "google_iam_policy" "video" {
  count = var.enable_video_store ? 1 : 0
  dynamic "binding" {
    for_each = local.video_bindings
    content {
      role    = binding.value.role
      members = [binding.value.member]
      condition {
        title      = binding.value.title
        expression = binding.value.expression
      }
    }
  }
}

resource "google_storage_bucket_iam_policy" "video" {
  count       = var.enable_video_store ? 1 : 0
  bucket      = google_storage_bucket.video[0].name
  policy_data = data.google_iam_policy.video[0].policy_data
}

# --- evaluation (consented clips for the in-region detector evaluation) -------------------------------

resource "google_storage_bucket" "eval" {
  count                       = var.enable_eval_bucket ? 1 : 0
  project                     = var.project
  name                        = local.names.eval
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = merge(local.labels, { data = "children-video-eval" })

  encryption {
    default_kms_key_name = google_kms_crypto_key.eval[0].id
  }

  versioning {
    enabled = false
  }

  soft_delete_policy {
    retention_duration_seconds = 0
  }

  # Every clip, label file and report is deleted eval_retention_days after upload (30 days).
  lifecycle_rule {
    condition {
      age = var.eval_retention_days
    }
    action {
      type = "Delete"
    }
  }

  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  depends_on = [google_kms_crypto_key_iam_policy.bucket_key]
}

# Nobody yet (authoritative, empty): the evaluation job, its upload sessions and the labelling tool each
# get their binding in the change that builds them (phase-1 report G-12), not before.
data "google_iam_policy" "eval" {
  count = var.enable_eval_bucket ? 1 : 0
}

resource "google_storage_bucket_iam_policy" "eval" {
  count       = var.enable_eval_bucket ? 1 : 0
  bucket      = google_storage_bucket.eval[0].name
  policy_data = data.google_iam_policy.eval[0].policy_data
}

# --- detector weights ---------------------------------------------------------------------------------

resource "google_storage_bucket" "models" {
  count                       = var.enable_models_bucket ? 1 : 0
  project                     = var.project
  name                        = local.names.models
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = merge(local.labels, { data = "model-weights" })

  encryption {
    default_kms_key_name = google_kms_crypto_key.models[0].id
  }

  # Weights are not personal data: keep earlier versions so a swap can be rolled back.
  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      num_newer_versions = 3
      with_state         = "ARCHIVED"
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_kms_crypto_key_iam_policy.bucket_key]
}

# The worker and the GPU job read the weights (each only while its job exists); nobody else is bound.
# Weights are not personal data; the GPU job reads them from Doha. The owner uploads the file with their
# own project rights (runbook section 6).
locals {
  models_readers = concat(
    var.enable_worker_job ? [local.worker_member] : [],
    var.enable_gpu_job ? [local.gpu_member] : [],
  )
}

data "google_iam_policy" "models" {
  count = var.enable_models_bucket ? 1 : 0
  dynamic "binding" {
    for_each = length(local.models_readers) > 0 ? [local.models_readers] : []
    content {
      role    = "roles/storage.objectViewer"
      members = binding.value
    }
  }
}

resource "google_storage_bucket_iam_policy" "models" {
  count       = var.enable_models_bucket ? 1 : 0
  bucket      = google_storage_bucket.models[0].name
  policy_data = data.google_iam_policy.models[0].policy_data
}
