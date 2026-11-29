# production-gcp (academorix-prod, Doha me-central1). Applied only after approve-production.
environment            = "production"
project                = "academorix-prod"
region                 = "me-central1"
encore_service_account = "encore-47f7290a@academorix-prod.iam.gserviceaccount.com"
scan_min_instances     = 1
scan_max_instances     = 3

# The Encore-managed care-files bucket in academorix-prod. Deliberately unset: the owner reads the
# real name (runbook §4) and a one-line PR sets it. Until then CI skips production with a notice.
# care_files_bucket = ""
