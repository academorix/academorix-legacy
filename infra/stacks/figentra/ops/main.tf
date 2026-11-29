# infra/stacks/figentra/ops: Figentra's company-wide operations tools on Google Cloud (owner decision 27 Nov), one
# module per app (CTO rulings 1-2, 27 Nov): Figentra Errors = GlitchTip (ACA-2121, errors.figentra.com),
# Figentra Desk = Chatwoot (ACA-2119, desk.figentra.com) and Figentra CRM = Twenty (ACA-2122,
# crm.figentra.com). Each product lives inside them: Academorix has the Desk inbox "Academorix Support", the
# CRM workspace "Academorix" and an Errors project per Academorix app and environment.
#
# PRODUCTION ONLY (owner decision 27 Nov): no staging ops infra. It lives in its OWN project,
# figentra-ops (Figentra organization 289941899649, beside figentra-tools), in Doha (me-central1): apart
# from academorix-prod, which holds children's data, with no
# shared IAM and no shared network (CTO ruling 27 Nov: the project is the IAM boundary, so it holds the ops
# tools only). One state (envs/production.tfbackend + envs/production.tfvars); no workspaces. Staging
# apps use the same instances: GlitchTip has a project per environment, Chatwoot a separate test inbox.
#
# Shared by the apps: the network (network.tf), one Cloud SQL instance with a database and an IAM database
# user per app (database.tf), one Memorystore Redis for Chatwoot and Twenty on separate database indexes,
# only while one of them serves (redis.tf, cost lever 2) and the Resend SMTP key's secret (below). Per app: its database, its private bucket, its
# Secret Manager secrets (names only) and, once the owner has said yes, its Cloud Run service(s).
#
# Rules kept by every module and checked by tools/ci/figentra-ops-*.test.mjs:
#   - Secret Manager holds names only. No secret version is created here; the values come from Infisical
#     and are set by the owner. No database password exists (IAM database authentication).
#   - Images come only from this project's Artifact Registry, pinned by digest (images.json).
#   - Nothing serves until var.serve names the app (the owner's yes per app, after its cost line).
# PLAN ONLY until the bootstrap and the CI roots exist: no agent runs plan or apply against a real project.

locals {
  labels = {
    root        = "figentra-ops"
    environment = var.environment
    managed-by  = "terraform"
  }

  # The mirror copies each upstream image unchanged into the environment's own registry; Terraform
  # deploys only that copy, by digest.
  images = {
    for k, v in jsondecode(file("${path.module}/images.json")).images :
    k => "${var.region}-docker.pkg.dev/${var.project}/${v.repository}/${v.name}:${v.tag}@${v.digest}"
  }

  # Runtime service accounts, created by the owner's bootstrap (the deploy identity never creates
  # service accounts). The bootstrap also grants each one roles/cloudsql.client and
  # roles/cloudsql.instanceUser, which the Auth Proxy sidecar needs.
  service_accounts = {
    for app in ["glitchtip", "chatwoot", "twenty"] :
    app => "figentra-${app}@${var.project}.iam.gserviceaccount.com"
  }

  # Memorystore database index per app (CTO ruling 2: separate index each). 0 stays unused.
  redis_db = {
    chatwoot = 1
    twenty   = 2
  }

  # Redis in-transit encryption (CTO ruling 3, 27 Nov): TLS (production only). With TLS the
  # apps use rediss:// and verify the instance's own server CA. Every CA the instance lists is passed (a CA
  # rotation lists the new one beside the old for five years), as a plain value: a CA certificate is public.
  #
  # Cost lever 2 (DECIDED, CTO 27 Nov): Redis exists only while Chatwoot or Twenty serves (redis.tf).
  # GlitchTip alone, or nothing serving, makes none. Without it the URL is null and the CA empty; an app
  # that uses Redis only serves when it exists (each module refuses serve without a URL).
  redis_needed = lookup(var.serve, "chatwoot", false) || lookup(var.serve, "twenty", false)
  redis        = one(google_redis_instance.ops[*])
  redis_tls    = var.redis_transit_encryption_mode == "SERVER_AUTHENTICATION"
  redis_scheme = local.redis_tls ? "rediss" : "redis"
  redis_ca_pem = local.redis_tls && local.redis != null ? join("\n", [for c in local.redis.server_ca_certs : trimspace(c.cert)]) : ""
  redis_url = {
    for app, db in local.redis_db :
    app => local.redis == null ? null : "${local.redis_scheme}://${local.redis.host}:${local.redis.port}/${db}"
  }

  vpc_egress = {
    network    = google_compute_network.ops.id
    subnetwork = google_compute_subnetwork.run.id
    egress     = "PRIVATE_RANGES_ONLY"
  }

  # The Auth Proxy sidecar's size comes from the tfvars (cost lever 1): production stays at 1 vCPU; a
  # quarter vCPU would be a later, separate change (there is no staging ops infra to prove it first).
  cloud_sql = {
    instance                 = google_sql_database_instance.ops.name
    instance_connection_name = google_sql_database_instance.ops.connection_name
    proxy_image              = local.images["cloud-sql-proxy"]
    proxy_cpu                = var.cloud_sql_proxy_cpu
    proxy_memory             = var.cloud_sql_proxy_memory
  }
}

# The Resend SMTP key, shared by the apps that send mail (Chatwoot and Twenty). Name only: the value is
# set in Infisical by the owner and synced here.
resource "google_secret_manager_secret" "smtp" {
  project   = var.project
  secret_id = "ops-resend-smtp-key"
  labels    = local.labels
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

module "glitchtip" {
  source = "../../../modules/gcp/glitchtip"

  project               = var.project
  region                = var.region
  environment           = var.environment
  serve                 = lookup(var.serve, "glitchtip", false)
  ingress               = var.run_ingress
  public_url            = var.glitchtip_public_url
  image                 = local.images["glitchtip"]
  service_account_email = local.service_accounts["glitchtip"]
  public_ingestion      = var.public_ingestion
  event_life_days       = var.event_life_days
  cloud_sql             = local.cloud_sql
  vpc_egress            = local.vpc_egress
}

module "chatwoot" {
  source = "../../../modules/gcp/chatwoot"

  project               = var.project
  region                = var.region
  environment           = var.environment
  serve                 = lookup(var.serve, "chatwoot", false)
  ingress               = var.run_ingress
  public_url            = var.chatwoot_public_url
  public_access         = var.chatwoot_public_access
  retention_days        = var.chatwoot_retention_days
  image                 = local.images["chatwoot"]
  service_account_email = local.service_accounts["chatwoot"]
  cloud_sql             = local.cloud_sql
  vpc_egress            = local.vpc_egress
  redis_url             = local.redis_url["chatwoot"]
  redis_ca_pem          = local.redis_ca_pem
  smtp_secret_id        = google_secret_manager_secret.smtp.id
}

module "twenty" {
  source = "../../../modules/gcp/twenty"

  project               = var.project
  region                = var.region
  environment           = var.environment
  serve                 = lookup(var.serve, "twenty", false)
  ingress               = var.run_ingress
  public_url            = var.twenty_public_url
  public_access         = var.twenty_public_access
  setup_window          = var.twenty_setup_window
  logic_function_type   = var.twenty_logic_function_type
  image                 = local.images["twenty"]
  service_account_email = local.service_accounts["twenty"]
  cloud_sql             = local.cloud_sql
  vpc_egress            = local.vpc_egress
  redis_url             = local.redis_url["twenty"]
  redis_ca_pem          = local.redis_ca_pem
  smtp_secret_id        = google_secret_manager_secret.smtp.id
}
