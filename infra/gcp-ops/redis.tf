# One Memorystore for Redis instance shared by Chatwoot (Sidekiq, Action Cable) and Twenty (BullMQ, cache),
# each on its own database index (local.redis_db). GlitchTip does not use it (it runs without Valkey;
# docs/runbooks/gcp-glitchtip.md section 3). Reached only from the ops network through the private
# services range: no public address exists.
#
# AUTH and in-transit encryption are off on purpose: an AUTH string is a secret value that Terraform would
# have to write into Secret Manager (CTO ruling 2: names only, values from Infisical), and TLS would need
# the server CA in both apps. The network is the boundary: the only clients are the ops Cloud Run services
# on academorix-ops-run.
#
# noeviction: BullMQ refuses any other policy, and Sidekiq jobs must never be evicted.

resource "google_redis_instance" "ops" {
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
  transit_encryption_mode = "DISABLED"
  deletion_protection     = true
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
