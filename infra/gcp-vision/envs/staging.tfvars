# staging (academorix-staging, Doha me-central1): synthetic or licensed adult footage only, never a child.
# Nothing is created: every switch is off. Each switch is turned on in its own pull request, in the order
# of docs/runbooks/gcp-vision.md section 5, and only applied while GCP_VISION_APPLY is 'true'.
environment = "staging"
project     = "academorix-staging"
region      = "me-central1"

# Deliberately unset until the owner reads Encore's runtime account in academorix-staging (runbook
# section 4). The store and the job refuse to plan without it.
# encore_service_account = ""

enable_video_store   = false
enable_eval_bucket   = false
enable_registry      = false
enable_models_bucket = false
enable_worker_job    = false

# GPU processing in the EU (owner decision 27 Nov, FIG-88), the US job only as a declared fallback; nothing
# is stored there. Turned on after the CPU job (runbook section 5).
gpu_region             = "europe-west4"
gpu_fallback_region    = "us-central1"
enable_gpu_registry    = false
enable_gpu_job         = false
enable_gpu_us_fallback = false

upload_origins = ["https://staging.console.academorix.com", "https://staging.academorix.com"]

raw_retention_days     = 30
derived_retention_days = 1
eval_retention_days    = 30
kms_rotation_days      = 90

task_timeout_hours = 12
max_retries        = 1

gpu_task_timeout_hours = 2
gpu_scratch_gib        = 12
