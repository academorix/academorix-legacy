# One Memorystore for Redis instance shared by Chatwoot (Sidekiq, Action Cable) and Twenty (BullMQ, cache),
# each on its own database index (local.redis_db). GlitchTip does not use it (it runs without Valkey;
# docs/runbooks/gcp-glitchtip.md section 3). Reached only from the ops network through the private
# services range: no public address exists.
#
# CTO ruling 3 (27 Nov):
#   - AUTH stays off: an AUTH string is a secret value that would land in Terraform state (and in Secret
#     Manager from Terraform, against "names only"). The private network is the boundary: the only clients
#     are the ops Cloud Run services on academorix-ops-run.
#   - In-transit TLS is ON in production (SERVER_AUTHENTICATION: port 6378, the instance's own CA, which
#     main.tf hands to Chatwoot and Twenty with rediss:// URLs); staging stays DISABLED. Memorystore sets
#     this only when the instance is created: a change replaces the instance, which deletion_protection
#     refuses in production, so it is decided before the first apply (variables.tf refuses anything else in
#     production). No extra charge for TLS (docs/runbooks/gcp-ops-cost.md).
#
# Cost lever 2 (DECIDED, CTO 27 Nov): the instance exists only while Chatwoot or Twenty serves
# (local.redis_needed in main.tf). GlitchTip alone, or nothing serving, creates no Redis and bills none.
# Staging (lever 3: an app serves only while it is being checked) lets Terraform delete it again when the
# last of the two stops serving: its queues hold fake data only, so staging has no deletion protection.
# Production keeps deletion protection: turning both apps off there never deletes a running Redis; that
# takes a reviewed change to this line first.
#
# noeviction: BullMQ refuses any other policy, and Sidekiq jobs must never be evicted.

resource "google_redis_instance" "ops" {
  count                   = local.redis_needed ? 1 : 0
  project                 = var.project
  region                  = var.region
  name                    = "academorix-ops"
  display_name            = "Academorix ops (Chatwoot, Twenty)"
  tier                    = var.redis_tier
  memory_size_gb          = var.redis_memory_gb
  redis_version           = "REDIS_7_2"
  authorized_network      = google_compute_network.ops.id
  connect_mode            = "PRIVATE_SERVICE_ACCESS"
  auth_enabled            = false
  transit_encryption_mode = var.redis_transit_encryption_mode
  deletion_protection     = var.environment == "production"
  labels                  = local.labels

  redis_configs = {
    "maxmemory-policy" = "noeviction"
  }

  persistence_config {
    persistence_mode    = "RDB"
    rdb_snapshot_period = "ONE_HOUR"
  }

  maintenance_policy {
    weekly_maintenance_window {
      day = "SUNDAY"
      start_time {
        hours   = 2
        minutes = 0
      }
    }
  }

  depends_on = [google_service_networking_connection.private_services]
}

# The instance was a single resource before lever 2 (count); nothing has been applied yet, so this only
# keeps an early state, if any, from planning a delete and a create.
moved {
  from = google_redis_instance.ops
  to   = google_redis_instance.ops[0]
}
