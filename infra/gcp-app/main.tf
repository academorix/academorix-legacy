# infra/gcp-app: resources in the Academorix app projects (academorix-prod, academorix-staging).
# One root, one state per environment (envs/<env>.gcs.tfbackend + envs/<env>.tfvars); no
# workspaces. Applied by CI only (.github/workflows/infra-gcp.yml); runbook apps/academorix/help/src/internal/runbooks/gcp-infra.md.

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

# academorix-scan is created ONCE by the owner's bootstrap (infra/gcp-bootstrap.sh step 5: a placeholder with no
# invoker), never by CI: Cloud Run takes no resource-name IAM condition and creating a service needs a
# project-level permission, so tf-deploy holds run.admin on this one service only (a resource-level binding;
# CTO ruling 27 Nov). The first apply adopts the placeholder and deploys the scanner over it; once the service
# is in state this block does nothing. A change that would REPLACE the service (name or region) cannot apply:
# deletion protection is on and tf-deploy cannot create a service (runbook apps/academorix/help/src/internal/runbooks/gcp-infra.md §3).
import {
  to = module.scan.module.service.google_cloud_run_v2_service.this
  id = "projects/${var.project}/locations/${var.region}/services/academorix-scan"
}
