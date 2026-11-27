variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "serve" {
  description = "Create the Cloud Run service (the owner's yes for GlitchTip, and glitchtip-secret-key has a value)."
  type        = bool
}

variable "public_url" { type = string }

variable "image" {
  description = "GlitchTip from this project's academorix-glitchtip registry, pinned by digest (../images.json)."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/academorix-glitchtip/glitchtip:[^@]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "image must be <region>-docker.pkg.dev/<project>/academorix-glitchtip/glitchtip:<tag>@sha256:<digest>."
  }
}

variable "service_account_email" { type = string }
variable "public_ingestion" { type = bool }
variable "event_life_days" { type = number }

variable "cloud_sql" {
  type = object({
    instance                 = string
    instance_connection_name = string
    proxy_image              = string
    proxy_cpu                = string
    proxy_memory             = string
  })
}

variable "vpc_egress" {
  type = object({
    network    = string
    subnetwork = string
    egress     = string
  })
}
