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
# Redis without TLS on staging (CTO ruling 3 allows it; fake data only). Memorystore exists only while
# Chatwoot or Twenty serves (cost lever 2, DECIDED, CTO 27 Nov).
redis_transit_encryption_mode = "DISABLED"

# Cost lever 1 (DECIDED, CTO 27 Nov): the Cloud SQL Auth Proxy sidecar at a quarter vCPU on staging first.
# Cloud Run allows at most 512 MiB below 0.5 vCPU; 256Mi is the size the sidecar had. Production follows only
# after staging has proved it (docs/runbooks/gcp-ops-cost.md section 8).
cloud_sql_proxy_cpu    = "0.25"
cloud_sql_proxy_memory = "256Mi"

# Cost lever 3 (DECIDED, CTO 27 Nov): on staging every app is off by default. To check one, add it here
# (e.g. serve = { chatwoot = true }), apply with GCP_OPS_APPLY on, check, then remove it and apply again;
# its database, bucket and secret names stay (docs/runbooks/gcp-infra.md section 13.7).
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
