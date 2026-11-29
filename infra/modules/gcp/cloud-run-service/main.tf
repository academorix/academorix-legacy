# Cloud Run service (v2) shared by the GCP roots (infra/stacks/academorix/app and infra/stacks/figentra/ops).
# IAM is always on (invoker_iam_disabled = false). run.invoker is set authoritatively to
# var.invoker_members, plus allUsers only when the root passes public_invoker = true (an app that
# browsers or phones call with no Google identity, such as GlitchTip's ingest). A member added by hand
# shows up as drift. An empty list and public_invoker = false means nobody may call the service.
#
# Optional parts, all off by default so the scanner (gcp-app) keeps its exact shape:
#   - secret_env: environment variables read from Secret Manager (names only; the values are set
#     outside Terraform, never in a file or in state);
#   - vpc_egress: Direct VPC egress (no connector) to reach private addresses (Cloud SQL, Memorystore);
#   - cloud_sql_proxy: a Cloud SQL Auth Proxy sidecar with automatic IAM database authentication, so
#     the app connects to 127.0.0.1:5432 with its service account's database user and no password;
#   - gcs_volumes: a private bucket mounted into the app container (Cloud Storage FUSE, gen2), read and
#     written with the service account's own identity, so no storage key exists.
locals {
  invokers   = concat(var.invoker_members, var.public_invoker ? ["allUsers"] : [])
  with_proxy = var.cloud_sql_proxy != null
}

resource "google_cloud_run_v2_service" "this" {
  project              = var.project
  location             = var.region
  name                 = var.name
  ingress              = var.ingress
  invoker_iam_disabled = false
  deletion_protection  = var.deletion_protection
  labels               = var.labels

  template {
    service_account                  = var.service_account_email
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"
    timeout                          = "${var.timeout_seconds}s"
    max_instance_request_concurrency = var.concurrency
    labels                           = var.labels

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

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
      # A name only when there is a sidecar (Cloud Run needs names to order containers).
      name       = local.with_proxy ? "app" : null
      image      = var.image
      command    = var.command
      args       = var.args
      depends_on = local.with_proxy ? ["cloud-sql-proxy"] : null

      ports {
        container_port = var.port
      }

      resources {
        limits = {
          cpu    = var.cpu
          memory = var.memory
        }
        cpu_idle          = var.cpu_idle
        startup_cpu_boost = true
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

      startup_probe {
        period_seconds    = 10
        timeout_seconds   = 5
        failure_threshold = var.startup_failure_threshold
        http_get {
          path = var.health_path
        }
      }

      liveness_probe {
        period_seconds    = 30
        timeout_seconds   = 5
        failure_threshold = 3
        http_get {
          path = var.health_path
        }
      }
    }

    dynamic "containers" {
      for_each = local.with_proxy ? [var.cloud_sql_proxy] : []
      content {
        name  = "cloud-sql-proxy"
        image = containers.value.image
        # --private-ip: the instance has no public address. --auto-iam-authn: the service account's own
        # short-lived token is the database password, so no password exists anywhere.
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
          cpu_idle = var.cpu_idle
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

resource "google_cloud_run_v2_service_iam_binding" "invoker" {
  count    = length(local.invokers) > 0 ? 1 : 0
  project  = google_cloud_run_v2_service.this.project
  location = google_cloud_run_v2_service.this.location
  name     = google_cloud_run_v2_service.this.name
  role     = "roles/run.invoker"
  members  = local.invokers
}

# The binding was a single resource before public_invoker existed (the scanner's state keeps it).
moved {
  from = google_cloud_run_v2_service_iam_binding.invoker
  to   = google_cloud_run_v2_service_iam_binding.invoker[0]
}
