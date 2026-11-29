variable "project" {
  description = "Project id the service lives in."
  type        = string
}

variable "region" {
  description = "Cloud Run region (the data's own region)."
  type        = string
}

variable "name" {
  description = "Cloud Run service name."
  type        = string
}

variable "image" {
  description = "Container image, from Artifact Registry in the same project and region (immutable tag or digest)."
  type        = string
}

variable "service_account_email" {
  description = "The service's own runtime service account."
  type        = string
}

variable "invoker_members" {
  description = "The ONLY principals with roles/run.invoker (authoritative binding). Never allUsers / allAuthenticatedUsers: public access is public_invoker, a separate and visible decision. An empty list (and public_invoker = false) means nobody may call the service."
  type        = list(string)
  validation {
    condition     = alltrue([for m in var.invoker_members : !contains(["allUsers", "allAuthenticatedUsers"], m)])
    error_message = "invoker_members must name principals; public access goes through public_invoker only."
  }
}

variable "public_invoker" {
  description = "True adds allUsers to roles/run.invoker: for an app that browsers or phones call with no Google identity (the app's own sign-in is then the gate). The scanner never sets it."
  type        = bool
  default     = false
}

variable "secret_env" {
  description = "Environment variables read from Secret Manager: { NAME = { secret = <secret id>, version = \"latest\" } }. Names only; the values are set outside Terraform."
  type = map(object({
    secret  = string
    version = optional(string, "latest")
  }))
  default = {}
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
  description = "A Cloud SQL Auth Proxy sidecar (private IP, automatic IAM database authentication) listening on 127.0.0.1:5432. The runtime account needs roles/cloudsql.client and roles/cloudsql.instanceUser. null: no sidecar."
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
  description = "Private buckets mounted into the app container with Cloud Storage FUSE: { <volume name> = { bucket, mount_path, read_only, mount_options } }. The service account's own identity reads and writes them (no storage key). Empty: no volume."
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

variable "ingress" {
  description = "INGRESS_TRAFFIC_ALL (IAM still required) or INGRESS_TRAFFIC_INTERNAL_ONLY."
  type        = string
  default     = "INGRESS_TRAFFIC_ALL"
}

variable "env" {
  description = "Plain (non-secret) environment variables."
  type        = map(string)
  default     = {}
}

variable "cpu" {
  type    = string
  default = "1"
}

variable "memory" {
  type    = string
  default = "512Mi"
}

variable "cpu_idle" {
  description = "false keeps the CPU allocated between requests (background work such as signature updates)."
  type        = bool
  default     = true
}

variable "min_instances" {
  type    = number
  default = 0
}

variable "max_instances" {
  type    = number
  default = 1
}

variable "concurrency" {
  description = "Requests per instance."
  type        = number
  default     = 80
}

variable "timeout_seconds" {
  type    = number
  default = 60
}

variable "port" {
  type    = number
  default = 8080
}

variable "health_path" {
  description = "HTTP path for the startup and liveness probes."
  type        = string
  default     = "/healthz"
}

variable "startup_failure_threshold" {
  description = "Startup probe attempts, 10 s apart."
  type        = number
  default     = 24
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "labels" {
  type    = map(string)
  default = {}
}
