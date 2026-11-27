variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "app" {
  description = "The app's short name: its database name and part of its bucket name."
  type        = string
  validation {
    condition     = contains(["glitchtip", "chatwoot", "twenty"], var.app)
    error_message = "app must be glitchtip, chatwoot or twenty."
  }
}

variable "service_account_email" {
  description = "The app's runtime account (created by the bootstrap), in this same project."
  type        = string
  validation {
    condition     = endswith(var.service_account_email, "@${var.project}.iam.gserviceaccount.com")
    error_message = "service_account_email must be a service account of this same project."
  }
}

variable "sql_instance" {
  description = "The shared Cloud SQL instance."
  type        = string
}

variable "bucket_suffix" {
  description = "The bucket is <project>-<app>-<suffix>."
  type        = string
}

variable "object_life_days" {
  description = "Objects are deleted this many days after upload (null: kept until the app deletes them)."
  type        = number
  default     = null
}

variable "noncurrent_days" {
  description = "A replaced or deleted object version is kept this many days (a recovery window), then deleted."
  type        = number
  default     = 7
}

variable "secret_ids" {
  description = "The app's own Secret Manager secret ids (names only)."
  type        = list(string)
  validation {
    condition     = alltrue([for s in var.secret_ids : startswith(s, "${var.app}-")])
    error_message = "an app's secret ids start with its name."
  }
}

variable "shared_secret_ids" {
  description = "Secrets created by the root that this app may also read: { key = secret id }."
  type        = map(string)
  default     = {}
}
