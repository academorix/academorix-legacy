variable "environment" {
  description = "staging or production."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "project" {
  description = "The environment's own project (never another environment's)."
  type        = string
  validation {
    condition     = var.project == lookup({ staging = "academorix-staging", production = "academorix-prod" }, var.environment, "")
    error_message = "project must be academorix-staging for staging and academorix-prod for production."
  }
}

variable "region" {
  description = "The environment's data region: error reports and the database never leave it."
  type        = string
  validation {
    condition     = var.region == lookup({ staging = "europe-west1", production = "me-central1" }, var.environment, "")
    error_message = "region must be europe-west1 for staging and me-central1 for production."
  }
}

variable "public_url" {
  description = "The https address the SDKs and people use (GLITCHTIP_DOMAIN)."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.public_url))
    error_message = "public_url must be an https origin with no path."
  }
}

variable "glitchtip_image" {
  description = "GlitchTip, mirrored into this project's academorix-glitchtip registry and pinned by digest (the AWS stack runs glitchtip/glitchtip:6.2.6). No default: set by the piece that builds the mirror."
  type        = string
  validation {
    condition     = can(regex("^${var.region}-docker\\.pkg\\.dev/${var.project}/academorix-glitchtip/glitchtip:[^@]+@sha256:[0-9a-f]{64}$", var.glitchtip_image))
    error_message = "glitchtip_image must be <region>-docker.pkg.dev/<project>/academorix-glitchtip/glitchtip:<tag>@sha256:<digest> from this project and region."
  }
}

variable "glitchtip_service_account" {
  description = "The runtime service account, created by the owner's bootstrap (the deploy identity never creates service accounts)."
  type        = string
  validation {
    condition     = endswith(var.glitchtip_service_account, "@${var.project}.iam.gserviceaccount.com")
    error_message = "glitchtip_service_account must be a service account of this same project."
  }
}

variable "public_ingestion" {
  description = "True lets the internet reach the service (roles/run.invoker for allUsers): error SDKs cannot sign in. No default: this is a security decision for the CTO (docs/runbooks/gcp-glitchtip.md section 2). False leaves nobody able to call it."
  type        = bool
}

variable "db_tier" {
  description = "Cloud SQL machine tier."
  type        = string
}

variable "db_high_availability" {
  description = "Regional (two-zone) Cloud SQL. Production: true."
  type        = bool
}

variable "event_life_days" {
  description = "How long GlitchTip keeps events and attachments (GLITCHTIP_MAX_EVENT_LIFE_DAYS), the same 90 days as the AWS stack."
  type        = number
  default     = 90
}
