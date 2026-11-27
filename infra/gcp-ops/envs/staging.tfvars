# staging-gcp-ops (academorix-ops-staging, Doha me-central1; fake data only): the ops tools' own staging
# project, holding the ops tools only (CTO ruling 27 Nov: the project is the IAM boundary). PLAN ONLY.
environment = "staging"
project     = "academorix-ops-staging"
region      = "me-central1"

glitchtip_public_url = "https://errors-staging.academorix.com"
chatwoot_public_url  = "https://support-staging.academorix.com"
twenty_public_url    = "https://crm-staging.academorix.com"

# Smaller than production: one zone, the smallest dedicated-core tier that holds three apps' connections.
db_tier              = "db-custom-1-3840"
db_high_availability = false
redis_tier           = "BASIC"
redis_memory_gb      = 1

serve = {}

# public_ingestion = true
# chatwoot_public_access = true
# twenty_public_access = true
# twenty_setup_window = true
