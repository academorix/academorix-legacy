# GlitchTip on Google Cloud: one Cloud Run service (web + worker in one process, SERVER_ROLE=all_in_one,
# like the lean AWS task), Cloud SQL for PostgreSQL on a PRIVATE address, one private bucket for
# attachments and Secret Manager for the two generated secrets. Everything in the environment's own
# project and region (Doha for production): error reports carry no personal data by the ADR 0008 rules,
# but nothing leaves the region anyway.
#
# Not reused: infra/gcp-modules/cloud-run-service forbids public callers (its validation rejects allUsers)
# because the scanner is private. GlitchTip must take events from browsers and phones, so this module
# declares its own service and keeps the public grant behind var.public_ingestion (a CTO decision).
locals {
  labels = {
    app         = "academorix-glitchtip"
    environment = var.environment
    managed-by  = "terraform"
  }
  sa = "serviceAccount:${var.service_account_email}"
}

# --- network: Direct VPC egress for Cloud Run, private services access for Cloud SQL -------------------

resource "google_compute_network" "ops" {
  project                 = var.project
  name                    = "academorix-ops"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "glitchtip" {
  project                  = var.project
  region                   = var.region
  name                     = "academorix-glitchtip"
  network                  = google_compute_network.ops.id
  ip_cidr_range            = "10.30.0.0/26"
  private_ip_google_access = true
}

resource "google_compute_global_address" "private_services" {
  project       = var.project
  name          = "academorix-ops-private-services"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 20
  network       = google_compute_network.ops.id
}

resource "google_service_networking_connection" "private_services" {
  network                 = google_compute_network.ops.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_services.name]
}

# --- database ---------------------------------------------------------------------------------------

resource "random_password" "db" {
  length  = 32
  special = false # lands in a URL
}

resource "google_sql_database_instance" "glitchtip" {
  project             = var.project
  region              = var.region
  name                = "academorix-glitchtip"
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

resource "google_sql_database" "glitchtip" {
  project  = var.project
  instance = google_sql_database_instance.glitchtip.name
  name     = "glitchtip"
}

resource "google_sql_user" "glitchtip" {
  project  = var.project
  instance = google_sql_database_instance.glitchtip.name
  name     = "glitchtip"
  password = random_password.db.result
}

# --- attachments bucket ---------------------------------------------------------------------------

resource "google_storage_bucket" "attachments" {
  project                     = var.project
  name                        = "${var.project}-glitchtip-attachments"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = local.labels

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      age = var.event_life_days
    }
    action {
      type = "Delete"
    }
  }
  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 7
    }
    action {
      type = "Delete"
    }
  }
}

resource "google_storage_bucket_iam_member" "runtime_writes_attachments" {
  bucket = google_storage_bucket.attachments.name
  role   = "roles/storage.objectUser"
  member = local.sa
}

# --- secrets (generated here, read by the runtime account only) --------------------------------------

resource "random_password" "secret_key" {
  length  = 64
  special = false
}

resource "google_secret_manager_secret" "secret_key" {
  project   = var.project
  secret_id = "glitchtip-secret-key"
  labels    = local.labels
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_version" "secret_key" {
  secret      = google_secret_manager_secret.secret_key.id
  secret_data = random_password.secret_key.result
}

resource "google_secret_manager_secret" "database_url" {
  project   = var.project
  secret_id = "glitchtip-database-url"
  labels    = local.labels
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = "postgres://${google_sql_user.glitchtip.name}:${random_password.db.result}@${google_sql_database_instance.glitchtip.private_ip_address}:5432/${google_sql_database.glitchtip.name}?sslmode=require"
}

resource "google_secret_manager_secret_iam_member" "runtime_reads" {
  for_each  = { secret_key = google_secret_manager_secret.secret_key.id, database_url = google_secret_manager_secret.database_url.id }
  project   = var.project
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = local.sa
}

# --- the service --------------------------------------------------------------------------------------

resource "google_cloud_run_v2_service" "glitchtip" {
  project              = var.project
  location             = var.region
  name                 = "academorix-glitchtip"
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = false
  deletion_protection  = true
  labels               = local.labels

  template {
    service_account                  = var.service_account_email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"
    timeout                          = "60s"
    max_instance_request_concurrency = 40
    labels                           = local.labels

    # One instance only: all_in_one runs the periodic jobs inside the web process, so a second
    # instance would run them twice (the AWS stack runs one task for the same reason).
    scaling {
      min_instance_count = 1
      max_instance_count = 1
    }

    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"
      network_interfaces {
        network    = google_compute_network.ops.id
        subnetwork = google_compute_subnetwork.glitchtip.id
      }
    }

    containers {
      image = var.image

      ports {
        container_port = 8000
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        cpu_idle          = false # the worker runs between requests
        startup_cpu_boost = true
      }

      env {
        name  = "PORT"
        value = "8000"
      }
      env {
        name  = "SERVER_ROLE"
        value = "all_in_one"
      }
      env {
        name  = "GLITCHTIP_DOMAIN"
        value = var.public_url
      }
      env {
        name  = "DEFAULT_FROM_EMAIL"
        value = "Academorix Errors <errors@academorix.com>"
      }
      env {
        name  = "ENABLE_USER_REGISTRATION"
        value = "false"
      }
      env {
        name  = "ENABLE_ORGANIZATION_CREATION"
        value = "false"
      }
      env {
        name  = "GLITCHTIP_MAX_EVENT_LIFE_DAYS"
        value = tostring(var.event_life_days)
      }
      env {
        name  = "GS_BUCKET_NAME"
        value = google_storage_bucket.attachments.name
      }
      env {
        name = "SECRET_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secret_key.secret_id
            version = google_secret_manager_secret_version.secret_key.version
          }
        }
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.database_url.secret_id
            version = google_secret_manager_secret_version.database_url.version
          }
        }
      }

      startup_probe {
        period_seconds    = 10
        timeout_seconds   = 5
        failure_threshold = 24 # 24 x 10 s = 240 s, the most Cloud Run accepts for a startup probe; migrations run at first start
        http_get {
          path = "/_health/"
        }
      }

      liveness_probe {
        period_seconds    = 30
        timeout_seconds   = 5
        failure_threshold = 3
        http_get {
          path = "/_health/"
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_iam_member.runtime_reads,
    google_storage_bucket_iam_member.runtime_writes_attachments,
    google_sql_user.glitchtip,
  ]
}

# Public calls only when the CTO has decided it (var.public_ingestion). Otherwise nobody may call the service.
resource "google_cloud_run_v2_service_iam_member" "public_ingestion" {
  count    = var.public_ingestion ? 1 : 0
  project  = google_cloud_run_v2_service.glitchtip.project
  location = google_cloud_run_v2_service.glitchtip.location
  name     = google_cloud_run_v2_service.glitchtip.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}
