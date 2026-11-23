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
  description = "The ONLY principals with roles/run.invoker (authoritative binding). Never allUsers / allAuthenticatedUsers."
  type        = list(string)
  validation {
    condition     = length(var.invoker_members) > 0 && alltrue([for m in var.invoker_members : !contains(["allUsers", "allAuthenticatedUsers"], m)])
    error_message = "invoker_members must name principals; public access is never allowed."
  }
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
