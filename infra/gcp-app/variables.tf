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
  description = "The environment's data region: files never leave it."
  type        = string
  validation {
    condition     = var.region == lookup({ staging = "europe-west1", production = "me-central1" }, var.environment, "")
    error_message = "region must be europe-west1 for staging and me-central1 for production."
  }
}

variable "care_files_bucket" {
  description = "The environment's Encore-managed care-files bucket name (no default: read from the project by the owner and set in envs/<env>.tfvars)."
  type        = string
}

variable "encore_service_account" {
  description = "Encore's Cloud Run service account in this project (no default; production: encore-47f7290a@academorix-prod.iam.gserviceaccount.com)."
  type        = string
  validation {
    condition     = endswith(var.encore_service_account, "@${var.project}.iam.gserviceaccount.com")
    error_message = "encore_service_account must be a service account of this same project."
  }
}

variable "scan_image" {
  description = "The scanner image, passed by CI: <region>-docker.pkg.dev/<project>/academorix-scan/scanner:src-<hash>."
  type        = string
  validation {
    condition     = can(regex("^${var.region}-docker\\.pkg\\.dev/${var.project}/academorix-scan/scanner[:@]", var.scan_image))
    error_message = "scan_image must come from this project's academorix-scan repository in this region."
  }
}

variable "scan_min_instances" {
  description = "production 1 (no cold start), staging 0."
  type        = number
}

variable "scan_max_instances" {
  type = number
}

variable "betterstack_alert_channel" {
  description = "Display name of the Cloud Monitoring notification channel that sends to Better Stack's Google Monitoring integration (a webhook channel a person creates once per project; its URL carries a token, so it is never in this repo). Empty = the safeguarding backlog alert is not created (monitoring.tf)."
  type        = string
  default     = ""
}

variable "dsl_rota_backlog_threshold_seconds" {
  description = "Alert when the oldest unacknowledged grant change on the safety-dsl-rota subscription is older than this (the app's own limit: 10 minutes)."
  type        = number
  default     = 600
  validation {
    condition     = var.dsl_rota_backlog_threshold_seconds >= 60 && var.dsl_rota_backlog_threshold_seconds <= 3600
    error_message = "dsl_rota_backlog_threshold_seconds must be between 60 and 3600."
  }
}
