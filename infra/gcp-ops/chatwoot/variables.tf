variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "serve" {
  description = "Create the web service, the Sidekiq worker pool and the retention job (the owner's cost yes for Chatwoot, its secret values set in Infisical, and public_access decided)."
  type        = bool
}

variable "public_url" {
  description = "The https address agents use (FRONTEND_URL), e.g. https://support.academorix.com."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.public_url))
    error_message = "public_url must be an https origin with no path."
  }
}

variable "public_access" {
  description = "True lets the internet reach the web service (roles/run.invoker for allUsers); false lets only holders of run.invoker (the project owners, through `gcloud run services proxy`) reach it. null while undecided; the root refuses to serve Chatwoot until it is set."
  type        = bool
  default     = null
}

variable "retention_days" {
  description = "Days after a conversation's last activity before it is deleted (privacy policy v1.0 section 11: up to 24 months after our last contact)."
  type        = number
  validation {
    condition     = var.retention_days >= 30 && var.retention_days <= 730 && floor(var.retention_days) == var.retention_days
    error_message = "retention_days must be a whole number from 30 to 730 (privacy policy v1.0 allows at most 24 months)."
  }
}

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
  description = "The shared Memorystore on Chatwoot's own database index: rediss:// when the instance takes TLS (production, CTO ruling 3), redis:// otherwise."
  type        = string
}

variable "redis_ca_pem" {
  description = "The Memorystore instance's server CA certificates (PEM, public) when it takes TLS; empty without TLS. Added to the system bundle through SSL_CERT_FILE at start."
  type        = string
  default     = ""
  validation {
    condition     = (var.redis_ca_pem == "") == startswith(var.redis_url, "redis://")
    error_message = "redis_ca_pem goes with a rediss:// URL and only with one."
  }
}

variable "smtp_secret_id" {
  description = "The shared Resend SMTP key's secret (name only)."
  type        = string
}
