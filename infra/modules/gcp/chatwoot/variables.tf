variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "serve" {
  description = "Create the web service, the Sidekiq worker pool and the retention job (the owner's cost yes for Chatwoot, its secret values set in Infisical, and public_access decided)."
  type        = bool
}

variable "public_url" {
  description = "The https address agents use (FRONTEND_URL), e.g. https://desk.figentra.com."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.public_url))
    error_message = "public_url must be an https origin with no path."
  }
}

variable "public_access" {
  description = "True lets the internet reach the web service (roles/run.invoker for allUsers); false lets nobody reach it (LB-only ingress closes the *.run.app address; there is no proxy path). null while undecided; the root refuses to serve Chatwoot until it is set."
  type        = bool
  default     = null
}

variable "retention_days" {
  description = "Days after a conversation's last activity before it is deleted: the root's chatwoot_retention_days setting, whose validation holds the policy ceiling (docs/runbooks/gcp-chatwoot.md section 5)."
  type        = number
  validation {
    condition     = var.retention_days >= 30 && floor(var.retention_days) == var.retention_days
    error_message = "retention_days must be a whole number of at least 30."
  }
}

variable "image" {
  description = "Chatwoot from this project's figentra-chatwoot registry, pinned by digest (../../../stacks/figentra/ops/images.json)."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/figentra-chatwoot/chatwoot:[^@]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "image must be <region>-docker.pkg.dev/<project>/figentra-chatwoot/chatwoot:<tag>@sha256:<digest>."
  }
}

variable "service_account_email" { type = string }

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

variable "redis_url" {
  description = "The shared Memorystore on Chatwoot's own database index: rediss:// when the instance takes TLS (production, CTO ruling 3), redis:// otherwise. null while the root has no Redis (cost lever 2: it exists only while Chatwoot or Twenty serves)."
  type        = string
  validation {
    condition     = !var.serve || var.redis_url != null
    error_message = "serve needs the shared Redis: the root creates it whenever serve names chatwoot or twenty (cost lever 2)."
  }
}

variable "redis_ca_pem" {
  description = "The Memorystore instance's server CA certificates (PEM, public) when it takes TLS; empty without TLS. Added to the system bundle through SSL_CERT_FILE at start."
  type        = string
  default     = ""
  validation {
    condition     = var.redis_url == null ? var.redis_ca_pem == "" : (var.redis_ca_pem == "") == startswith(var.redis_url, "redis://")
    error_message = "redis_ca_pem goes with a rediss:// URL and only with one."
  }
}

variable "smtp_secret_id" {
  description = "The shared Resend SMTP key's secret (name only)."
  type        = string
}

variable "ingress" {
  description = "Cloud Run ingress of the public service, from the root's run_ingress. CTO (27 Nov): INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER, so the *.run.app address is closed and the only way in is the external HTTPS load balancer behind Cloudflare (../../../stacks/figentra/ops/lb.tf); the root refuses any other value while an app serves or is public."
  type        = string
  validation {
    condition     = contains(["INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER", "INGRESS_TRAFFIC_INTERNAL_ONLY", "INGRESS_TRAFFIC_ALL"], var.ingress)
    error_message = "ingress must be a Cloud Run v2 ingress value."
  }
}
