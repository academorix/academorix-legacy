# Cloud Vision API in the app project (ACA-987, COM-13; CTO decision 26 Nov). Community photos are checked
# with SafeSearch (services/community/community/src/modules/feed/services/image-scan/safesearch.ts), called by Encore's own Cloud Run
# service account with its metadata-server token: no key and no secret, and images:annotate needs no IAM
# role beyond the API being on in the account's own project. Enabling it goes through this root and CI,
# never by hand (tf-deploy holds the custom academorixServiceEnable role for it; runbook §3).
#
# Never turned off from here: a destroy or a removed block leaves the API on (disable_on_destroy = false),
# because turning it off would hold every new photo post for a moderator, and tf-deploy has no
# serviceusage.services.disable anyway.
resource "google_project_service" "vision" {
  project                    = var.project
  service                    = "vision.googleapis.com"
  disable_on_destroy         = false
  disable_dependent_services = false
}
