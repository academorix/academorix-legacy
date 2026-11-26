# production-gcp (academorix-prod, Doha me-central1). PLAN ONLY (ACA-2121): nothing here is applied until
# the Head of Engineering and the CTO say so and the owner approves the production run.
environment = "production"
project     = "academorix-prod"
region      = "me-central1"

public_url                = "https://errors.academorix.com"
glitchtip_service_account = "academorix-glitchtip@academorix-prod.iam.gserviceaccount.com"
db_tier                   = "db-custom-1-3840"
db_high_availability      = true

# Deliberately unset until decided / built (a plan refuses without them, on purpose):
# glitchtip_image    = "me-central1-docker.pkg.dev/academorix-prod/academorix-glitchtip/glitchtip:6.2.6@sha256:<digest>"
# public_ingestion   = true   # DECISION (CTO): GlitchTip must take SDK events from the internet; see docs/runbooks/gcp-glitchtip.md section 2
