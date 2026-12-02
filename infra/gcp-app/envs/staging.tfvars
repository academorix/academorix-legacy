# staging-gcp (academorix-staging, europe-west1). Applied on merge to main.
environment        = "staging"
project            = "academorix-staging"
region             = "europe-west1"
scan_min_instances = 0
scan_max_instances = 1

# Deliberately unset until read from the staging project (runbook §4); CI skips staging until both
# are set.
# encore_service_account = ""
# care_files_bucket      = ""

# The safeguarding routing backlog alert (monitoring.tf, ACA-2933). Deliberately unset: a person first
# creates the Cloud Monitoring webhook channel to Better Stack's Google Monitoring integration in this
# project (its URL carries a token: never in this repo), then a one-line PR sets its display name here.
# Plan only until billing is back; the CTO applies (apps/academorix/docs/src/internal/runbooks/incident.md §5b).
# betterstack_alert_channel = "Better Stack"
