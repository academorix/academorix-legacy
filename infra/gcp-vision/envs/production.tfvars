# production (academorix-prod, Doha me-central1): children's match video. Nothing is created: every switch
# is off, and the root refuses any production resource until the owner has signed the video DPIA
# (assessment_signed). Applied only while GCP_VISION_APPLY is 'true', after staging, and only after the
# owner's /approve on the production approval issue.
environment            = "production"
project                = "academorix-prod"
region                 = "me-central1"
encore_service_account = "encore-47f7290a@academorix-prod.iam.gserviceaccount.com"

# The owner's signature on the video DPIA (storage in me-central1 only). A pull request
# sets it to true once signed; until then no switch below can be turned on.
assessment_signed = false

enable_video_store   = false
enable_eval_bucket   = false
enable_registry      = false
enable_models_bucket = false
enable_worker_job    = false

# GPU processing outside the Middle East (owner decision 27 Nov, FIG-88): the GPU job runs in the EU, the US
# job only as a declared fallback; nothing is stored there. A pull request sets gpu_transfer_assessed = true
# once the owner has signed the DPIA addendum (EU + US processing) and the disclosure is live; until then
# no GPU switch can be turned on.
gpu_transfer_assessed  = false
gpu_region             = "europe-west4"
gpu_fallback_region    = "us-central1"
enable_gpu_registry    = false
enable_gpu_job         = false
enable_gpu_us_fallback = false

upload_origins = ["https://console.academorix.com", "https://app.academorix.com"]

raw_retention_days     = 30
derived_retention_days = 2
eval_retention_days    = 30
kms_rotation_days      = 90

task_timeout_hours = 12
max_retries        = 1
cpu_scratch_gib    = 12

gpu_task_timeout_hours = 2
gpu_scratch_gib        = 12
