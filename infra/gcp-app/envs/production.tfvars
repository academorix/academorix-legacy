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

# The safeguarding routing backlog alert (monitoring.tf, ACA-2933). Deliberately unset: a person first
# creates the Cloud Monitoring webhook channel to Better Stack's Google Monitoring integration in this
# project (its URL carries a token: never in this repo), then a one-line PR sets its display name here.
# Plan only until billing is back; the CTO applies (apps/academorix/docs/src/internal/runbooks/incident.md §5b).
# betterstack_alert_channel = "Better Stack"
