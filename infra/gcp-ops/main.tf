# infra/gcp-ops: operations tooling in the Academorix app projects. First resident: GlitchTip, the
# self-hosted Sentry-compatible error tracker (ACA-2121; today it runs on AWS, infra/platform).
# One root, one state per environment (envs/<env>.gcs.tfbackend + envs/<env>.tfvars); no workspaces.
# PLAN ONLY for now: no workflow applies this root. Plan: docs/runbooks/gcp-glitchtip.md.

module "glitchtip" {
  source = "./glitchtip"

  project               = var.project
  region                = var.region
  environment           = var.environment
  public_url            = var.public_url
  image                 = var.glitchtip_image
  service_account_email = var.glitchtip_service_account
  public_ingestion      = var.public_ingestion
  db_tier               = var.db_tier
  db_high_availability  = var.db_high_availability
  event_life_days       = var.event_life_days
}
