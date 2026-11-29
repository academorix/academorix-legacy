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
