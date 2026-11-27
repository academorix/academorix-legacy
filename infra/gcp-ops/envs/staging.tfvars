# staging-gcp-ops (academorix-staging, europe-west1; fake data only). PLAN ONLY.
environment = "staging"
project     = "academorix-staging"
region      = "europe-west1"

glitchtip_public_url = "https://errors-staging.academorix.com"
chatwoot_public_url  = "https://support-staging.academorix.com"
twenty_public_url    = "https://crm-staging.academorix.com"

# Smaller than production: one zone, the smallest dedicated-core tier that holds three apps' connections.
db_tier              = "db-custom-1-3840"
db_high_availability = false
redis_tier           = "BASIC"
redis_memory_gb      = 1
# Redis without TLS on staging (CTO ruling 3 allows it; fake data only).
redis_transit_encryption_mode = "DISABLED"

serve = {}

# Access, CTO ruling 1 (27 Nov), the same as production (docs/runbooks/gcp-*.md section 2). Chatwoot private
# until support-staging.academorix.com is behind Cloudflare Access (docs/runbooks/gcp-ops-cloudflare-access.md).
public_ingestion                  = true
chatwoot_public_access            = false
chatwoot_behind_cloudflare_access = false
twenty_public_access              = false
twenty_setup_window               = true

# Chatwoot keeps a support conversation this many days after its last activity (CTO ruling 6). 730 follows
# privacy policy v1.0 section 11's contact line; no clause names support conversations, so the owner and
# counsel confirm it (docs/runbooks/gcp-chatwoot.md section 5).
chatwoot_retention_days = 730
