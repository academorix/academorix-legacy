# production-figentra-ops (figentra-ops, Doha me-central1): Figentra's company-wide ops tools in their OWN project, apart from
# academorix-prod and its children's data (CTO ruling 1, 27 Nov). The ONLY environment of this root (owner
# decision 27 Nov: no staging ops infra). Nothing here is applied until the bootstrap has run, the owner has
# set the apply switch after the cost yes and approved the production run; an app serves only after the
# owner's cost yes for it (docs/runbooks/figentra-ops-cost.md).
environment = "production"
project     = "figentra-ops"
region      = "me-central1"

# Figentra company-wide services (owner decision 27 Nov), on the FIGENTRA Cloudflare account's figentra.com:
# Figentra Errors (GlitchTip), Figentra Desk (Chatwoot), Figentra CRM (Twenty).
glitchtip_public_url = "https://errors.figentra.com"
chatwoot_public_url  = "https://desk.figentra.com"
twenty_public_url    = "https://crm.figentra.com"

# The shared Cloud SQL instance (three databases) and Memorystore (Chatwoot and Twenty).
db_tier              = "db-custom-2-7680"
db_high_availability = true
redis_tier           = "STANDARD_HA"
redis_memory_gb      = 1
# Redis in-transit TLS on (CTO ruling 3); AUTH stays off. Fixed at creation. Memorystore exists only once
# Chatwoot or Twenty serves (cost lever 2, DECIDED, CTO 27 Nov).
redis_transit_encryption_mode = "SERVER_AUTHENTICATION"

# The Cloud SQL Auth Proxy sidecar stays at 1 vCPU; a quarter vCPU (cost lever 1) would be a separate, later
# change (docs/runbooks/figentra-ops-cost.md section 8).
cloud_sql_proxy_cpu    = "1"
cloud_sql_proxy_memory = "256Mi"

# Nothing serves yet: each app is added after the owner's yes and its secret values in Infisical.
serve = {}
# CTO ruling 4: no app serves before the owner's database ownership step (docs/runbooks/gcp-infra.md
# section 13.6); set db_ownership_done = true here in a pull request once it is done and checked.
db_ownership_done = false

# Access, CTO ruling 1 (27 Nov):
# GlitchTip takes SDK events from the internet; its web UI goes behind Cloudflare Access with the ingest
# paths left out (docs/runbooks/gcp-glitchtip.md section 2).
public_ingestion = true
# Chatwoot (CTO 27 Nov, replacing "public for the widget and API"): the whole of desk.figentra.com sits
# behind a Cloudflare Access Allow application; private until it exists. The first serve makes the super admin
# through the proxy (docs/runbooks/gcp-chatwoot.md section 2; the Access definitions in
# docs/runbooks/figentra-ops-cloudflare-access.md).
chatwoot_public_access            = false
chatwoot_behind_cloudflare_access = false
# Twenty starts private with the setup window on: the owner makes the first account through the proxy,
# then the window closes, then public only behind Cloudflare Access (docs/runbooks/gcp-twenty.md section 2).
twenty_public_access = false
twenty_setup_window  = true

# Chatwoot keeps a support conversation this many days after its last activity (CTO ruling 6). 730 follows
# privacy policy v1.0 section 11's contact line; no clause names support conversations, so the owner and
# counsel confirm it (docs/runbooks/gcp-chatwoot.md section 5).
chatwoot_retention_days = 730
