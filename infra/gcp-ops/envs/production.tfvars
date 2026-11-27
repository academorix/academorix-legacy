# production-gcp-ops (academorix-ops, Doha me-central1): the ops tools' OWN project, apart from
# academorix-prod and its children's data (CTO ruling 1, 27 Nov). PLAN ONLY: nothing here is applied until
# the bootstrap has run and the owner approves the production run; an app serves only after the owner's
# cost yes for it (docs/runbooks/gcp-ops-cost.md).
environment = "production"
project     = "academorix-ops"
region      = "me-central1"

glitchtip_public_url = "https://errors.academorix.com"
chatwoot_public_url  = "https://support.academorix.com"
twenty_public_url    = "https://crm.academorix.com"

# The shared Cloud SQL instance (three databases) and Memorystore (Chatwoot and Twenty).
db_tier              = "db-custom-2-7680"
db_high_availability = true
redis_tier           = "STANDARD_HA"
redis_memory_gb      = 1

# Nothing serves yet: each app is added after the owner's yes and its secret values in Infisical.
serve = {}

# Deliberately unset until decided (a plan refuses without it, on purpose):
# public_ingestion = true   # DECISION (CTO): GlitchTip must take SDK events from the internet; see docs/runbooks/gcp-glitchtip.md section 2
# chatwoot_public_access = true   # DECISION (CTO), needed before serve.chatwoot; see docs/runbooks/gcp-chatwoot.md section 2
# twenty_public_access = true     # DECISION (CTO), needed before serve.twenty; see docs/runbooks/gcp-twenty.md section 2
# twenty_setup_window = true      # first account only, with twenty_public_access = false; docs/runbooks/gcp-twenty.md section 2
