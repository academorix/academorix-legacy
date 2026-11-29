variable "project" {
  description = "Project id the worker pool lives in."
  type        = string
}

variable "region" {
  description = "Cloud Run region (the data's own region)."
  type        = string
}

variable "name" {
  description = "Cloud Run worker pool name."
  type        = string
}

variable "image" {
  description = "Container image, from Artifact Registry in the same project and region, pinned by digest."
  type        = string
  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.image))
    error_message = "image must be pinned by digest."
  }
}

variable "service_account_email" {
  description = "The worker's own runtime service account."
  type        = string
}

variable "instance_count" {
  description = "Instances kept running at all times (the minimum and the maximum: a queue worker has no requests to scale on). At least 1."
  type        = number
  default     = 1
  validation {
    condition     = var.instance_count >= 1 && floor(var.instance_count) == var.instance_count
    error_message = "instance_count must be a whole number of at least 1."
  }
}

variable "command" {
  description = "Container entrypoint override (null: the image's own)."
  type        = list(string)
  default     = null
}

variable "args" {
  description = "Container arguments override (null: the image's own)."
  type        = list(string)
  default     = null
}

variable "env" {
  description = "Plain (non-secret) environment variables."
  type        = map(string)
  default     = {}
}

variable "secret_env" {
  description = "Environment variables read from Secret Manager: { NAME = { secret = <secret id>, version = \"latest\" } }. Names only; the values are set outside Terraform."
  type = map(object({
    secret  = string
    version = optional(string, "latest")
  }))
  default = {}
}

variable "cpu" {
  type    = string
  default = "1"
}

variable "memory" {
  type    = string
  default = "512Mi"
}

variable "vpc_egress" {
  description = "Direct VPC egress (network interfaces, no connector) to reach private addresses. null: no VPC access."
  type = object({
    network    = string
    subnetwork = string
    egress     = optional(string, "PRIVATE_RANGES_ONLY")
  })
  default = null
  validation {
    condition     = var.vpc_egress == null || contains(["PRIVATE_RANGES_ONLY", "ALL_TRAFFIC"], try(var.vpc_egress.egress, ""))
    error_message = "vpc_egress.egress must be PRIVATE_RANGES_ONLY or ALL_TRAFFIC."
  }
}

variable "cloud_sql_proxy" {
  description = "A Cloud SQL Auth Proxy sidecar (private IP, automatic IAM database authentication) on 127.0.0.1:5432. The runtime account needs roles/cloudsql.client and roles/cloudsql.instanceUser. null: no sidecar."
  type = object({
    image                    = string
    instance_connection_name = string
    cpu                      = optional(string, "1")
    memory                   = optional(string, "256Mi")
  })
  default = null
  validation {
    condition     = var.cloud_sql_proxy == null || can(regex("@sha256:[0-9a-f]{64}$", try(var.cloud_sql_proxy.image, "")))
    error_message = "cloud_sql_proxy.image must be pinned by digest."
  }
}

variable "gcs_volumes" {
  description = "Private buckets mounted into the app container with Cloud Storage FUSE: { <volume name> = { bucket, mount_path, read_only, mount_options } }. Empty: no volume."
  type = map(object({
    bucket        = string
    mount_path    = string
    read_only     = optional(bool, false)
    mount_options = optional(list(string), [])
  }))
  default = {}
  validation {
    condition     = alltrue([for v in values(var.gcs_volumes) : startswith(v.mount_path, "/")])
    error_message = "gcs_volumes mount_path must be absolute."
  }
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "labels" {
  type    = map(string)
  default = {}
}
