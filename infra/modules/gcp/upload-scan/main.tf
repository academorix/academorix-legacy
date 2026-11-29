# academorix-scan: clamd on Cloud Run in the environment's own project and region (ACA-2103).
#
# - The scanner runs as its own service account, academorix-scan@<project>, created by the owner's
#   bootstrap (infra/gcp-bootstrap.sh) so the deploy identity never needs to create service accounts.
# - The service is first created by that bootstrap too (a placeholder; the root's import block adopts it), so
#   the deploy identity's Cloud Run grant is on this one service, never the project (CTO ruling 27 Nov).
# - It may read objects in the care-files bucket only (roles/storage.objectViewer, a bucket-level
#   binding, nothing wider). It writes to no bucket. The backend sends { objectKey, generation }
#   only; file bytes never pass through the backend.
# - Ingress "all" with IAM required: run.invoker for Encore's service account only. Internal
#   ingress would refuse Encore's calls: its Cloud Run service uses Direct VPC egress with
#   private-ranges-only, so calls to *.run.app leave over the internet path, not the VPC.
locals {
  scanner_sa = "academorix-scan@${var.project}.iam.gserviceaccount.com"
}

resource "google_storage_bucket_iam_member" "scanner_reads_care_files" {
  bucket = var.care_files_bucket
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${local.scanner_sa}"
}

module "service" {
  source = "../../gcp-modules/cloud-run-service"

  project               = var.project
  region                = var.region
  name                  = "academorix-scan"
  image                 = var.image
  service_account_email = local.scanner_sa
  invoker_members       = ["serviceAccount:${var.encore_service_account}"]
  ingress               = "INGRESS_TRAFFIC_ALL"

  cpu    = var.cpu
  memory = var.memory
  # freshclam runs in the background between requests: keep the CPU allocated.
  cpu_idle      = false
  min_instances = var.min_instances
  max_instances = var.max_instances
  # clamd MaxThreads 2 (image/clamd.conf): two scans at a time per instance.
  concurrency = 2
  # The backend waits 90 s (GCP_SCAN_TIMEOUT_MS); clamd's MaxScanTime is 60 s.
  timeout_seconds = 100
  # A cold start loads about 1.2 GB of signatures after one freshclam run.
  startup_failure_threshold = 30

  env = {
    BUCKET                  = var.care_files_bucket
    MAX_OBJECT_BYTES        = tostring(var.max_object_bytes)
    MAX_SIGNATURE_AGE_HOURS = "24"
  }

  labels = {
    app         = "academorix-scan"
    environment = var.environment
    managed-by  = "terraform"
  }

  depends_on = [google_storage_bucket_iam_member.scanner_reads_care_files]
}
