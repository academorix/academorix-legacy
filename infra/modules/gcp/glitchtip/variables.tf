variable "project" { type = string }
variable "region" { type = string }
variable "environment" { type = string }

variable "serve" {
  description = "Create the Cloud Run service (the owner's yes for GlitchTip, and glitchtip-secret-key has a value)."
  type        = bool
}

variable "public_url" { type = string }

variable "image" {
  description = "GlitchTip from this project's figentra-glitchtip registry, pinned by digest (../../../stacks/figentra/ops/images.json)."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/figentra-glitchtip/glitchtip:[^@]+@sha256:[0-9a-f]{64}$", var.image))
    error_message = "image must be <region>-docker.pkg.dev/<project>/figentra-glitchtip/glitchtip:<tag>@sha256:<digest>."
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

variable "ingress" {
  description = "Cloud Run ingress of the public service, from the root's run_ingress. CTO (27 Nov): INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER, so the *.run.app address is closed and the only way in is the external HTTPS load balancer behind Cloudflare (../../../stacks/figentra/ops/lb.tf); the root refuses any other value while an app serves or is public."
  type        = string
  validation {
    condition     = contains(["INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER", "INGRESS_TRAFFIC_INTERNAL_ONLY", "INGRESS_TRAFFIC_ALL"], var.ingress)
    error_message = "ingress must be a Cloud Run v2 ingress value."
  }
}
