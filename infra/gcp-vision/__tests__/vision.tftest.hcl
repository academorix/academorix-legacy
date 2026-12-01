# `terraform test` for infra/gcp-vision with a MOCKED google provider: no credentials, no API call, no
# project touched. Plans only. Run: terraform init -backend=false && terraform test -test-directory=__tests__ (infra-gcp-vision.yml).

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
      length(google_artifact_registry_repository.gpu) == 0,
      length(google_cloud_run_v2_job.gpu) == 0,
      length(google_cloud_run_v2_job_iam_policy.gpu) == 0,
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

  # The job: CPU, 8 vCPU / 32 GiB, one task, 12 hours, one retry; its working space (the face-blur pass)
  # a 12 GiB in-memory volume at VIDEO_SCRATCH_DIR.
  assert {
    condition = alltrue([
      google_cloud_run_v2_job.worker[0].location == "me-central1",
      google_cloud_run_v2_job.worker[0].template[0].task_count == 1,
      google_cloud_run_v2_job.worker[0].template[0].template[0].timeout == "43200s",
      google_cloud_run_v2_job.worker[0].template[0].template[0].max_retries == 1,
      google_cloud_run_v2_job.worker[0].template[0].template[0].service_account == "academorix-vision-worker@academorix-staging.iam.gserviceaccount.com",
      google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].resources[0].limits.cpu == "8",
      google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].resources[0].limits.memory == "32Gi",
      google_cloud_run_v2_job.worker[0].template[0].template[0].volumes[0].empty_dir[0].medium == "MEMORY",
      google_cloud_run_v2_job.worker[0].template[0].template[0].volumes[0].empty_dir[0].size_limit == "12Gi",
      google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].volume_mounts[0].mount_path == "/scratch",
      { for e in google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].env : e.name => e.value }["VIDEO_SCRATCH_DIR"] == "/scratch",
    ])
    error_message = "the job is one 8 vCPU / 32 GiB task in me-central1, 12 hours, 1 retry, as the worker account, with a 12 GiB in-memory volume at VIDEO_SCRATCH_DIR"
  }

  # derived/ (the blurred copy, result.json) is deleted at 2 days, outliving the GPU deadline.
  assert {
    condition     = contains([for r in google_storage_bucket.video[0].lifecycle_rule : one(r.condition).age if one(r.action).type == "Delete" && one(r.condition).matches_prefix == tolist(["derived/"])], 2)
    error_message = "derived/ is deleted 2 days after it was written"
  }

  # Least privilege: the job's whole policy is one binding (the API's runner role), the video bucket's is
  # exactly three conditional bindings (no create grant for the worker: derived/ writes are API-signed
  # URLs), the models bucket's is the worker's read.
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
      length(data.google_iam_policy.video[0].binding) == 3 &&
      alltrue([for b in data.google_iam_policy.video[0].binding : length(b.members) == 1 && length(b.condition) == 1])
    )
    error_message = "the video bucket has exactly three bindings, one member each, every one conditional on a prefix"
  }
  assert {
    condition = (
      [for b in data.google_iam_policy.video[0].binding : b.role if contains(b.members, "serviceAccount:academorix-vision-worker@academorix-staging.iam.gserviceaccount.com")] == ["roles/storage.objectViewer"] &&
      alltrue([for b in data.google_iam_policy.video[0].binding : one(b.condition).expression == "resource.name.startsWith(\"projects/_/buckets/academorix-staging-vision-video/objects/raw/\")" if contains(b.members, "serviceAccount:academorix-vision-worker@academorix-staging.iam.gserviceaccount.com")])
    )
    error_message = "the worker reads raw uploads only; it writes nothing with its own identity"
  }
  assert {
    condition     = length(data.google_iam_policy.eval[0].binding) == 0
    error_message = "nobody is bound on the eval bucket until the evaluation job exists"
  }
}

# --- the GPU job (owner decision 27 Nov: processing in the EU, US fallback; storage stays in Doha) ---------

run "the_gpu_job_runs_in_europe_west4_only" {
  command = plan
  variables {
    gpu_region = "europe-west1"
  }
  expect_failures = [var.gpu_region]
}

run "the_gpu_job_never_runs_in_doha_either" {
  command = plan
  variables {
    gpu_region = "me-central1"
  }
  expect_failures = [var.gpu_region]
}

run "the_us_fallback_is_us_central1_only" {
  command = plan
  variables {
    gpu_fallback_region = "us-east4"
  }
  expect_failures = [var.gpu_fallback_region]
}

run "the_us_fallback_needs_the_eu_job" {
  command = plan
  variables {
    enable_gpu_us_fallback = true
  }
  expect_failures = [var.enable_gpu_us_fallback]
}

run "the_gpu_job_needs_the_cpu_job_registry_and_image" {
  command = plan
  variables {
    enable_gpu_job = true
  }
  expect_failures = [var.enable_gpu_job]
}

run "production_creates_no_gpu_resource_before_the_transfer_addendum" {
  command = plan
  variables {
    environment            = "production"
    project                = "academorix-prod"
    encore_service_account = "encore-47f7290a@academorix-prod.iam.gserviceaccount.com"
    assessment_signed      = true
    enable_gpu_registry    = true
  }
  expect_failures = [var.gpu_transfer_assessed]
}

run "a_gpu_image_from_doha_is_refused" {
  command = plan
  variables {
    gpu_worker_image = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:1111111111111111111111111111111111111111111111111111111111111111"
  }
  expect_failures = [var.gpu_worker_image]
}

run "a_gpu_image_by_tag_is_refused" {
  command = plan
  variables {
    gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu:latest"
  }
  expect_failures = [var.gpu_worker_image]
}

# V6: a GPU image runs by digest only. A tag in front of a digest is still a tag, and a short digest is
# not a digest.
run "a_gpu_image_with_a_tag_and_a_digest_is_refused" {
  command = plan
  variables {
    gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu:v1@sha256:3333333333333333333333333333333333333333333333333333333333333333"
  }
  expect_failures = [var.gpu_worker_image]
}

run "a_short_gpu_digest_is_refused" {
  command = plan
  variables {
    gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:3333"
  }
  expect_failures = [var.gpu_worker_image]
}

run "a_cpu_image_with_a_tag_and_a_digest_is_refused" {
  command = plan
  variables {
    worker_image = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker:v1@sha256:1111111111111111111111111111111111111111111111111111111111111111"
  }
  expect_failures = [var.worker_image]
}

run "a_football_register_key_is_refused" {
  command = plan
  variables {
    detector_weights = "rfdetr-small-football-v2"
  }
  expect_failures = [var.detector_weights]
}

run "a_gpu_task_above_twelve_hours_is_refused" {
  command = plan
  variables {
    gpu_task_timeout_hours = 13
  }
  expect_failures = [var.gpu_task_timeout_hours]
}

run "the_gpu_stack_has_the_ruled_shape" {
  command = plan
  variables {
    encore_service_account = "encore-test@academorix-staging.iam.gserviceaccount.com"
    upload_origins         = ["https://staging.console.academorix.com"]
    enable_video_store     = true
    enable_registry        = true
    enable_models_bucket   = true
    enable_worker_job      = true
    enable_gpu_registry    = true
    enable_gpu_job         = true
    worker_image           = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    gpu_worker_image       = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:3333333333333333333333333333333333333333333333333333333333333333"
    callback_url           = "https://api.staging.example.test/video/worker/callback"
    weights_key            = "models/rf-detr-small/rf-detr-small.pth"
    weights_sha256         = "2222222222222222222222222222222222222222222222222222222222222222"
  }

  # The US fallback is off unless switched on: one GPU job, in the EU.
  assert {
    condition     = keys(google_cloud_run_v2_job.gpu) == ["eu"] && google_cloud_run_v2_job.gpu["eu"].location == "europe-west4"
    error_message = "with the fallback off there is exactly one GPU job, in europe-west4"
  }

  # V6: both jobs run the worker's Cloud Run mode and carry the same weights setting: the register key,
  # the object in the Doha models bucket and the SHA-256 the worker checks before it reads any video.
  assert {
    condition = alltrue([
      for env in [
        { for e in google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].env : e.name => e.value },
        { for e in google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].env : e.name => e.value },
        ] : (
        env["VIDEO_RUNNER"] == "cloudrun" &&
        env["WEIGHTS_STORE"] == "gcs" &&
        env["ACADEMORIX_DETECTOR_WEIGHTS"] == "rfdetr-small-coco" &&
        env["WEIGHTS_BUCKET"] == "academorix-staging-vision-models" &&
        env["WEIGHTS_KEY"] == "models/rf-detr-small/rf-detr-small.pth" &&
        env["WEIGHTS_SHA256"] == "2222222222222222222222222222222222222222222222222222222222222222"
      )
    ])
    error_message = "both jobs: VIDEO_RUNNER=cloudrun, WEIGHTS_STORE=gcs, and the configured register key, weights object and SHA-256"
  }

  # The callback secret is a name only: no job carries it, the output names the Encore secret.
  assert {
    condition = (
      output.callback_secret_name == "VideoWorkerCallbackSecret" &&
      alltrue([for e in google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].env : !strcontains(lower(e.name), "secret")]) &&
      alltrue([for e in google_cloud_run_v2_job.worker[0].template[0].template[0].containers[0].env : !strcontains(lower(e.name), "secret")])
    )
    error_message = "the callback secret is referred to by its Encore name only and reaches no job"
  }
  assert {
    condition     = output.weights.object == "gs://academorix-staging-vision-models/models/rf-detr-small/rf-detr-small.pth" && output.weights.sha256 == "2222222222222222222222222222222222222222222222222222222222222222"
    error_message = "the weights output names the Doha models bucket object and its SHA-256"
  }

  # Storage stays in Doha: every bucket and the key ring in me-central1; the CPU job too.
  assert {
    condition = alltrue(concat(
      [for b in concat(google_storage_bucket.video, google_storage_bucket.models) : b.location == "me-central1"],
      [google_kms_key_ring.vision[0].location == "me-central1", google_cloud_run_v2_job.worker[0].location == "me-central1"],
    ))
    error_message = "every bucket, the key ring and the CPU job stay in me-central1"
  }

  # The job: NVIDIA L4, one GPU, 8 vCPU / 32 GiB, no zonal redundancy, a task within the GPU limit.
  assert {
    condition = alltrue([
      google_cloud_run_v2_job.gpu["eu"].template[0].task_count == 1,
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].node_selector[0].accelerator == "nvidia-l4",
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].gpu_zonal_redundancy_disabled,
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].timeout == "7200s",
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].service_account == "academorix-vision-gpu@academorix-staging.iam.gserviceaccount.com",
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].resources[0].limits["nvidia.com/gpu"] == "1",
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].resources[0].limits.cpu == "8",
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].resources[0].limits.memory == "32Gi",
    ])
    error_message = "the GPU job is one L4 task, 8 vCPU / 32 GiB, no zonal redundancy, 2 hours, as the GPU account"
  }

  # The transient copy lives in RAM only.
  assert {
    condition = (
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].volumes[0].empty_dir[0].medium == "MEMORY" &&
      google_cloud_run_v2_job.gpu["eu"].template[0].template[0].volumes[0].empty_dir[0].size_limit == "12Gi"
    )
    error_message = "the GPU job's only working space is a 12 GiB in-memory volume"
  }

  # The EU registry holds the image.
  assert {
    condition     = google_artifact_registry_repository.gpu[0].location == "europe-west4" && google_artifact_registry_repository.gpu[0].repository_id == "academorix-vision-gpu"
    error_message = "the GPU image repository is academorix-vision-gpu in europe-west4"
  }

  # Least privilege: only the API runs the GPU job; the GPU account reads the weights and holds nothing on
  # the video bucket (it reads a signed URL of the blurred derived/ object and writes result.json by a
  # signed PUT URL, both carrying the API's grants).
  assert {
    condition = (
      length(data.google_iam_policy.gpu_job[0].binding) == 1 &&
      alltrue([for b in data.google_iam_policy.gpu_job[0].binding :
        b.role == "projects/academorix-staging/roles/academorixVisionJobRunner" &&
      b.members == toset(["serviceAccount:encore-test@academorix-staging.iam.gserviceaccount.com"])])
    )
    error_message = "only the API may run the GPU job, through the runner role"
  }
  assert {
    condition = (
      length(data.google_iam_policy.video[0].binding) == 3 &&
      length([for b in data.google_iam_policy.video[0].binding : b.role if contains(b.members, "serviceAccount:academorix-vision-gpu@academorix-staging.iam.gserviceaccount.com")]) == 0
    )
    error_message = "the GPU account holds no grant on the video bucket: signed URLs of the blurred derived/ object only"
  }
  assert {
    condition = (
      length(data.google_iam_policy.models[0].binding) == 1 &&
      alltrue([for b in data.google_iam_policy.models[0].binding : b.role == "roles/storage.objectViewer" && b.members == toset([
        "serviceAccount:academorix-vision-worker@academorix-staging.iam.gserviceaccount.com",
        "serviceAccount:academorix-vision-gpu@academorix-staging.iam.gserviceaccount.com",
      ])])
    )
    error_message = "the CPU and GPU accounts read the weights, nobody else"
  }
}

run "derived_retention_shorter_than_the_gpu_deadline_is_refused" {
  command = plan
  variables {
    encore_service_account = "encore-test@academorix-staging.iam.gserviceaccount.com"
    upload_origins         = ["https://staging.console.academorix.com"]
    enable_video_store     = true
    enable_registry        = true
    enable_models_bucket   = true
    enable_worker_job      = true
    enable_gpu_registry    = true
    enable_gpu_job         = true
    worker_image           = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    gpu_worker_image       = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:3333333333333333333333333333333333333333333333333333333333333333"
    callback_url           = "https://api.staging.example.test/video/worker/callback"
    weights_key            = "models/rf-detr-small/rf-detr-small.pth"
    weights_sha256         = "2222222222222222222222222222222222222222222222222222222222222222"
    derived_retention_days = 1
    gpu_task_timeout_hours = 12
    max_retries            = 1
  }
  expect_failures = [var.derived_retention_days]
}

run "a_cpu_scratch_above_half_the_job_memory_is_refused" {
  command = plan
  variables {
    cpu_scratch_gib = 17
  }
  expect_failures = [var.cpu_scratch_gib]
}

run "the_us_fallback_is_the_same_job_in_us_central1" {
  command = plan
  variables {
    encore_service_account = "encore-test@academorix-staging.iam.gserviceaccount.com"
    upload_origins         = ["https://staging.console.academorix.com"]
    enable_video_store     = true
    enable_registry        = true
    enable_models_bucket   = true
    enable_worker_job      = true
    enable_gpu_registry    = true
    enable_gpu_job         = true
    enable_gpu_us_fallback = true
    worker_image           = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    gpu_worker_image       = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:3333333333333333333333333333333333333333333333333333333333333333"
    callback_url           = "https://api.staging.example.test/video/worker/callback"
    weights_key            = "models/rf-detr-small/rf-detr-small.pth"
    weights_sha256         = "2222222222222222222222222222222222222222222222222222222222222222"
  }

  assert {
    condition = (
      keys(google_cloud_run_v2_job.gpu) == ["eu", "us"] &&
      google_cloud_run_v2_job.gpu["us"].location == "us-central1" &&
      google_cloud_run_v2_job.gpu["us"].template[0].template[0].containers[0].image == google_cloud_run_v2_job.gpu["eu"].template[0].template[0].containers[0].image &&
      keys(google_cloud_run_v2_job_iam_policy.gpu) == ["eu", "us"] &&
      length(google_artifact_registry_repository.gpu) == 1
    )
    error_message = "the fallback is the same job and image in us-central1, with its own runner-only policy, and no second repository"
  }
}
