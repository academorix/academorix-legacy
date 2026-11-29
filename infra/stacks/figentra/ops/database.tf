# One Cloud SQL for PostgreSQL instance shared by the ops apps (CTO ruling 2): a database and a database
# user per app, created in each app's module (../../../modules/gcp/app-base). Private address only, TLS required, backups and
# point-in-time recovery kept in the data region, deletion protection at both levels.
#
# No passwords: cloudsql.iam_authentication is on and every app connects as its own service account
# through the Cloud SQL Auth Proxy sidecar (--auto-iam-authn), so no database password is generated,
# stored in state or kept in Secret Manager.

resource "google_sql_database_instance" "ops" {
  project             = var.project
  region              = var.region
  name                = "figentra-ops"
  database_version    = "POSTGRES_16"
  deletion_protection = true

  settings {
    tier              = var.db_tier
    edition           = "ENTERPRISE"
    availability_type = var.db_high_availability ? "REGIONAL" : "ZONAL"
    disk_autoresize   = true
    # the instance refuses a delete from the console too, not only a terraform destroy
    deletion_protection_enabled = true
    user_labels                 = local.labels

    database_flags {
      name  = "cloudsql.iam_authentication"
      value = "on"
    }

    ip_configuration {
      ipv4_enabled    = false
      private_network = google_compute_network.ops.id
      ssl_mode        = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      location                       = var.region # backups stay in the data region
      transaction_log_retention_days = 7
      backup_retention_settings {
        retained_backups = 14
        retention_unit   = "COUNT"
      }
    }

    maintenance_window {
      day  = 7
      hour = 2
    }
  }

  depends_on = [google_service_networking_connection.private_services]
}
