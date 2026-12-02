variable "environment" {
  description = "production. There is no staging ops infra (owner decision 27 Nov): staging apps use the production instances (a GlitchTip project per environment, a separate Chatwoot test inbox)."
  type        = string
  validation {
    condition     = var.environment == "production"
    error_message = "environment must be production: the ops root has no staging (owner decision 27 Nov)."
  }
}

variable "project" {
  description = "Figentra's company-wide ops project (owner decision 27 Nov; CTO rulings 1 and 27 Nov): exactly figentra-ops. Never an app project (academorix-prod, academorix-staging): the project is the IAM boundary."
  type        = string
  validation {
    condition     = var.project == "figentra-ops"
    error_message = "project must be figentra-ops (never academorix-prod or academorix-staging)."
  }
}

variable "region" {
  description = "The data region, Doha (me-central1): the databases, buckets, secrets and backups never leave it."
  type        = string
  validation {
    condition     = var.region == "me-central1"
    error_message = "region must be me-central1."
  }
}

variable "serve" {
  description = "The apps that run a Cloud Run service, e.g. { glitchtip = true }. An app's service is created only after the owner's yes for that app (its cost line in apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md) and once its secret values are set in Infisical. Absent means false: the database, bucket and secret names still exist, and turning an app off deletes only its running services (Cloud Run service, worker pool, job, scheduler), never its data (and the running services keep deletion protection, so turning an app off first needs a reviewed change). Memorystore exists only while chatwoot or twenty is true (cost lever 2)."
  type        = map(bool)
  default     = {}
  validation {
    condition     = alltrue([for k in keys(var.serve) : contains(["glitchtip", "chatwoot", "twenty"], k)])
    error_message = "serve may name glitchtip, chatwoot and twenty only."
  }
}

variable "glitchtip_public_url" {
  description = "The https address the SDKs and people use (GLITCHTIP_DOMAIN): https://errors.figentra.com (Figentra Errors)."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.glitchtip_public_url))
    error_message = "glitchtip_public_url must be an https origin with no path."
  }
}

variable "public_ingestion" {
  description = "True lets the internet reach GlitchTip (roles/run.invoker for allUsers): error SDKs cannot sign in. No default: a security decision, made by the CTO on 27 Nov (true in the tfvars; the web UI goes behind Cloudflare Access with the ingest paths left out, apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md section 2). False leaves nobody able to call it."
  type        = bool
}

variable "chatwoot_public_url" {
  description = "The https address Chatwoot's agents use (FRONTEND_URL): https://desk.figentra.com (Figentra Desk)."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.chatwoot_public_url))
    error_message = "chatwoot_public_url must be an https origin with no path."
  }
}

variable "chatwoot_public_access" {
  description = "True lets the internet reach Chatwoot's web service (roles/run.invoker for allUsers; agents' and customers' browsers have no Google identity). False: nobody can reach it (no allUsers invoker, and LB-only ingress closes the *.run.app address; there is no proxy path, CTO 27 Nov). CTO (27 Nov, replacing ruling 1's \"public for the widget and the API\"): false in the tfvars, and true only once desk.figentra.com is behind Cloudflare Access (chatwoot_behind_cloudflare_access), whose super-admin application (named admins, MFA, 1h) guards the first-run super-admin step. Chatwoot cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.chatwoot_public_access != null || !lookup(var.serve, "chatwoot", false)
    error_message = "serve.chatwoot needs chatwoot_public_access set to true or false (a CTO decision: apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_behind_cloudflare_access" {
  description = "True once the owner has put Chatwoot's whole host behind the Cloudflare Access Allow application (@figentra.com and @academorix.com only; apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md). CTO (27 Nov): Chatwoot is public ONLY behind Access, so chatwoot_public_access = true needs it; the widget paths get a Bypass application only when the widget is switched on. No default: written in the tfvars."
  type        = bool
  validation {
    condition     = var.chatwoot_behind_cloudflare_access || var.chatwoot_public_access != true
    error_message = "chatwoot_public_access = true needs chatwoot_behind_cloudflare_access = true: Chatwoot is public only behind Cloudflare Access (apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 2)."
  }
}

variable "chatwoot_retention_days" {
  description = "Chatwoot keeps a support conversation this many days after its last activity, then the daily job deletes it. A setting, no default: written in the tfvars. 730 today, from privacy policy v1.0 section 11 \"demo and contact requests: up to 24 months after our last contact\"; no clause names support conversations, so the owner and counsel confirm the period (CTO ruling 6, apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 5). The ceiling is that clause: a longer period needs the policy changed first."
  type        = number
  validation {
    condition     = var.chatwoot_retention_days >= 30 && var.chatwoot_retention_days <= 730 && floor(var.chatwoot_retention_days) == var.chatwoot_retention_days
    error_message = "chatwoot_retention_days must be a whole number from 30 to 730: privacy policy v1.0 section 11 allows at most 24 months, and less than 30 days would delete live conversations."
  }
}

variable "twenty_public_url" {
  description = "The https address Twenty's staff use (SERVER_URL): https://crm.figentra.com (Figentra CRM)."
  type        = string
  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.twenty_public_url))
    error_message = "twenty_public_url must be an https origin with no path."
  }
}

variable "twenty_public_access" {
  description = "True lets the internet reach Twenty's server (roles/run.invoker for allUsers; staff browsers have no Google identity). False: nobody can reach it (no allUsers invoker, and LB-only ingress closes the *.run.app address; there is no proxy path, CTO 27 Nov). CTO ruling 1 (27 Nov): false at first (the tfvars), and true only once crm.figentra.com is behind Cloudflare Access (twenty_behind_cloudflare_access). Twenty cannot serve while it is null."
  type        = bool
  default     = null
  validation {
    condition     = var.twenty_public_access != null || !lookup(var.serve, "twenty", false)
    error_message = "serve.twenty needs twenty_public_access set to true or false (a CTO decision: apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2)."
  }
}

variable "twenty_behind_cloudflare_access" {
  description = "True once the owner has put Twenty's host behind Cloudflare Access (@figentra.com and @academorix.com only; apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2). CTO ruling 1: Twenty is public ONLY behind Access, so twenty_public_access = true needs it."
  type        = bool
  default     = false
  validation {
    condition     = var.twenty_behind_cloudflare_access || var.twenty_public_access != true
    error_message = "twenty_public_access = true needs twenty_behind_cloudflare_access = true: Twenty is public only behind Cloudflare Access (apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2)."
  }
}

variable "twenty_setup_window" {
  description = "True only while a named admin makes Twenty's first account (apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2): sign-up open (IS_SIGN_UP_DISABLED=false), reached through the load balancer behind the admin-only Access application (named admins, MFA, 1h; CTO 27 Nov). Allowed only with twenty_public_access and twenty_behind_cloudflare_access both true; set back to false once the first workspace exists, which closes sign-up."
  type        = bool
  default     = false
  validation {
    condition     = !var.twenty_setup_window || (var.twenty_public_access == true && var.twenty_behind_cloudflare_access)
    error_message = "twenty_setup_window needs twenty_public_access = true and twenty_behind_cloudflare_access = true: sign-up is open only behind the admin-only Access application (apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2)."
  }
}

variable "twenty_logic_function_type" {
  description = "Twenty's LOGIC_FUNCTION_TYPE. LOCAL (CTO ruling 4, ACA-2122 17 Nov demo findings): workflow code steps on, as the tax pack needs; accepted by CTO ruling 2 (27 Nov) while only staff write functions, a risk to revisit before any customer-written function (apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 3). DISABLED turns them off. Never LAMBDA (an outside processor)."
  type        = string
  default     = "LOCAL"
}

variable "db_tier" {
  description = "Cloud SQL machine tier of the shared instance."
  type        = string
}

variable "db_high_availability" {
  description = "Regional (two-zone) Cloud SQL. Production: true."
  type        = bool
}

variable "redis_tier" {
  description = "Memorystore tier: STANDARD_HA (a replica in a second zone)."
  type        = string
  validation {
    condition     = var.redis_tier == "STANDARD_HA"
    error_message = "redis_tier must be STANDARD_HA (production only)."
  }
}

variable "db_ownership_done" {
  description = "Production only (CTO ruling 4, 27 Nov): true once the owner has run the SQL step in apps/academorix/docs/src/internal/runbooks/gcp-infra.md section 13.6 on the shared instance (each app's IAM user owns its own database only, the extensions made by postgres, no app user in cloudsqlsuperuser). Production serves no app before it."
  type        = bool
  default     = false
  validation {
    condition     = var.db_ownership_done || length([for app, on in var.serve : app if on]) == 0
    error_message = "production serves no app before the database ownership step (CTO ruling 4): run the SQL in apps/academorix/docs/src/internal/runbooks/gcp-infra.md section 13.6, check it, then set db_ownership_done = true in envs/production.tfvars."
  }
}

variable "redis_transit_encryption_mode" {
  description = "Memorystore in-transit encryption (CTO ruling 3, 27 Nov): SERVER_AUTHENTICATION (TLS on port 6378; Chatwoot and Twenty connect with rediss:// and the instance's own CA). Fixed when the instance is created: a change replaces it. No default: written in the tfvars."
  type        = string
  validation {
    condition     = var.redis_transit_encryption_mode == "SERVER_AUTHENTICATION"
    error_message = "the ops Redis takes TLS (CTO ruling 3): redis_transit_encryption_mode = \"SERVER_AUTHENTICATION\"."
  }
}

variable "cloud_sql_proxy_cpu" {
  description = "CPU limit of the Cloud SQL Auth Proxy sidecar on every ops service, worker pool and job (cost lever 1, DECIDED, CTO 27 Nov). No default: written in the tfvars. Production stays \"1\"; a quarter vCPU would be a later, separate change (there is no staging ops infra to prove it first). Cloud Run takes 1, 2, 4, 6 or 8, or 0.08 to under 1 in steps of 0.01 (https://cloud.google.com/run/docs/configuring/services/cpu); the app container stays at 1 vCPU, so the instance keeps at least 1 vCPU in all."
  type        = string
  validation {
    condition     = contains(["1", "2", "4", "6", "8"], var.cloud_sql_proxy_cpu) || (can(tonumber(var.cloud_sql_proxy_cpu)) && try(tonumber(var.cloud_sql_proxy_cpu) >= 0.08 && tonumber(var.cloud_sql_proxy_cpu) < 1, false))
    error_message = "cloud_sql_proxy_cpu must be \"1\", \"2\", \"4\", \"6\" or \"8\", or a fraction from \"0.08\" to under \"1\" (Cloud Run's CPU limits)."
  }
}

variable "cloud_sql_proxy_memory" {
  description = "Memory limit of the Cloud SQL Auth Proxy sidecar, in Mi. No default: written in the tfvars (256Mi). Cloud Run allows at most 512 MiB below 0.5 vCPU and at most 1 GiB below 1 vCPU (https://cloud.google.com/run/docs/configuring/services/cpu)."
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

# --- the load-balancer path (CTO, 27 Nov): lb.tf ---------------------------------------------------------
# Every way in is Cloudflare (proxied DNS, Access) → the external HTTPS load balancer (Cloud Armor allows
# Cloudflare's published ranges only) → a serverless NEG → the Cloud Run service, whose ingress admits
# internal and Cloud Load Balancing traffic only, so the *.run.app address is closed. The three validations
# below refuse any app that serves, and any public switch, without that whole path.

variable "run_ingress" {
  description = "Cloud Run ingress of every ops service (GlitchTip, Chatwoot web, Twenty server). INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER (the default and the CTO's ruling, 27 Nov): the *.run.app address is closed and the load balancer is the only way in. Any other value is refused while an app serves or a public switch is on."
  type        = string
  default     = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  validation {
    condition     = contains(["INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER", "INGRESS_TRAFFIC_INTERNAL_ONLY", "INGRESS_TRAFFIC_ALL"], var.run_ingress)
    error_message = "run_ingress must be a Cloud Run v2 ingress value."
  }
  validation {
    condition     = var.run_ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" || (length([for app, on in var.serve : app if on]) == 0 && !var.public_ingestion && var.chatwoot_public_access != true && var.twenty_public_access != true)
    error_message = "an app serves or is public only with run_ingress = \"INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER\" (CTO 27 Nov: *.run.app closed, the load balancer behind Cloudflare is the only way in; apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md section 5)."
  }
}

variable "load_balancer_enabled" {
  description = "The external HTTPS load balancer (lb.tf): a serverless NEG and backend service per serving app, Cloud Armor allowing Cloudflare's ranges only, a Google-managed certificate per host. True by default; false is refused while an app serves or a public switch is on."
  type        = bool
  default     = true
  validation {
    condition     = var.load_balancer_enabled || (length([for app, on in var.serve : app if on]) == 0 && !var.public_ingestion && var.chatwoot_public_access != true && var.twenty_public_access != true)
    error_message = "an app serves or is public only behind the load balancer: load_balancer_enabled must be true (CTO 27 Nov)."
  }
}

variable "cloudflare_ip_ranges" {
  description = "Cloudflare's published edge ranges, the ONLY sources Cloud Armor admits (CTO 27 Nov). Copied by hand from https://www.cloudflare.com/ips/ (the lists https://www.cloudflare.com/ips-v4 and https://www.cloudflare.com/ips-v6), never fetched at plan time; a change is a reviewed pull request (apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md section 5). No default: written in the tfvars."
  type        = list(string)
  validation {
    condition     = alltrue([for r in var.cloudflare_ip_ranges : can(cidrhost(r, 0)) && r != "0.0.0.0/0" && r != "::/0"])
    error_message = "cloudflare_ip_ranges must be CIDR ranges (never 0.0.0.0/0 or ::/0)."
  }
  validation {
    condition     = length(var.cloudflare_ip_ranges) > 0 || (length([for app, on in var.serve : app if on]) == 0 && !var.public_ingestion && var.chatwoot_public_access != true && var.twenty_public_access != true)
    error_message = "an app serves or is public only with Cloud Armor's Cloudflare allow list: cloudflare_ip_ranges must not be empty (CTO 27 Nov)."
  }
}
