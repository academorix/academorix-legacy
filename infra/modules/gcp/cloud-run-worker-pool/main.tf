# Cloud Run worker pool (v2) shared by the GCP roots: a background process with no HTTP endpoint and no
# requests to scale on (Chatwoot's Sidekiq, ACA-2119; Twenty's worker, ACA-2122). A worker pool has no
# URL and no invoker role: nothing can call it, it only reaches out (Redis, Cloud SQL, mail).
#
# The instance count is fixed (scaling_mode MANUAL): there is no request signal to scale a queue worker
# on, so the count is the floor and the ceiling at once and never drops to zero. CPU is always allocated
# in a worker pool.
#
# The same optional parts as ../cloud-run-service, off by default:
#   - secret_env: environment variables read from Secret Manager (names only; values set outside Terraform);
#   - vpc_egress: Direct VPC egress to reach private addresses (Cloud SQL, Memorystore);
#   - cloud_sql_proxy: a Cloud SQL Auth Proxy sidecar with automatic IAM database authentication on
#     127.0.0.1:5432 (no password anywhere);
#   - gcs_volumes: private buckets mounted with Cloud Storage FUSE, used with the service account's identity.
locals {
  with_proxy = var.cloud_sql_proxy != null
}

resource "google_cloud_run_v2_worker_pool" "this" {
  project             = var.project
  location            = var.region
  name                = var.name
  deletion_protection = var.deletion_protection
  labels              = var.labels

  scaling {
    scaling_mode          = "MANUAL"
    manual_instance_count = var.instance_count
  }

  template {
    service_account = var.service_account_email
    labels          = var.labels

    dynamic "vpc_access" {
      for_each = var.vpc_egress == null ? [] : [var.vpc_egress]
      content {
        egress = vpc_access.value.egress
        network_interfaces {
          network    = vpc_access.value.network
          subnetwork = vpc_access.value.subnetwork
        }
      }
    }

    dynamic "volumes" {
      for_each = var.gcs_volumes
      content {
        name = volumes.key
        gcs {
          bucket        = volumes.value.bucket
          read_only     = volumes.value.read_only
          mount_options = volumes.value.mount_options
        }
      }
    }

    containers {
      name       = local.with_proxy ? "app" : null
      image      = var.image
      command    = var.command
      args       = var.args
      depends_on = local.with_proxy ? ["cloud-sql-proxy"] : null

      resources {
        limits = {
          cpu    = var.cpu
          memory = var.memory
        }
      }

      dynamic "env" {
        for_each = var.env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value.secret
              version = env.value.version
            }
          }
        }
      }

      dynamic "volume_mounts" {
        for_each = var.gcs_volumes
        content {
          name       = volume_mounts.key
          mount_path = volume_mounts.value.mount_path
        }
      }
    }

    dynamic "containers" {
      for_each = local.with_proxy ? [var.cloud_sql_proxy] : []
      content {
        name  = "cloud-sql-proxy"
        image = containers.value.image
        # The same sign-in as ../cloud-run-service: private IP, the service account's short-lived token as
        # the database password, so no password exists anywhere.
        args = [
          "--private-ip",
          "--auto-iam-authn",
          "--structured-logs",
          "--address=127.0.0.1",
          "--port=5432",
          "--health-check",
          "--http-address=0.0.0.0",
          "--http-port=9801",
          "--max-sigterm-delay=10s",
          containers.value.instance_connection_name,
        ]

        resources {
          limits = {
            cpu    = containers.value.cpu
            memory = containers.value.memory
          }
        }

        startup_probe {
          period_seconds    = 2
          timeout_seconds   = 1
          failure_threshold = 30
          http_get {
            path = "/startup"
            port = 9801
          }
        }

        liveness_probe {
          period_seconds    = 30
          timeout_seconds   = 5
          failure_threshold = 3
          http_get {
            path = "/liveness"
            port = 9801
          }
        }
      }
    }
  }
}
