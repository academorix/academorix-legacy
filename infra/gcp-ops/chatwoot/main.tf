# Chatwoot (ACA-2119) on the shared ops platform: its database on the shared Cloud SQL instance (IAM
# sign-in through the Auth Proxy sidecar, no password), Redis database index 1 on the shared Memorystore,
# one private bucket for Active Storage, and its secret NAMES (SECRET_KEY_BASE and the identity-validation
# HMAC token; the values are set in Infisical by the owner), plus read access to the shared Resend SMTP key.
#
# The Cloud Run web service and the Sidekiq worker (CTO ruling 3: telemetry and hub push off, Resend SMTP
# only, sign-up closed, two-step sign-in, Arabic and English, retention per privacy policy v1.0) are built
# on infra/gcp-modules/cloud-run-service from these outputs; support.chat.provider stays `none`.

module "base" {
  source = "../app-base"

  project               = var.project
  region                = var.region
  environment           = var.environment
  app                   = "chatwoot"
  service_account_email = var.service_account_email
  sql_instance          = var.cloud_sql.instance
  bucket_suffix         = "storage"
  secret_ids            = ["chatwoot-secret-key-base", "chatwoot-hmac-token"]
  shared_secret_ids     = { smtp = var.smtp_secret_id }
}
