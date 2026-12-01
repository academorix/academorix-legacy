# Twenty (ACA-2122) on the shared ops platform, CTO ruling 4 (27 Nov):
#
#   server  Cloud Run service figentra-twenty (infra/gcp-modules/cloud-run-service): the API and the web
#           app; its entrypoint runs the database migrations, Twenty's upgrade command and the cron job
#           registration before it serves; exactly one instance (min 1, max 1).
#   worker  Cloud Run worker pool figentra-twenty-worker (infra/gcp-modules/cloud-run-worker-pool):
#           BullMQ jobs (mail, workflows, logic functions, cron jobs); always one instance, no URL, nobody
#           can call it. It never migrates and never registers cron jobs (the server does both).
#
# Both exist only when var.serve is true (the owner's cost yes for Twenty, its secret values set in
# Infisical, and the public-access decision made: var.public_access).
#
# Data: its database on the shared Cloud SQL instance (IAM sign-in through the Auth Proxy sidecar, no
# password in PG_DATABASE_URL), Redis database index 2 on the shared Memorystore (cache and queues), and one
# private bucket mounted at Twenty's local storage folder with Cloud Storage FUSE (STORAGE_TYPE=local).
# Twenty's S3 driver would need an HMAC key (GCS interoperability); the mount uses the runtime account's
# own identity, so no key exists.
#
# Settings (ruling 4), the same for server and worker:
#   - the free self-hosted edition only: no ENTERPRISE_KEY anywhere, and IS_CONFIG_VARIABLES_IN_DB_ENABLED
#     is false, so nobody can set one (or turn telemetry or an AI provider on) from Twenty's admin panel;
#     Terraform is the only place Twenty's settings change;
#   - sign-up closed: IS_SIGN_UP_DISABLED, workspace creation limited to server admins, one workspace
#     (IS_MULTIWORKSPACE_ENABLED=false); staff join by invitation. The first account is made in the
#     setup window (var.setup_window, apps/academorix/help/src/internal/runbooks/gcp-twenty.md section 2), reached through the load
#     balancer behind the admin-only Access application and closed again once the workspace exists;
#   - LOGIC_FUNCTION_TYPE=LOCAL (var.logic_function_type): the 17 Nov demo found workflow code steps off
#     (the production default is DISABLED); our tax pack's functions need them on. LOCAL runs the code in a
#     Node.js process on this container, unsandboxed: only invited staff can write workflows, and the
#     risk is in apps/academorix/help/src/internal/runbooks/gcp-twenty.md section 3. Never LAMBDA (a new outside processor);
#   - the code interpreter (AI data analysis) stays DISABLED and no AI provider key is set;
#   - telemetry off (TELEMETRY_ENABLED=false);
#   - mail through Resend SMTP only (smtp.resend.com:587, STARTTLS, the shared ops-resend-smtp-key).

module "base" {
  source = "../app-base"

  project               = var.project
  region                = var.region
  environment           = var.environment
  app                   = "twenty"
  service_account_email = var.service_account_email
  sql_instance          = var.cloud_sql.instance
  bucket_suffix         = "storage"
  # APP_SECRET signs tokens; ENCRYPTION_KEY encrypts stored credentials at rest (connected accounts, API
  # keys). Rotating ENCRYPTION_KEY needs FALLBACK_ENCRYPTION_KEY for one release (runbook section 6).
  secret_ids        = ["twenty-app-secret", "twenty-encryption-key"]
  shared_secret_ids = { smtp = var.smtp_secret_id }
}

locals {
  labels = {
    app         = "figentra-twenty"
    environment = var.environment
    managed-by  = "terraform"
  }

  env = {
    NODE_ENV   = "production"
    NODE_PORT  = "3000"
    SERVER_URL = var.public_url

    # Through the Auth Proxy sidecar on 127.0.0.1, signed in as the service account's IAM database user:
    # no password in the URL (app-base's database_url).
    PG_DATABASE_URL = module.base.database_url
    REDIS_URL       = var.redis_url

    # Free edition, and Terraform is the only source of Twenty's settings.
    IS_CONFIG_VARIABLES_IN_DB_ENABLED = "false"
    IS_MULTIWORKSPACE_ENABLED         = "false"

    # Sign-up closed (open only in the setup window, behind the admin-only Access application, for the
    # first account; closed again once the first workspace exists).
    IS_SIGN_UP_DISABLED                            = var.setup_window ? "false" : "true"
    IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS = "true"

    # Workflow code steps for the tax pack (ACA-2122, 17 Nov demo findings).
    LOGIC_FUNCTION_TYPE   = var.logic_function_type
    CODE_INTERPRETER_TYPE = "DISABLED"

    TELEMETRY_ENABLED = "false"

    # Files on the bucket mounted at the default STORAGE_LOCAL_PATH (.local-storage under the server folder).
    STORAGE_TYPE = "local"

    EMAIL_DRIVER         = "smtp"
    EMAIL_SMTP_HOST      = "smtp.resend.com"
    EMAIL_SMTP_PORT      = "587"
    EMAIL_SMTP_USER      = "resend"
    EMAIL_FROM_ADDRESS   = "crm@figentra.com"
    EMAIL_FROM_NAME      = "Figentra CRM"
    EMAIL_SYSTEM_ADDRESS = "crm@figentra.com"
  }

  secret_env = {
    APP_SECRET          = { secret = module.base.secrets["twenty-app-secret"] }
    ENCRYPTION_KEY      = { secret = module.base.secrets["twenty-encryption-key"] }
    EMAIL_SMTP_PASSWORD = { secret = var.smtp_secret_id }
  }

  storage = {
    storage = {
      bucket     = module.base.bucket
      mount_path = "/app/packages/twenty-server/.local-storage"
      # The image runs as uid 1000; the mount is root's unless told otherwise. Objects restored from a
      # backup copy carry no folder placeholders; implicit-dirs still lists them.
      mount_options = ["implicit-dirs", "uid=1000", "gid=1000"]
    }
  }

  cloud_sql_proxy = {
    image                    = var.cloud_sql.proxy_image
    instance_connection_name = var.cloud_sql.instance_connection_name
    cpu                      = var.cloud_sql.proxy_cpu
    memory                   = var.cloud_sql.proxy_memory
  }

  # Production only (owner decision 27 Nov: no staging ops infra): the running services keep deletion
  # protection, so turning an app off first needs a reviewed change to this line. The data (module.base)
  # never depends on serve.
  deletion_protection = true

  # The image's entrypoint migrates the database, runs Twenty's upgrade command and registers the cron
  # jobs (each unless switched off), then runs its arguments.
  entrypoint = ["/app/entrypoint.sh"]

  # Redis over TLS (CTO ruling 3, 27 Nov; production): REDIS_URL is rediss://, which ioredis (Twenty v2.57.1
  # redis-client.service.ts: cache, pub/sub and the BullMQ queues) opens with TLS and Node's default
  # verification. Node adds NODE_EXTRA_CA_CERTS to its built-in roots when it starts, so a small shim writes
  # the instance's CA from REDIS_CA_PEM (public, not a secret) to a file and runs the image's entrypoint;
  # every node process it starts inherits the variable. Without TLS nothing changes.
  redis_tls_env = var.redis_ca_pem == "" ? {} : { REDIS_CA_PEM = var.redis_ca_pem }
  run_env       = merge(local.env, local.redis_tls_env)
  redis_tls_shim = join("\n", [
    "printf '%s\\n' \"$REDIS_CA_PEM\" > /tmp/redis-ca.pem || exit 1",
    "export NODE_EXTRA_CA_CERTS=/tmp/redis-ca.pem",
    "exec \"$@\"",
  ])
  command = var.redis_ca_pem == "" ? local.entrypoint : concat(["sh", "-c", local.redis_tls_shim, "redis-tls"], local.entrypoint)
}

# --- server -------------------------------------------------------------------------------------------

module "server" {
  source = "../../gcp-modules/cloud-run-service"
  count  = var.serve ? 1 : 0

  project               = var.project
  region                = var.region
  name                  = "figentra-twenty"
  image                 = var.image
  service_account_email = var.service_account_email
  deletion_protection   = local.deletion_protection
  ingress               = var.ingress # LB only (CTO 27 Nov): *.run.app closed, the root refuses anything else while serving
  invoker_members       = []
  # Staff sign in from browsers with no Google identity, so a usable Twenty is public; Twenty's own sign-in
  # (invitation only, sign-up closed) is then the gate. A CTO decision with no default (the root refuses
  # to serve without it): apps/academorix/help/src/internal/runbooks/gcp-twenty.md section 2.
  public_invoker = var.public_access == true

  command = local.command
  args    = ["node", "dist/main"]

  # Exactly one instance: every start runs the migrations and the upgrade command, which must never run
  # twice at once. One instance carries a CRM for a dozen staff; always warm (a NestJS cold start is slow).
  min_instances   = 1
  max_instances   = 1
  concurrency     = 80
  cpu             = "1"
  memory          = "2Gi"
  cpu_idle        = true
  timeout_seconds = 3600 # live updates and long exports
  port            = 3000
  health_path     = "/healthz"
  # 24 x 10 s = 240 s, Cloud Run's ceiling: the first start creates the core schemas.
  startup_failure_threshold = 24

  vpc_egress      = var.vpc_egress
  cloud_sql_proxy = local.cloud_sql_proxy
  gcs_volumes     = local.storage

  env        = local.run_env
  secret_env = local.secret_env
  labels     = local.labels

  depends_on = [module.base]
}

# --- worker -------------------------------------------------------------------------------------------

module "worker" {
  source = "../../gcp-modules/cloud-run-worker-pool"
  count  = var.serve ? 1 : 0

  project               = var.project
  region                = var.region
  name                  = "figentra-twenty-worker"
  image                 = var.image
  service_account_email = var.service_account_email
  deletion_protection   = local.deletion_protection

  # Always one: mail, workflow runs (and their logic functions), calendar and mailbox jobs, cron jobs.
  instance_count = 1
  command        = local.command
  args           = ["yarn", "worker:prod"]
  cpu            = "1"
  # Logic functions run in a child Node.js process on this instance (LOGIC_FUNCTION_TYPE=LOCAL).
  memory = "2Gi"

  vpc_egress      = var.vpc_egress
  cloud_sql_proxy = local.cloud_sql_proxy
  gcs_volumes     = local.storage

  # The server alone migrates and registers the cron jobs.
  env = merge(local.run_env, {
    DISABLE_DB_MIGRATIONS          = "true"
    DISABLE_CRON_JOBS_REGISTRATION = "true"
  })
  secret_env = local.secret_env
  labels     = local.labels

  depends_on = [module.base, module.server]
}
