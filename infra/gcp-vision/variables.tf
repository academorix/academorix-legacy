# Every resource of this root is behind an enable_* switch that defaults to false and is false in both
# tfvars. The switches are turned on one pull request at a time (docs/runbooks/gcp-vision.md section 5),
# never by an agent, and production only after the owner has signed the video DPIA (assessment_signed).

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
  description = "Doha. Children's footage is stored and processed in GCP me-central1 only (owner's rule; CTO phase-2 ruling, 27 Nov). Staging uses the same region so that nothing is ever tested in a place production cannot go."
  type        = string
  validation {
    condition     = var.region == "me-central1"
    error_message = "region must be me-central1 (Doha): video is stored and analysed nowhere else, staging included."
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
  description = "Production only: true once the owner has signed the video DPIA naming me-central1 as the only place of storage and processing (phase-1 report G-18). No production video resource is created before it. Staging ignores it (no child footage there, ever)."
  type        = bool
  default     = false
  validation {
    condition = var.assessment_signed || var.environment != "production" || !anytrue([
      var.enable_video_store, var.enable_eval_bucket, var.enable_registry, var.enable_models_bucket, var.enable_worker_job,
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
  description = "The bucket deletes a job's outputs (derived/) this many days after they were written. ADR 0045 section 2: outputs never outlive the job; the app removes them when the job settles, and this is the backstop."
  type        = number
  default     = 1
  validation {
    condition     = var.derived_retention_days >= 1 && var.derived_retention_days <= 7 && floor(var.derived_retention_days) == var.derived_retention_days
    error_message = "derived_retention_days must be a whole number from 1 to 7."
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
  description = "The weights file's SHA-256 (recorded in docs/policies/third-party-models.md); the worker checks it before it reads any video."
  type        = string
  default     = ""
  validation {
    condition     = var.weights_sha256 == "" || can(regex("^[0-9a-f]{64}$", var.weights_sha256))
    error_message = "weights_sha256 must be 64 lowercase hex characters."
  }
  validation {
    # rfdetr-small-football-v2 (sha256 884bb351...c600, infra/video-analysis/src/config.ts): never deployed.
    condition     = !can(regex("^884bb351[0-9a-f]{52}c600$", var.weights_sha256))
    error_message = "these are the football v2 weights, which are never deployed (CTO ruling, 27 Nov): use the generic RF-DETR Small weights."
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
