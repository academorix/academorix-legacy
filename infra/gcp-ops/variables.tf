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
  description = "The apps that run a Cloud Run service, e.g. { glitchtip = true }. An app's service is created only after the owner's yes for that app (its cost line in docs/runbooks/gcp-ops-cost.md) and once its secret values are set in Infisical. Absent means false: the database, bucket and secret names still exist, and turning an app off deletes only its running services (Cloud Run service, worker pool, job, scheduler), never its data. Staging (cost lever 3, DECIDED, CTO 27 Nov): every app off by default; an app is turned on to be checked and off again after (docs/runbooks/gcp-infra.md section 13.7). Memorystore exists only while chatwoot or twenty is true (cost lever 2)."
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
  description = "True lets the internet reach GlitchTip (roles/run.invoker for allUsers): error SDKs cannot sign in. No default: a security decision, made by the CTO on 27 Nov (true in both tfvars; the web UI goes behind Cloudflare Access with the ingest paths left out, docs/runbooks/gcp-glitchtip.md section 2). False leaves nobody able to call it."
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
  description = "True lets the internet reach Chatwoot's web service (roles/run.invoker for allUsers; agents' and customers' browsers have no Google identity). False: only the project's owners, through `gcloud run services proxy`. CTO (27 Nov, replacing ruling 1's \"public for the widget and the API\"): false in both tfvars, and true only once support.<domain> is behind Cloudflare Access (chatwoot_behind_cloudflare_access). Chatwoot cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.chatwoot_public_access != null || !lookup(var.serve, "chatwoot", false)
    error_message = "serve.chatwoot needs chatwoot_public_access set to true or false (a CTO decision: docs/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_behind_cloudflare_access" {
  description = "True once the owner has put Chatwoot's whole host behind the Cloudflare Access Allow application (@figentra.com and @academorix.com only; docs/runbooks/gcp-ops-cloudflare-access.md). CTO (27 Nov): Chatwoot is public ONLY behind Access, so chatwoot_public_access = true needs it; the widget paths get a Bypass application only when the widget is switched on. No default: written in each tfvars."
  type        = bool
  validation {
    condition     = var.chatwoot_behind_cloudflare_access || var.chatwoot_public_access != true
    error_message = "chatwoot_public_access = true needs chatwoot_behind_cloudflare_access = true: Chatwoot is public only behind Cloudflare Access (docs/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_super_admin_made" {
  description = "True once the owner has made Chatwoot's super admin through the private proxy (docs/runbooks/gcp-chatwoot.md section 2). Chatwoot gives the first super admin to whoever opens the installation screen first, so a public Chatwoot never serves before it: the first serve runs with chatwoot_public_access = false."
  type        = bool
  default     = false
  validation {
    condition     = var.chatwoot_super_admin_made || var.chatwoot_public_access != true || !lookup(var.serve, "chatwoot", false)
    error_message = "a public Chatwoot serves only after the owner has made the super admin privately: serve it first with chatwoot_public_access = false, then set chatwoot_super_admin_made = true (docs/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_retention_days" {
  description = "Chatwoot keeps a support conversation this many days after its last activity, then the daily job deletes it. A setting, no default: written in each tfvars. 730 today, from privacy policy v1.0 section 11 \"demo and contact requests: up to 24 months after our last contact\"; no clause names support conversations, so the owner and counsel confirm the period (CTO ruling 6, docs/runbooks/gcp-chatwoot.md section 5). The ceiling is that clause: a longer period needs the policy changed first."
  type        = number
  validation {
    condition     = var.chatwoot_retention_days >= 30 && var.chatwoot_retention_days <= 730 && floor(var.chatwoot_retention_days) == var.chatwoot_retention_days
    error_message = "chatwoot_retention_days must be a whole number from 30 to 730: privacy policy v1.0 section 11 allows at most 24 months, and less than 30 days would delete live conversations."
  }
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
  description = "True lets the internet reach Twenty's server (roles/run.invoker for allUsers; staff browsers have no Google identity). False: only the project's owners, through `gcloud run services proxy`. CTO ruling 1 (27 Nov): false at first (both tfvars), and true only once crm.<domain> is behind Cloudflare Access (twenty_behind_cloudflare_access). Twenty cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.twenty_public_access != null || !lookup(var.serve, "twenty", false)
    error_message = "serve.twenty needs twenty_public_access set to true or false (a CTO decision: docs/runbooks/gcp-twenty.md section 2)."
  }
}

variable "twenty_behind_cloudflare_access" {
  description = "True once the owner has put Twenty's host behind Cloudflare Access (@figentra.com and @academorix.com only; docs/runbooks/gcp-twenty.md section 2). CTO ruling 1: Twenty is public ONLY behind Access, so twenty_public_access = true needs it."
  type        = bool
  default     = false
  validation {
    condition     = var.twenty_behind_cloudflare_access || var.twenty_public_access != true
    error_message = "twenty_public_access = true needs twenty_behind_cloudflare_access = true: Twenty is public only behind Cloudflare Access (docs/runbooks/gcp-twenty.md section 2)."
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
  description = "Twenty's LOGIC_FUNCTION_TYPE. LOCAL (CTO ruling 4, ACA-2122 17 Nov demo findings): workflow code steps on, as the tax pack needs; accepted by CTO ruling 2 (27 Nov) while only staff write functions, a risk to revisit before any customer-written function (docs/runbooks/gcp-twenty.md section 3). DISABLED turns them off. Never LAMBDA (an outside processor)."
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

variable "db_ownership_done" {
  description = "Production only (CTO ruling 4, 27 Nov): true once the owner has run the SQL step in docs/runbooks/gcp-infra.md section 13.6 on the shared instance (each app's IAM user owns its own database only, the extensions made by postgres, no app user in cloudsqlsuperuser). Production serves no app before it. Staging keeps cloudsqlsuperuser and ignores this."
  type        = bool
  default     = false
  validation {
    condition     = var.db_ownership_done || var.environment != "production" || length([for app, on in var.serve : app if on]) == 0
    error_message = "production serves no app before the database ownership step (CTO ruling 4): run the SQL in docs/runbooks/gcp-infra.md section 13.6, check it, then set db_ownership_done = true in envs/production.tfvars."
  }
}

variable "redis_transit_encryption_mode" {
  description = "Memorystore in-transit encryption (CTO ruling 3, 27 Nov): SERVER_AUTHENTICATION (TLS on port 6378; Chatwoot and Twenty connect with rediss:// and the instance's own CA) in production; staging may stay DISABLED. Fixed when the instance is created: a change replaces it. No default: written in each tfvars."
  type        = string
  validation {
    condition     = contains(["DISABLED", "SERVER_AUTHENTICATION"], var.redis_transit_encryption_mode)
    error_message = "redis_transit_encryption_mode must be DISABLED or SERVER_AUTHENTICATION."
  }
  validation {
    condition     = var.environment != "production" || var.redis_transit_encryption_mode == "SERVER_AUTHENTICATION"
    error_message = "production's Redis takes TLS (CTO ruling 3): redis_transit_encryption_mode = \"SERVER_AUTHENTICATION\"."
  }
}

variable "cloud_sql_proxy_cpu" {
  description = "CPU limit of the Cloud SQL Auth Proxy sidecar on every ops service, worker pool and job (cost lever 1, DECIDED, CTO 27 Nov). No default: written in each tfvars. Staging \"0.25\" first; production stays \"1\" until staging has proved a quarter vCPU holds the connections (a later, separate change). Cloud Run takes 1, 2, 4, 6 or 8, or 0.08 to under 1 in steps of 0.01 (https://cloud.google.com/run/docs/configuring/services/cpu); the app container stays at 1 vCPU, so the instance keeps at least 1 vCPU in all."
  type        = string
  validation {
    condition     = contains(["1", "2", "4", "6", "8"], var.cloud_sql_proxy_cpu) || (can(tonumber(var.cloud_sql_proxy_cpu)) && try(tonumber(var.cloud_sql_proxy_cpu) >= 0.08 && tonumber(var.cloud_sql_proxy_cpu) < 1, false))
    error_message = "cloud_sql_proxy_cpu must be \"1\", \"2\", \"4\", \"6\" or \"8\", or a fraction from \"0.08\" to under \"1\" (Cloud Run's CPU limits)."
  }
}

variable "cloud_sql_proxy_memory" {
  description = "Memory limit of the Cloud SQL Auth Proxy sidecar, in Mi. No default: written in each tfvars (256Mi in both). Cloud Run allows at most 512 MiB below 0.5 vCPU and at most 1 GiB below 1 vCPU (https://cloud.google.com/run/docs/configuring/services/cpu)."
  type        = string
  validation {
    condition     = can(regex("^[1-9][0-9]*Mi$", var.cloud_sql_proxy_memory))
    error_message = "cloud_sql_proxy_memory must be a whole number of Mi, e.g. \"256Mi\"."
  }
  validation {
    condition = !can(regex("^[1-9][0-9]*Mi$", var.cloud_sql_proxy_memory)) || !can(tonumber(var.cloud_sql_proxy_cpu)) || (
      tonumber(trimsuffix(var.cloud_sql_proxy_memory, "Mi")) <= (
        tonumber(var.cloud_sql_proxy_cpu) < 0.5 ? 512 : (tonumber(var.cloud_sql_proxy_cpu) < 1 ? 1024 : 4096 * tonumber(var.cloud_sql_proxy_cpu))
      )
    )
    error_message = "cloud_sql_proxy_memory is above Cloud Run's limit for cloud_sql_proxy_cpu: at most 512Mi below 0.5 vCPU, 1024Mi below 1 vCPU, 4096Mi per vCPU above."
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
