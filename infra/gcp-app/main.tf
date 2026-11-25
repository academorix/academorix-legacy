# infra/gcp-app: resources in the Academorix app projects (academorix-prod, academorix-staging).
# One root, one state per environment (envs/<env>.gcs.tfbackend + envs/<env>.tfvars); no
# workspaces. Applied by CI only (.github/workflows/infra-gcp.yml); runbook docs/runbooks/gcp-infra.md.

module "scan" {
  source = "./scan"

  project                = var.project
  region                 = var.region
  environment            = var.environment
  care_files_bucket      = var.care_files_bucket
  encore_service_account = var.encore_service_account
  image                  = var.scan_image
  min_instances          = var.scan_min_instances
  max_instances          = var.scan_max_instances
}
