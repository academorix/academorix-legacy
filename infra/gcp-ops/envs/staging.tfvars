# staging-gcp (academorix-staging, europe-west1). PLAN ONLY (ACA-2121).
environment = "staging"
project     = "academorix-staging"
region      = "europe-west1"

public_url                = "https://errors-staging.academorix.com"
glitchtip_service_account = "academorix-glitchtip@academorix-staging.iam.gserviceaccount.com"
db_tier                   = "db-g1-small"
db_high_availability      = false

# glitchtip_image  = "europe-west1-docker.pkg.dev/academorix-staging/academorix-glitchtip/glitchtip:6.2.6@sha256:<digest>"
# public_ingestion = true
