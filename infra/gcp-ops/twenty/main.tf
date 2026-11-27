# Twenty (ACA-2122) on the shared ops platform: its database on the shared Cloud SQL instance (IAM sign-in
# through the Auth Proxy sidecar, no password), Redis database index 2 on the shared Memorystore, one private
# bucket for files, and its secret NAME (APP_SECRET; the value is set in Infisical by the owner), plus read
# access to the shared Resend SMTP key.
#
# The Cloud Run server and worker (CTO ruling 4: the free self-hosted edition only, never a paid key,
# sign-up closed, LOGIC_FUNCTION_TYPE as the tax-pack notes need) are built on
# infra/gcp-modules/cloud-run-service from these outputs.

module "base" {
  source = "../app-base"

  project               = var.project
  region                = var.region
  environment           = var.environment
  app                   = "twenty"
  service_account_email = var.service_account_email
  sql_instance          = var.cloud_sql.instance
  bucket_suffix         = "storage"
  secret_ids            = ["twenty-app-secret"]
  shared_secret_ids     = { smtp = var.smtp_secret_id }
}
