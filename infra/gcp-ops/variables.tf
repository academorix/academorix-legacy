variable "environment" {
  description = "staging or production."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "project" {
  description = "The ops tools' OWN project per environment (CTO rulings 1 and 27 Nov): staging academorix-ops-staging (fake data only), production academorix-ops. Never an app project (academorix-prod, academorix-staging): the project is the IAM boundary."
  type        = string
  validation {
    condition     = var.project == lookup({ staging = "academorix-ops-staging", production = "academorix-ops" }, var.environment, "")
    error_message = "project must be academorix-ops-staging for staging and academorix-ops for production (never academorix-prod or academorix-staging)."
  }
}

variable "region" {
  description = "The data region, Doha (me-central1) in both environments: the databases, buckets, secrets and backups never leave it."
  type        = string
  validation {
    condition     = var.region == "me-central1"
    error_message = "region must be me-central1 for staging and for production."
  }
}

variable "serve" {
  description = "The apps that run a Cloud Run service, e.g. { glitchtip = true }. An app's service is created only after the owner's yes for that app (its cost line in docs/runbooks/gcp-ops-cost.md) and once its secret values are set in Infisical. Absent means false: the database, bucket and secret names still exist."
  type        = map(bool)
  default     = {}
  validation {
    condition     = alltrue([for k in keys(var.serve) : contains(["glitchtip", "chatwoot", "twenty"], k)])
    error_message = "serve may name glitchtip, chatwoot and twenty only."
  }
}

variable "glitchtip_public_url" {
  description = "The https address the SDKs and people use (GLITCHTIP_DOMAIN)."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.glitchtip_public_url))
    error_message = "glitchtip_public_url must be an https origin with no path."
  }
}

variable "public_ingestion" {
  description = "True lets the internet reach GlitchTip (roles/run.invoker for allUsers): error SDKs cannot sign in. No default: this is a security decision for the CTO (docs/runbooks/gcp-glitchtip.md section 2). False leaves nobody able to call it."
  type        = bool
}

variable "chatwoot_public_url" {
  description = "The https address Chatwoot's agents use (FRONTEND_URL): support.academorix.com in production."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.chatwoot_public_url))
    error_message = "chatwoot_public_url must be an https origin with no path."
  }
}

variable "chatwoot_public_access" {
  description = "True lets the internet reach Chatwoot's web service (roles/run.invoker for allUsers; agents' browsers have no Google identity). False: only the project's owners, through `gcloud run services proxy`. A CTO decision (docs/runbooks/gcp-chatwoot.md section 2): null until decided, and Chatwoot cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.chatwoot_public_access != null || !lookup(var.serve, "chatwoot", false)
    error_message = "serve.chatwoot needs chatwoot_public_access set to true or false (a CTO decision: docs/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_retention_days" {
  description = "Chatwoot keeps a conversation this many days after its last activity (privacy policy v1.0 section 11: up to 24 months after our last contact). Shorter only with the owner's and legal's yes."
  type        = number
  default     = 730
}

variable "twenty_public_url" {
  description = "The https address Twenty's staff use (SERVER_URL): crm.academorix.com in production."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.twenty_public_url))
    error_message = "twenty_public_url must be an https origin with no path."
  }
}

variable "twenty_public_access" {
  description = "True lets the internet reach Twenty's server (roles/run.invoker for allUsers; staff browsers have no Google identity). False: only the project's owners, through `gcloud run services proxy`. A CTO decision (docs/runbooks/gcp-twenty.md section 2): null until decided, and Twenty cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.twenty_public_access != null || !lookup(var.serve, "twenty", false)
    error_message = "serve.twenty needs twenty_public_access set to true or false (a CTO decision: docs/runbooks/gcp-twenty.md section 2)."
  }
}

variable "twenty_setup_window" {
  description = "True only while the owner makes Twenty's first account (docs/runbooks/gcp-twenty.md section 2): sign-up open and SERVER_URL on the owner's local proxy. Allowed only with twenty_public_access = false, so nobody else can reach the open sign-up."
  type        = bool
  default     = false
  validation {
    condition     = !var.twenty_setup_window || var.twenty_public_access == false
    error_message = "twenty_setup_window needs twenty_public_access = false: sign-up is never open on a public Twenty."
  }
}

variable "twenty_logic_function_type" {
  description = "Twenty's LOGIC_FUNCTION_TYPE. LOCAL (CTO ruling 4, ACA-2122 17 Nov demo findings): workflow code steps on, as the tax pack needs. DISABLED turns them off. Never LAMBDA (an outside processor)."
  type        = string
  default     = "LOCAL"
}

variable "db_tier" {
  description = "Cloud SQL machine tier of the shared instance (production larger, staging smaller)."
  type        = string
}

variable "db_high_availability" {
  description = "Regional (two-zone) Cloud SQL. Production: true."
  type        = bool
}

variable "redis_tier" {
  description = "Memorystore tier: STANDARD_HA (a replica in a second zone) for production, BASIC for staging."
  type        = string
  validation {
    condition     = contains(["BASIC", "STANDARD_HA"], var.redis_tier)
    error_message = "redis_tier must be BASIC or STANDARD_HA."
  }
}

variable "redis_memory_gb" {
  description = "Memorystore capacity in GB."
  type        = number
  default     = 1
}

variable "event_life_days" {
  description = "How long GlitchTip keeps events and attachments (GLITCHTIP_MAX_EVENT_LIFE_DAYS), the same 90 days as the AWS stack."
  type        = number
  default     = 90
}
