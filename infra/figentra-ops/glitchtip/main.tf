# GlitchTip (ACA-2121): one Cloud Run service (web + worker in one process, SERVER_ROLE=all_in_one, like
# the lean AWS task) on the shared ops platform: its database on the shared Cloud SQL instance (IAM sign-in
# through the Auth Proxy sidecar, no password), one private bucket for attachments and one secret NAME,
# glitchtip-secret-key (the value is set in Infisical by the owner). No Redis: GlitchTip runs without
# Valkey (apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md section 3).
#
# The service is the shared infra/gcp-modules/cloud-run-service. Public calls (browsers and phones send
# events with no Google identity) only through public_invoker = var.public_ingestion, a CTO decision with
# no default.

module "base" {
  source = "../app-base"

  project               = var.project
  region                = var.region
  environment           = var.environment
  app                   = "glitchtip"
  service_account_email = var.service_account_email
  sql_instance          = var.cloud_sql.instance
  bucket_suffix         = "attachments"
  object_life_days      = var.event_life_days
  secret_ids            = ["glitchtip-secret-key"]
}

module "service" {
  source = "../../gcp-modules/cloud-run-service"
  count  = var.serve ? 1 : 0

  project               = var.project
  region                = var.region
  name                  = "figentra-glitchtip"
  image                 = var.image
  service_account_email = var.service_account_email
  ingress               = var.ingress # LB only (CTO 27 Nov): *.run.app closed, the root refuses anything else while serving
  invoker_members       = []
  public_invoker        = var.public_ingestion

  # One instance only: all_in_one runs the periodic jobs inside the web process, so a second
  # instance would run them twice (the AWS stack runs one task for the same reason).
  min_instances = 1
  max_instances = 1
  concurrency   = 40
  cpu           = "1"
  memory        = "1Gi"
  cpu_idle      = false # the worker runs between requests
  port          = 8000
  health_path   = "/_health/"
  # 24 x 10 s = 240 s, the most Cloud Run accepts for a startup probe; migrations run at first start
  startup_failure_threshold = 24
  # Production only (owner decision 27 Nov): deletion protection on; turning GlitchTip off first needs a
  # reviewed change to this line (data stays in module.base either way).
  deletion_protection = true

  vpc_egress = var.vpc_egress
  cloud_sql_proxy = {
    image                    = var.cloud_sql.proxy_image
    instance_connection_name = var.cloud_sql.instance_connection_name
    cpu                      = var.cloud_sql.proxy_cpu
    memory                   = var.cloud_sql.proxy_memory
  }

  env = {
    PORT                          = "8000"
    SERVER_ROLE                   = "all_in_one"
    GLITCHTIP_DOMAIN              = var.public_url
    DEFAULT_FROM_EMAIL            = "Figentra Errors <errors@figentra.com>"
    ENABLE_USER_REGISTRATION      = "false"
    ENABLE_ORGANIZATION_CREATION  = "false"
    GLITCHTIP_MAX_EVENT_LIFE_DAYS = tostring(var.event_life_days)
    GS_BUCKET_NAME                = module.base.bucket
    # No password in it: the Auth Proxy on 127.0.0.1 signs in with the service account.
    DATABASE_URL = module.base.database_url
  }

  secret_env = {
    SECRET_KEY = { secret = module.base.secrets["glitchtip-secret-key"] }
  }

  labels = {
    app         = "figentra-glitchtip"
    environment = var.environment
    managed-by  = "terraform"
  }

  depends_on = [module.base]
}
