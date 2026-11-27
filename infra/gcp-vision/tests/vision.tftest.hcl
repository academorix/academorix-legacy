# `terraform test` for infra/gcp-vision with a MOCKED google provider: no credentials, no API call, no
# project touched. Plans only. Run: terraform init -backend=false && terraform test (infra-gcp-vision.yml).

mock_provider "google" {
  # The IAM resources parse policy_data as JSON; the policies' bindings themselves are asserted below.
  mock_data "google_iam_policy" {
    defaults = {
      policy_data = "{}"
    }
  }
}

variables {
  environment = "staging"
  project     = "academorix-staging"
  region      = "me-central1"
}

run "everything_is_off_by_default" {
  command = plan

  assert {
    condition = alltrue([
      length(google_kms_key_ring.vision) == 0,
      length(google_storage_bucket.video) == 0,
      length(google_storage_bucket.eval) == 0,
      length(google_storage_bucket.models) == 0,
      length(google_artifact_registry_repository.worker) == 0,
      length(google_cloud_run_v2_job.worker) == 0,
      length(google_cloud_run_v2_job_iam_policy.worker) == 0,
    ])
    error_message = "with every switch off, the root creates nothing"
  }
}

run "another_region_is_refused" {
  command = plan
  variables {
    region = "europe-west1"
  }
  expect_failures = [var.region]
}

run "dammam_is_refused_too" {
  command = plan
  variables {
    region = "me-central2"
  }
  expect_failures = [var.region]
}

run "production_creates_nothing_before_the_signed_dpia" {
  command = plan
  variables {
    environment            = "production"
    project                = "academorix-prod"
    encore_service_account = "encore-47f7290a@academorix-prod.iam.gserviceaccount.com"
    enable_registry        = true
  }
  expect_failures = [var.assessment_signed]
}

run "the_store_needs_the_api_identity" {
  command = plan
  variables {
    enable_video_store = true
    upload_origins     = ["https://staging.console.academorix.com"]
  }
  expect_failures = [var.enable_video_store]
}

run "the_job_needs_store_registry_models_image_and_weights" {
  command = plan
  variables {
    enable_worker_job = true
  }
  expect_failures = [var.enable_worker_job]
}

run "football_weights_are_refused" {
  command = plan
  variables {
    weights_key = "models/rfdetr-small-football-v2/weights.pt"
  }
  expect_failures = [var.weights_key]
}

run "the_v2_checksum_is_refused" {
  command = plan
  variables {
    weights_sha256 = "884bb3510000000000000000000000000000000000000000000000000000c600"
  }
  expect_failures = [var.weights_sha256]
}

run "an_image_by_tag_is_refused" {
  command = plan
  variables {
    worker_image = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker:latest"
  }
  expect_failures = [var.worker_image]
}

run "an_image_from_another_region_is_refused" {
  command = plan
  variables {
    worker_image = "europe-west1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:1111111111111111111111111111111111111111111111111111111111111111"
  }
  expect_failures = [var.worker_image]
}

run "a_wildcard_upload_origin_is_refused" {
  command = plan
  variables {
    upload_origins = ["https://*.academorix.com"]
  }
  expect_failures = [var.upload_origins]
}

run "video_retention_above_30_days_is_refused" {
  command = plan
  variables {
    raw_retention_days = 31
  }
  expect_failures = [var.raw_retention_days]
}

run "eval_retention_above_30_days_is_refused" {
  command = plan
  variables {
    eval_retention_days = 31
  }
  expect_failures = [var.eval_retention_days]
}

run "a_task_above_the_cloud_run_limit_is_refused" {
  command = plan
  variables {
    task_timeout_hours = 169
  }
  expect_failures = [var.task_timeout_hours]
}

run "the_whole_stack_has_the_ruled_shape" {
  command = plan
  variables {
    encore_service_account = "encore-test@academorix-staging.iam.gserviceaccount.com"
    upload_origins         = ["https://staging.console.academorix.com"]
    enable_video_store     = true
    enable_eval_bucket     = true
    enable_registry        = true
    enable_models_bucket   = true
    enable_worker_job      = true
    worker_image           = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    callback_url           = "https://api.staging.example.test/video/worker/callback"
    weights_key            = "models/rf-detr-small/rf-detr-small.pth"
    weights_sha256         = "2222222222222222222222222222222222222222222222222222222222222222"
  }

  # Buckets: Doha, private, uniform access.
  assert {
    condition = alltrue([
      for b in [google_storage_bucket.video[0], google_storage_bucket.eval[0], google_storage_bucket.models[0]] :
      b.location == "me-central1" && b.public_access_prevention == "enforced" && b.uniform_bucket_level_access && !b.force_destroy
    ])
    error_message = "every bucket is in me-central1, public access prevention enforced, uniform access, no force_destroy"
  }

  # Children's footage keeps no deleted copy and is gone at the stated retention.
  assert {
    condition = alltrue([
      for b in [google_storage_bucket.video[0], google_storage_bucket.eval[0]] :
      !b.versioning[0].enabled && b.soft_delete_policy[0].retention_duration_seconds == 0
    ])
    error_message = "video and eval buckets: versioning off, soft delete 0"
  }
  assert {
    condition = (
      contains([for r in google_storage_bucket.video[0].lifecycle_rule : one(r.condition).age if one(r.action).type == "Delete"], 30) &&
      alltrue([for r in google_storage_bucket.video[0].lifecycle_rule : one(r.condition).age <= 30 if one(r.action).type == "Delete"])
    )
    error_message = "match video is deleted at 30 days, and nothing in the bucket lives longer"
  }
  assert {
    condition = (
      contains([for r in google_storage_bucket.eval[0].lifecycle_rule : one(r.condition).age if one(r.action).type == "Delete"], 30) &&
      alltrue([for r in google_storage_bucket.eval[0].lifecycle_rule : one(r.condition).age <= 30 if one(r.action).type == "Delete"])
    )
    error_message = "the eval bucket deletes everything within 30 days"
  }
  assert {
    condition     = google_storage_bucket.video[0].cors[0].origin == tolist(["https://staging.console.academorix.com"]) && google_storage_bucket.video[0].cors[0].method == tolist(["PUT"])
    error_message = "CORS: the listed origins only, PUT only"
  }

  # Keys rotate.
  assert {
    condition     = google_kms_crypto_key.video[0].rotation_period == "7776000s" && google_kms_key_ring.vision[0].location == "me-central1"
    error_message = "the video key rotates every 90 days, in a Doha key ring"
  }

  # The job: CPU, 8 vCPU / 32 GiB, one task, 12 hours, one retry.
  assert {
    condition = alltrue([
      google_cloud_run_v2_job.worker[0].location == "me-central1",
      google_cloud_run_v2_job.worker[0].template[0].task_count == 1,
      google_cloud_run_v2_job.worker[0].template[0].template[0].timeout == "43200s",
      google_cloud_run_v2_job.worker[0].template[0].template[0].max_retries == 1,
      google_cloud_run_v2_job.worker[0].template[0].template[0].service_account == "academorix-vision-worker@academorix-staging.iam.gserviceaccount.com",
      google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].resources[0].limits.cpu == "8",
      google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].resources[0].limits.memory == "32Gi",
    ])
    error_message = "the job is one 8 vCPU / 32 GiB task in me-central1, 12 hours, 1 retry, as the worker account"
  }

  # Least privilege: the job's whole policy is one binding (the API's runner role), the video bucket's is
  # exactly four conditional bindings, the models bucket's is the worker's read.
  assert {
    condition = (
      length(data.google_iam_policy.job[0].binding) == 1 &&
      alltrue([for b in data.google_iam_policy.job[0].binding :
        b.role == "projects/academorix-staging/roles/academorixVisionJobRunner" &&
      b.members == toset(["serviceAccount:encore-test@academorix-staging.iam.gserviceaccount.com"])])
    )
    error_message = "only the API may run the job, through the runner role"
  }
  assert {
    condition = (
      length(data.google_iam_policy.video[0].binding) == 4 &&
      alltrue([for b in data.google_iam_policy.video[0].binding : length(b.members) == 1 && length(b.condition) == 1])
    )
    error_message = "the video bucket has exactly four bindings, one member each, every one conditional on a prefix"
  }
  assert {
    condition     = toset([for b in data.google_iam_policy.video[0].binding : b.role if contains(b.members, "serviceAccount:academorix-vision-worker@academorix-staging.iam.gserviceaccount.com")]) == toset(["roles/storage.objectViewer", "roles/storage.objectCreator"])
    error_message = "the worker reads raw uploads and creates job outputs, nothing else"
  }
  assert {
    condition     = length(data.google_iam_policy.eval[0].binding) == 0
    error_message = "nobody is bound on the eval bucket until the evaluation job exists"
  }
}
