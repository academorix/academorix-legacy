# production-figentra-ops (figentra-ops, Doha me-central1): Figentra's company-wide ops tools in their OWN project, apart from
# academorix-prod and its children's data (CTO ruling 1, 27 Nov). The ONLY environment of this root (owner
# decision 27 Nov: no staging ops infra). Nothing here is applied until the bootstrap has run, the owner has
# set the apply switch after the cost yes and approved the production run; an app serves only after the
# owner's cost yes for it (apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md).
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
# change (apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md section 8).
cloud_sql_proxy_cpu    = "1"
cloud_sql_proxy_memory = "256Mi"

# Nothing serves yet: each app is added after the owner's yes and its secret values in Infisical.
serve = {}
# CTO ruling 4: no app serves before the owner's database ownership step (apps/academorix/docs/src/internal/runbooks/gcp-infra.md
# section 13.6); set db_ownership_done = true here in a pull request once it is done and checked.
db_ownership_done = false

# Access, CTO ruling 1 (27 Nov):
# GlitchTip takes SDK events from the internet; its web UI goes behind Cloudflare Access with the ingest
# paths left out (apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md section 2).
public_ingestion = true
# Chatwoot (CTO 27 Nov, replacing "public for the widget and API"): the whole of desk.figentra.com sits
# behind a Cloudflare Access Allow application; nothing is reachable until it exists. The super admin is made
# through the same load balancer behind its own admin-only Access application (named admins, MFA, 1h), no
# proxy (apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 2; the Access definitions in
# apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md).
chatwoot_public_access            = false
chatwoot_behind_cloudflare_access = false
# Twenty starts closed: sign-up closed and nothing reachable. The setup window (sign-up open) is opened by a
# pull request only once Twenty is public behind Cloudflare Access with the admin-only setup application, and
# closed again when the first workspace exists (apps/academorix/docs/src/internal/runbooks/gcp-twenty.md section 2).
twenty_public_access = false
twenty_setup_window  = false

# Chatwoot keeps a support conversation this many days after its last activity (CTO ruling 6). 730 follows
# privacy policy v1.0 section 11's contact line; no clause names support conversations, so the owner and
# counsel confirm it (apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 5).
chatwoot_retention_days = 730

# The load-balancer path (CTO 27 Nov, infra/figentra-ops/lb.tf): Cloud Armor admits these ranges ONLY.
# Copied by hand from https://www.cloudflare.com/ips/ (https://www.cloudflare.com/ips-v4 and
# https://www.cloudflare.com/ips-v6), read 27 Nov 2026; never fetched at plan time. When Cloudflare publishes
# a change, a pull request updates this list (apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md section 5).
cloudflare_ip_ranges = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
]
