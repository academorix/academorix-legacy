# --- image repository ---------------------------------------------------------------------------------

resource "google_artifact_registry_repository" "worker" {
  count         = var.enable_registry ? 1 : 0
  project       = var.project
  location      = var.region
  repository_id = "academorix-vision"
  format        = "DOCKER"
  description   = "The vision CPU worker image (the job pins it by digest)."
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

# --- the analysis job ---------------------------------------------------------------------------------
# A Cloud Run JOB, not a service: nothing can call into it (a job has no ingress or URL). The API starts
# one execution per match with run-with-overrides, passing the per-job values (VIDEO_JOB_ID,
# VIDEO_TENANT_ID, VIDEO_ENROL_TOKEN, as BatchRunner does today); the values below are the same for every
# execution. One task per match: the tracker needs the frames in order (phase-1 report section 2).
#
# This job also runs the face-blur pass, in Doha, before anything leaves for the GPU (owner / CTO ruling,
# 28 Nov): it reads the raw/ object through the 15-minute V4 signed GET URLs the API answers in its signed
# start (VIDEO_SOURCE "parts", the default: the worker has no mode that reads with its own identity), blurs
# into its in-memory volume and writes the blurred copy under derived/ by an API-signed PUT URL. The GPU job only ever gets a signed URL of that
# blurred derived/ object (gpu.tf).

resource "google_cloud_run_v2_job" "worker" {
  count               = var.enable_worker_job ? 1 : 0
  project             = var.project
  location            = var.region
  name                = local.job_name
  deletion_protection = false # the job holds no data; turning the switch off removes it
  labels              = local.labels

  template {
    task_count  = 1
    parallelism = 1
    labels      = local.labels

    template {
      service_account       = local.worker_sa
      execution_environment = "EXECUTION_ENVIRONMENT_GEN2"
      timeout               = "${var.task_timeout_hours * 3600}s"
      max_retries           = var.max_retries

      containers {
        image = var.worker_image

        resources {
          limits = {
            cpu    = local.job_cpu
            memory = local.job_memory
          }
        }

        # Plain settings only. No secret: the callback secret (local.callback_secret_name, an Encore
        # secret whose value the owner sets) never leaves Encore (ADR 0045 section 3); the per-job enrol
        # token comes in the run overrides.
        env {
          name  = "VIDEO_CALLBACK_URL"
          value = var.callback_url
        }
        # The worker's Cloud Run mode: weights from the Doha models bucket (GCS), never S3.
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
          name  = "VIDEO_BUCKET"
          value = local.names.video
        }
        env {
          name  = "VIDEO_RAW_PREFIX"
          value = local.prefixes.raw
        }
        env {
          name  = "VIDEO_DERIVED_PREFIX"
          value = local.prefixes.derived
        }
        env {
          name  = "VIDEO_SCRATCH_DIR"
          value = local.job_scratch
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

        volume_mounts {
          name       = "scratch"
          mount_path = local.job_scratch
        }
      }

      # The raw copy and the face-blurred copy live here, in RAM only (part of the 32 GiB), never on a disk.
      # The worker deletes both at the end of every attempt; the instance's end clears them in any case.
      volumes {
        name = "scratch"
        empty_dir {
          medium     = "MEMORY"
          size_limit = "${var.cpu_scratch_gib}Gi"
        }
      }
    }
  }
}

# The API may start this one job (with overrides) and read its executions; nothing else, and nobody
# else (authoritative: the job's whole policy).
data "google_iam_policy" "job" {
  count = var.enable_worker_job ? 1 : 0
  binding {
    role    = local.roles.job_runner
    members = [local.api_member]
  }
}

resource "google_cloud_run_v2_job_iam_policy" "worker" {
  count       = var.enable_worker_job ? 1 : 0
  project     = google_cloud_run_v2_job.worker[0].project
  location    = google_cloud_run_v2_job.worker[0].location
  name        = google_cloud_run_v2_job.worker[0].name
  policy_data = data.google_iam_policy.job[0].policy_data
}
