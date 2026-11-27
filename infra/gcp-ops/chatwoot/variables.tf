variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "image" {
  description = "Chatwoot from this project's academorix-chatwoot registry, pinned by digest (../images.json)."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/academorix-chatwoot/chatwoot:[^@]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "image must be <region>-docker.pkg.dev/<project>/academorix-chatwoot/chatwoot:<tag>@sha256:<digest>."
  }
}

variable "service_account_email" { type = string }

variable "cloud_sql" {
  type = object({
    instance                 = string
    instance_connection_name = string
    proxy_image              = string
  })
}

variable "vpc_egress" {
  type = object({
    network    = string
    subnetwork = string
    egress     = string
  })
}

variable "redis_url" {
  description = "The shared Memorystore on Chatwoot's own database index."
  type        = string
}

variable "smtp_secret_id" {
  description = "The shared Resend SMTP key's secret (name only)."
  type        = string
}
