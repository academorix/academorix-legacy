# The GPU analysis job: processing in the EU, storage in Doha (owner decision 27 Nov, FIG-88; ACA-847,
# ACA-2269). GPU processing outside the Middle East is allowed and always disclosed ("Analysed on secure
# servers in the EU"); every STORED byte stays in me-central1.
#
# Data flow (runbook section 10):
#   1. Blur first, in Doha (owner / CTO ruling, 28 Nov): the CPU job (job.tf) reads the raw/ object, blurs
#      every face and writes the blurred copy under derived/ by an API-signed PUT URL. Nothing leaves Doha
#      before that copy exists; enable_gpu_job stays off until the blur pass is in, and off in production.
#   2. The API starts one GPU execution per match (run-with-overrides, the same per-job values as the CPU job).
#   3. The worker asks the API, with its per-job enrol token, for a short-lived V4 signed URL of the blurred
#      derived/ object in the Doha video bucket (ADR 0045 section 2), and reads it into an in-memory volume.
#      Never a raw/ object: the API mints no GPU URL for raw/.
#   4. It analyses on the L4, writes result.json to derived/ in Doha by a second API-signed PUT URL, calls
#      back, and deletes its in-memory copy. The volume is RAM, never a disk, and ends with the instance.
# The GPU account holds NO grant on the video bucket: both signed URLs carry the API's own grants on
# derived/ (storage.tf), and nothing else is needed. No EU bucket exists either: there is nothing at rest
# outside Doha to expire, protect or delete.
#
# The CPU job in Doha (job.tf) stays as the second runner: GPU capacity without zonal redundancy is
# best-effort, and GPU tasks are not live-migrated.

locals {
  gpu_sa         = "academorix-vision-gpu@${var.project}.iam.gserviceaccount.com"
  gpu_member     = "serviceAccount:${local.gpu_sa}"
  gpu_job_name   = "academorix-vision-gpu"
  gpu_repository = "academorix-vision-gpu"

  # One job per enabled region, the same shape in each: the EU, and the declared US fallback only when its
  # own switch is on.
  gpu_jobs = merge(
    var.enable_gpu_job ? { eu = var.gpu_region } : {},
    var.enable_gpu_job && var.enable_gpu_us_fallback ? { us = var.gpu_fallback_region } : {},
  )

  # Google's recommended L4 shape (minimum 4 vCPU / 16 GiB; runbook section 10), one GPU per task.
  gpu_type    = "nvidia-l4"
  gpu_count   = "1"
  gpu_cpu     = "8"
  gpu_memory  = "32Gi"
  gpu_scratch = "/scratch"
}

# --- image repository (EU; code only, no footage, no weights) -------------------------------------------

resource "google_artifact_registry_repository" "gpu" {
  count         = var.enable_gpu_registry ? 1 : 0
  project       = var.project
  location      = var.gpu_region
  repository_id = local.gpu_repository
  format        = "DOCKER"
  description   = "The vision GPU worker image (both GPU jobs pin it by digest). Code only: no footage, no weights."
  labels        = local.labels

  docker_config {
    immutable_tags = true
  }

  cleanup_policy_dry_run = false
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions {
      keep_count = 10
    }
  }
  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition {
      older_than = "2592000s"
    }
  }
}

# --- the GPU jobs ---------------------------------------------------------------------------------------

resource "google_cloud_run_v2_job" "gpu" {
  for_each            = local.gpu_jobs
  project             = var.project
  location            = each.value
  name                = local.gpu_job_name
  deletion_protection = false # the job holds no data; turning the switch off removes it
  labels              = merge(local.labels, { runner = "gpu-${each.key}" })

  template {
    task_count  = 1
    parallelism = 1
    labels      = merge(local.labels, { runner = "gpu-${each.key}" })

    template {
      service_account       = local.gpu_sa
      execution_environment = "EXECUTION_ENVIRONMENT_GEN2"
      timeout               = "${var.gpu_task_timeout_hours * 3600}s"
      max_retries           = var.max_retries

      # Cloud Run jobs with a GPU run without zonal redundancy (Google's GPU jobs page).
      gpu_zonal_redundancy_disabled = true

      node_selector {
        accelerator = local.gpu_type
      }

      containers {
        image = var.gpu_worker_image

        resources {
          limits = {
            cpu              = local.gpu_cpu
            memory           = local.gpu_memory
            "nvidia.com/gpu" = local.gpu_count
          }
        }

        volume_mounts {
          name       = "scratch"
          mount_path = local.gpu_scratch
        }

        # Plain settings only, as the CPU job (no secret; ADR 0045 section 3). No raw/ prefix: the video
        # comes by a signed URL of the blurred derived/ object, minted by the API per attempt, never by the
        # job's own identity.
        env {
          name  = "VIDEO_CALLBACK_URL"
          value = var.callback_url
        }
        # The worker's Cloud Run mode: weights from the Doha models bucket (GCS), checked against
        # WEIGHTS_SHA256 before any video is read.
        env {
          name  = "VIDEO_RUNNER"
          value = "cloudrun"
        }
        env {
          name  = "WEIGHTS_STORE"
          value = "gcs"
        }
        env {
          name  = "ACADEMORIX_DETECTOR_WEIGHTS"
          value = var.detector_weights
        }
        env {
          name  = "VIDEO_SOURCE"
          value = "signed-url"
        }
        env {
          name  = "VIDEO_BUCKET"
          value = local.names.video
        }
        env {
          name  = "VIDEO_DERIVED_PREFIX"
          value = local.prefixes.derived
        }
        env {
          name  = "VIDEO_SCRATCH_DIR"
          value = local.gpu_scratch
        }
        env {
          name  = "VISION_PROCESSING_REGION"
          value = each.value
        }
        env {
          name  = "WEIGHTS_BUCKET"
          value = local.names.models
        }
        env {
          name  = "WEIGHTS_KEY"
          value = var.weights_key
        }
        env {
          name  = "WEIGHTS_SHA256"
          value = var.weights_sha256
        }
      }

      # The transient copy of the blurred video lives here, in RAM only (part of the 32 GiB), never on a
      # disk and never in an EU bucket. The worker deletes it at the end; the instance's end clears it.
      volumes {
        name = "scratch"
        empty_dir {
          medium     = "MEMORY"
          size_limit = "${var.gpu_scratch_gib}Gi"
        }
      }
    }
  }
}

# The API may start these jobs (with overrides) and read their executions; nothing else, and nobody else
# (authoritative: each job's whole policy).
data "google_iam_policy" "gpu_job" {
  count = var.enable_gpu_job ? 1 : 0
  binding {
    role    = local.roles.job_runner
    members = [local.api_member]
  }
}

resource "google_cloud_run_v2_job_iam_policy" "gpu" {
  for_each    = local.gpu_jobs
  project     = google_cloud_run_v2_job.gpu[each.key].project
  location    = google_cloud_run_v2_job.gpu[each.key].location
  name        = google_cloud_run_v2_job.gpu[each.key].name
  policy_data = data.google_iam_policy.gpu_job[0].policy_data
}
