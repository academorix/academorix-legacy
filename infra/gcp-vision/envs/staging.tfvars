# staging (academorix-staging, Doha me-central1): synthetic or licensed adult footage only, never a child.
# The switches are set (V6, CTO Vision track ACA-2506, 28 Nov) in two stages, because an image can only be
# pushed once its registry exists: stage 1 (on now) the store, the models bucket and both registries; stage 2
# the CPU job in Doha and the GPU job in the EU, with the two image digests. Nothing is applied until the
# owner's inputs below are in, so `ci.sh ready staging` passes (until then CI skips the plan with a notice
# naming what is missing), and the owner's GCP_VISION_APPLY switch is 'true' (runbook section 5).
environment = "staging"
project     = "academorix-staging"
region      = "me-central1"

# OWNER INPUT 1 (in, 28 Nov via the CTO): Encore's runtime account in academorix-staging (runbook section 4),
# read from the project (Cloud Run → the Encore service encore-0f0fb8ac → Security → Service account).
encore_service_account = "encore-c49a95df@academorix-staging.iam.gserviceaccount.com"

enable_video_store   = true
enable_registry      = true
enable_models_bucket = true
# Stage 2: true in the same pull request that sets worker_image (below).
enable_worker_job = false
# Off: the evaluation bucket goes on with the evaluation job (G-12), under its own consent purpose and DPIA
# row (runbook section 5, step 5).
enable_eval_bucket = false

# GPU processing in the EU (owner decision 27 Nov, FIG-88), the US job only as a declared fallback; nothing
# is stored there. The fallback stays off until the EU lacks L4 capacity (runbook section 10).
gpu_region             = "europe-west4"
gpu_fallback_region    = "us-central1"
enable_gpu_registry    = true
enable_gpu_job         = false
enable_gpu_us_fallback = false

# Stage 2: the two worker images, pinned by DIGEST (a tag is refused by validation and by `ci.sh ready`).
# Empty until the image job (infra-gcp-vision.yml, "Run workflow" on main with `images` ticked; runbook
# section 5) has built and pushed them once stage 1 has made the registries; it opens the pull request
# that sets these two lines and nothing else (packages/academorix/cli/src/core/scripts/ci/vision-image-pin.script.mjs). That same pull request
# then sets enable_worker_job = true; enable_gpu_job stays false until the Doha face-blur pass is in
# (owner / CTO ruling, 28 Nov: nothing leaves for the GPU unblurred):
#   worker_image     = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:<64 hex>"
#   gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:<64 hex>"
worker_image     = ""
gpu_worker_image = ""

# The API's signed callback (not a secret). The callback secret itself is the Encore secret
# VideoWorkerCallbackSecret: its value is set by the owner with `encore secret set`, never in a file.
callback_url = "https://staging.api.academorix.com/video/worker/callback"

# The detector weights: the generic RF-DETR Small COCO checkpoint (Apache-2.0), in the Doha models bucket.
# The SHA-256 is the one in the worker's weights register (workers/academorix/vision-worker/src/worker/detectors/weights.py,
# record rfdetr-small-coco, ADR 0073); the worker hashes the fetched file and stops before any video on a
# mismatch. The owner uploads the file (runbook section 6).
detector_weights = "rfdetr-small-coco"
weights_key      = "models/rfdetr-small-coco/rf-detr-small.pth"
weights_sha256   = "d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33"

upload_origins = ["https://staging.console.academorix.com", "https://staging.academorix.com"]

raw_retention_days     = 30
derived_retention_days = 2
eval_retention_days    = 30
kms_rotation_days      = 90

task_timeout_hours = 12
max_retries        = 1
cpu_scratch_gib    = 12

gpu_task_timeout_hours = 2
gpu_scratch_gib        = 12
