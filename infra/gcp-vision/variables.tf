# Every resource of this root is behind an enable_* switch that defaults to false. Production keeps every
# switch off until the owner has signed the video DPIA (assessment_signed) and, for the GPU job, its EU / US
# processing addendum (gpu_transfer_assessed). Staging has its switches set in envs/staging.tfvars (V6, CTO
# Vision track ACA-2506, 28 Nov): nothing is applied until the owner's inputs are in (Encore's account, the
# two image digests) and the owner's GCP_VISION_APPLY switch is on (apps/academorix/help/src/internal/runbooks/gcp-vision.md section 5).

variable "environment" {
  description = "staging or production."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "project" {
  description = "The environment's own app project: academorix-staging (synthetic or licensed adult footage only) or academorix-prod (children's footage)."
  type        = string
  validation {
    condition     = var.project == lookup({ staging = "academorix-staging", production = "academorix-prod" }, var.environment, "")
    error_message = "project must be academorix-staging for staging and academorix-prod for production."
  }
}

variable "region" {
  description = "Doha: where everything is STORED. Children's footage, job outputs, weights and keys live in GCP me-central1 only (owner's rule; CTO phase-2 ruling, 27 Nov). The CPU job runs here too. Only the GPU job runs elsewhere (gpu_region, owner decision 27 Nov) and it stores nothing there. Staging uses the same region so that nothing is ever tested in a place production cannot go."
  type        = string
  validation {
    condition     = var.region == "me-central1"
    error_message = "region must be me-central1 (Doha): video is stored nowhere else, staging included."
  }
}

variable "encore_service_account" {
  description = "Encore's Cloud Run service account in this project: the API's runtime identity. It opens the upload sessions, reads results and starts the worker job. Empty until the owner reads it from the project (runbook section 4); production: encore-47f7290a@academorix-prod.iam.gserviceaccount.com."
  type        = string
  default     = ""
  validation {
    condition     = var.encore_service_account == "" || endswith(var.encore_service_account, "@${var.project}.iam.gserviceaccount.com")
    error_message = "encore_service_account must be a service account of this same project."
  }
}

variable "assessment_signed" {
  description = "Production only: true once the owner has signed the video DPIA naming me-central1 as the only place of storage (phase-1 report G-18). No production video resource is created before it. Staging ignores it (no child footage there, ever)."
  type        = bool
  default     = false
  validation {
    condition = var.assessment_signed || var.environment != "production" || !anytrue([
      var.enable_video_store, var.enable_eval_bucket, var.enable_registry, var.enable_models_bucket, var.enable_worker_job,
      var.enable_gpu_registry, var.enable_gpu_job, var.enable_gpu_us_fallback,
    ])
    error_message = "production creates no video resource before the video DPIA is signed: the owner signs it, then a pull request sets assessment_signed = true in envs/production.tfvars."
  }
}

# --- switches (all default off) ---------------------------------------------------------------------

variable "enable_video_store" {
  description = "The match video bucket (raw/ uploads, derived/ job outputs), its CMEK key and the API's object bindings."
  type        = bool
  default     = false
  validation {
    condition     = !var.enable_video_store || (var.encore_service_account != "" && length(var.upload_origins) > 0)
    error_message = "enable_video_store needs encore_service_account and at least one upload origin."
  }
}

variable "enable_eval_bucket" {
  description = "The evaluation bucket (consented clips for the in-region detector evaluation; everything deleted after eval_retention_days). No identity is bound to it until the evaluation job exists."
  type        = bool
  default     = false
}

variable "enable_registry" {
  description = "The Artifact Registry repository academorix-vision (docker, me-central1) for the CPU worker image."
  type        = bool
  default     = false
}

variable "enable_models_bucket" {
  description = "The private bucket holding the detector weights the worker reads (generic, licensed weights only)."
  type        = bool
  default     = false
}

variable "enable_worker_job" {
  description = "The Cloud Run job academorix-vision-worker (CPU, 8 vCPU / 32 GiB) and its bindings. Needs the store, the registry, the models bucket, an image pinned by digest, the callback URL and the weights."
  type        = bool
  default     = false
  validation {
    condition = !var.enable_worker_job || (
      var.enable_video_store && var.enable_registry && var.enable_models_bucket &&
      var.worker_image != "" && var.callback_url != "" && var.weights_key != "" && var.weights_sha256 != ""
    )
    error_message = "enable_worker_job needs enable_video_store, enable_registry, enable_models_bucket, worker_image, callback_url, weights_key and weights_sha256."
  }
}

variable "gpu_transfer_assessed" {
  description = "Production only: true once the owner has signed the DPIA addendum for GPU processing outside the Middle East (EU, and the US fallback; owner decision 27 Nov, FIG-88) and the disclosure \"Analysed on secure servers in the EU\" is live in the product. No production GPU resource is created before it. Staging ignores it."
  type        = bool
  default     = false
  validation {
    condition = var.gpu_transfer_assessed || var.environment != "production" || !anytrue([
      var.enable_gpu_registry, var.enable_gpu_job, var.enable_gpu_us_fallback,
    ])
    error_message = "production creates no GPU resource before the EU / US processing addendum is signed and disclosed: a pull request sets gpu_transfer_assessed = true in envs/production.tfvars."
  }
}

# --- GPU switches (all default off; owner decision 27 Nov: GPU processing in the EU, US fallback) -------

variable "enable_gpu_registry" {
  description = "The Artifact Registry repository academorix-vision-gpu (docker, gpu_region) for the GPU worker image. The image is code only: no footage and no weights."
  type        = bool
  default     = false
}

variable "enable_gpu_job" {
  description = "The GPU Cloud Run job academorix-vision-gpu in gpu_region (NVIDIA L4, 8 vCPU / 32 GiB), its IAM policy and the GPU account's read of the weights (no grant on the video bucket: it reads a signed URL of the blurred derived/ object). Off until the Doha face-blur pass is in (owner / CTO ruling, 28 Nov); off in production globally. The CPU job in Doha stays on as the second runner, so it needs enable_worker_job, plus the GPU registry and an image pinned by digest."
  type        = bool
  default     = false
  validation {
    condition = !var.enable_gpu_job || (
      var.enable_worker_job && var.enable_gpu_registry && var.gpu_worker_image != ""
    )
    error_message = "enable_gpu_job needs enable_worker_job (the Doha CPU job stays as the second runner), enable_gpu_registry and gpu_worker_image."
  }
}

variable "enable_gpu_us_fallback" {
  description = "A second GPU job, the same shape, in gpu_fallback_region (us-central1), for when the EU has no L4 capacity. Off by default; disclosed like the EU (\"or, when EU capacity is short, in the US\")."
  type        = bool
  default     = false
  validation {
    condition     = !var.enable_gpu_us_fallback || var.enable_gpu_job
    error_message = "enable_gpu_us_fallback needs enable_gpu_job: the US job is only ever the EU job's fallback."
  }
}

# --- store ------------------------------------------------------------------------------------------

variable "upload_origins" {
  description = "The browser origins that upload match video straight to the bucket with a resumable session (the console and the app). Exact https origins only: Cloud Storage CORS takes no partial wildcard."
  type        = list(string)
  default     = []
  validation {
    condition     = alltrue([for o in var.upload_origins : can(regex("^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?$", o))])
    error_message = "each upload origin must be an exact https origin with no path, port or wildcard."
  }
}

variable "raw_retention_days" {
  description = "The bucket deletes an uploaded match video this many days after upload, whatever the app did: a backstop to the app's 30-day retention timer (phase-1 report section 1, step 3). Never more than 30."
  type        = number
  default     = 30
  validation {
    condition     = var.raw_retention_days >= 1 && var.raw_retention_days <= 30 && floor(var.raw_retention_days) == var.raw_retention_days
    error_message = "raw_retention_days must be a whole number from 1 to 30."
  }
}

variable "derived_retention_days" {
  description = "The bucket deletes a job's outputs (derived/: the face-blurred copy and result.json) this many days after they were written. ADR 0045 section 2: outputs never outlive the job; the app removes them when the job settles, and this is the backstop. 2 by default: the blurred copy must outlive the GPU deadline (every attempt of a GPU task, gpu_task_timeout_hours x (max_retries + 1)), or a retry would find it gone."
  type        = number
  default     = 2
  validation {
    condition     = var.derived_retention_days >= 1 && var.derived_retention_days <= 7 && floor(var.derived_retention_days) == var.derived_retention_days
    error_message = "derived_retention_days must be a whole number from 1 to 7."
  }
  validation {
    condition     = !var.enable_gpu_job || var.derived_retention_days * 24 > var.gpu_task_timeout_hours * (var.max_retries + 1)
    error_message = "derived_retention_days must outlive the GPU deadline (gpu_task_timeout_hours x (max_retries + 1) hours): the blurred derived/ copy the GPU job reads would be deleted under a retry."
  }
}

variable "eval_retention_days" {
  description = "The evaluation bucket deletes every object this many days after upload (phase-1 report section 3a: 30 days)."
  type        = number
  default     = 30
  validation {
    condition     = var.eval_retention_days >= 1 && var.eval_retention_days <= 30 && floor(var.eval_retention_days) == var.eval_retention_days
    error_message = "eval_retention_days must be a whole number from 1 to 30."
  }
}

variable "kms_rotation_days" {
  description = "Each bucket key gets a new primary version this often (old versions stay to decrypt older objects)."
  type        = number
  default     = 90
  validation {
    condition     = var.kms_rotation_days >= 1 && var.kms_rotation_days <= 365 && floor(var.kms_rotation_days) == var.kms_rotation_days
    error_message = "kms_rotation_days must be a whole number from 1 to 365."
  }
}

variable "kms_protection_level" {
  description = "SOFTWARE, or HSM once confirmed offered in me-central1 (unverified; runbook section 7)."
  type        = string
  default     = "SOFTWARE"
  validation {
    condition     = contains(["SOFTWARE", "HSM"], var.kms_protection_level)
    error_message = "kms_protection_level must be SOFTWARE or HSM."
  }
}

# --- worker job -------------------------------------------------------------------------------------

variable "worker_image" {
  description = "The CPU worker image, pinned by digest, from this project's academorix-vision repository in me-central1. Empty until the CPU image exists (phase-1 report G-2)."
  type        = string
  default     = ""
  validation {
    # A tag (…/worker:latest, …/worker:v1, or a tag in front of a digest) can be moved to other code after
    # review; a digest cannot. Only the bare digest form runs.
    condition     = var.worker_image == "" || can(regex("^[^:@]+(:[0-9]+)?/[^:@]+@sha256:[0-9a-f]{64}$", var.worker_image))
    error_message = "worker_image must be pinned by digest (…/worker@sha256:<64 hex>): a tag is refused, with or without a digest."
  }
  validation {
    condition     = var.worker_image == "" || can(regex("^me-central1-docker\\.pkg\\.dev/${var.project}/academorix-vision/worker@sha256:[0-9a-f]{64}$", var.worker_image))
    error_message = "worker_image must be me-central1-docker.pkg.dev/<this project>/academorix-vision/worker@sha256:<digest>."
  }
}

variable "callback_url" {
  description = "The API's signed callback, POST /video/worker/callback, as an https URL (VIDEO_CALLBACK_URL). Not a secret."
  type        = string
  default     = ""
  validation {
    condition     = var.callback_url == "" || can(regex("^https://[a-z0-9.-]+/video/worker/callback$", var.callback_url))
    error_message = "callback_url must be https://<api host>/video/worker/callback."
  }
}

variable "weights_key" {
  description = "The detector weights' object key in the models bucket. CTO phase-2 ruling (27 Nov): the GENERIC licensed RF-DETR Small weights (COCO, Apache-2.0); the football fine-tunes v1 and v2 are never deployed (their training data is not licensed for this use)."
  type        = string
  default     = ""
  validation {
    condition     = var.weights_key == "" || (can(regex("^models/[a-z0-9][a-z0-9._/-]*$", var.weights_key)) && !can(regex("football", lower(var.weights_key))))
    error_message = "weights_key must be models/<name> and never a football fine-tune (CTO ruling, 27 Nov: generic licensed RF-DETR Small weights only)."
  }
}

variable "weights_sha256" {
  description = "The weights file's SHA-256, recorded here in config (envs/<env>.tfvars) and in the worker's weights register (detector_weights); the worker hashes the file it fetched from the models bucket and stops with weights_mismatch, before it reads any video, when the two differ."
  type        = string
  default     = ""
  validation {
    condition     = var.weights_sha256 == "" || can(regex("^[0-9a-f]{64}$", var.weights_sha256))
    error_message = "weights_sha256 must be 64 lowercase hex characters."
  }
  validation {
    # rfdetr-small-football-v2 (sha256 884bb351...c600, once in infra/video-analysis/src/config.ts, retired 27 Nov): never deployed.
    condition     = !can(regex("^884bb351[0-9a-f]{52}c600$", var.weights_sha256))
    error_message = "these are the football v2 weights, which are never deployed (CTO ruling, 27 Nov): use the generic RF-DETR Small weights."
  }
}

variable "detector_weights" {
  description = "The worker's weights register key (ACADEMORIX_DETECTOR_WEIGHTS; workers/academorix/vision-worker/src/worker/detectors/weights.py, ADR 0073). The register names the object key and SHA-256 the worker expects for this key; weights_key and weights_sha256 above must be the same file (V2 makes the worker refuse a difference). Only shipped weights run in a cloud job."
  type        = string
  default     = "rfdetr-small-coco"
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{0,62}$", var.detector_weights)) && !can(regex("football", var.detector_weights))
    error_message = "detector_weights must be a register key (lowercase, digits, dashes) and never a football fine-tune (CTO ruling, 27 Nov)."
  }
}

variable "task_timeout_hours" {
  description = "How long one analysis may run. 12 hours covers the 1 to 2.8 hours a 60-minute match is estimated to take on 8 vCPU (phase-1 report section 2); Cloud Run jobs allow up to 168 hours for a CPU task."
  type        = number
  default     = 12
  validation {
    condition     = var.task_timeout_hours >= 1 && var.task_timeout_hours <= 168 && floor(var.task_timeout_hours) == var.task_timeout_hours
    error_message = "task_timeout_hours must be a whole number from 1 to 168 (the Cloud Run jobs limit for a CPU task)."
  }
}

variable "max_retries" {
  description = "How many times Cloud Run retries a failed task (0 to 10). Each retry starts a new attempt, which the signed callback treats as a fresh start (ADR 0045 section 3)."
  type        = number
  default     = 1
  validation {
    condition     = var.max_retries >= 0 && var.max_retries <= 10 && floor(var.max_retries) == var.max_retries
    error_message = "max_retries must be a whole number from 0 to 10."
  }
}

variable "cpu_scratch_gib" {
  description = "The CPU job's working space: an in-memory volume (RAM, never a disk) of this size, inside the job's 32 GiB, mounted at VIDEO_SCRATCH_DIR. It holds one attempt's raw copy and the face-blurred copy the job writes back to derived/ before anything leaves for the GPU. The worker deletes both at the end; they are gone with the instance in any case."
  type        = number
  default     = 12
  validation {
    condition     = var.cpu_scratch_gib >= 1 && var.cpu_scratch_gib <= 16 && floor(var.cpu_scratch_gib) == var.cpu_scratch_gib
    error_message = "cpu_scratch_gib must be a whole number from 1 to 16 (half of the job's 32 GiB at most: the rest is the analysis itself)."
  }
}

# --- GPU job (processing only; nothing is stored in these regions) ----------------------------------

variable "gpu_region" {
  description = "Where the GPU job runs: europe-west4 (Netherlands), which offers the NVIDIA L4 to Cloud Run jobs (apps/academorix/help/src/internal/runbooks/gcp-vision.md section 10). Owner decision 27 Nov (FIG-88): GPU processing outside the Middle East is allowed and always disclosed; stored data stays in Doha."
  type        = string
  default     = "europe-west4"
  validation {
    condition     = var.gpu_region == "europe-west4"
    error_message = "gpu_region must be europe-west4: the GPU job runs in the EU only (with us-central1 as the declared fallback, gpu_fallback_region)."
  }
}

variable "gpu_fallback_region" {
  description = "The declared US fallback for the GPU job: us-central1 (Iowa, NVIDIA L4 on Cloud Run jobs). Its job exists only while enable_gpu_us_fallback is on."
  type        = string
  default     = "us-central1"
  validation {
    condition     = var.gpu_fallback_region == "us-central1"
    error_message = "gpu_fallback_region must be us-central1, the one declared US fallback."
  }
}

variable "gpu_worker_image" {
  description = "The GPU worker image, pinned by digest, from this project's academorix-vision-gpu repository in gpu_region. Both GPU jobs (EU and the US fallback) run this one image."
  type        = string
  default     = ""
  validation {
    # A tag (…/worker-gpu:latest, …/worker-gpu:v1, or a tag in front of a digest) can be moved to other code
    # after review; a digest cannot. Only the bare digest form runs, in both GPU jobs.
    condition     = var.gpu_worker_image == "" || can(regex("^[^:@]+(:[0-9]+)?/[^:@]+@sha256:[0-9a-f]{64}$", var.gpu_worker_image))
    error_message = "gpu_worker_image must be pinned by digest (…/worker-gpu@sha256:<64 hex>): a tag is refused, with or without a digest."
  }
  validation {
    condition     = var.gpu_worker_image == "" || can(regex("^${var.gpu_region}-docker\\.pkg\\.dev/${var.project}/academorix-vision-gpu/worker-gpu@sha256:[0-9a-f]{64}$", var.gpu_worker_image))
    error_message = "gpu_worker_image must be europe-west4-docker.pkg.dev/<this project>/academorix-vision-gpu/worker-gpu@sha256:<digest>."
  }
}

variable "gpu_task_timeout_hours" {
  description = "How long one GPU analysis may run. Cloud Run allows at most 12 hours for a task with a GPU (long-running GPU jobs are a preview feature, runbook section 10). GPU tasks are not live-migrated: a maintenance event ends them and the retry, or the Doha CPU job, takes over."
  type        = number
  default     = 2
  validation {
    condition     = var.gpu_task_timeout_hours >= 1 && var.gpu_task_timeout_hours <= 12 && floor(var.gpu_task_timeout_hours) == var.gpu_task_timeout_hours
    error_message = "gpu_task_timeout_hours must be a whole number from 1 to 12 (the Cloud Run limit for a task with a GPU)."
  }
}

variable "gpu_scratch_gib" {
  description = "The GPU job's only working space: an in-memory volume (RAM, never a disk) of this size, inside the job's 32 GiB, that holds the transient copy of the face-blurred video (read by a signed URL of the blurred derived/ object) for one attempt. The worker deletes it at the end; it is gone with the instance in any case."
  type        = number
  default     = 12
  validation {
    condition     = var.gpu_scratch_gib >= 1 && var.gpu_scratch_gib <= 16 && floor(var.gpu_scratch_gib) == var.gpu_scratch_gib
    error_message = "gpu_scratch_gib must be a whole number from 1 to 16 (half of the job's memory at most)."
  }
}
