# What every ops app owns on the shared platform: its database and its IAM database user on the shared
# Cloud SQL instance, one private bucket, and its Secret Manager secrets (NAMES only), each readable by the
# app's own runtime account and nobody else. Used by ../glitchtip, ../chatwoot and ../twenty.
locals {
  labels = {
    app         = "academorix-${var.app}"
    environment = var.environment
    managed-by  = "terraform"
  }
  sa = "serviceAccount:${var.service_account_email}"
  # Cloud SQL names a service account's PostgreSQL user after its email without ".gserviceaccount.com".
  db_user = trimsuffix(var.service_account_email, ".gserviceaccount.com")
}

# --- database ---------------------------------------------------------------------------------------

resource "google_sql_database" "this" {
  project  = var.project
  instance = var.sql_instance
  name     = var.app
}

# No password: the app signs in with its service account through the Auth Proxy (--auto-iam-authn).
# CTO ruling 4 (27 Nov): cloudsqlsuperuser on STAGING only (fake data), where it lets the app create its
# schema and extensions with no manual step. In production the IAM user gets no role here: before anything
# serves, the owner's SQL step (docs/runbooks/gcp-infra.md section 13.6) creates the extensions and makes
# the user the owner of its own database only, and the root refuses to serve until db_ownership_done.
resource "google_sql_user" "this" {
  project        = var.project
  instance       = var.sql_instance
  name           = local.db_user
  type           = "CLOUD_IAM_SERVICE_ACCOUNT"
  database_roles = var.environment == "production" ? [] : ["cloudsqlsuperuser"]
}

# --- bucket -----------------------------------------------------------------------------------------

resource "google_storage_bucket" "this" {
  project                     = var.project
  name                        = "${var.project}-${var.app}-${var.bucket_suffix}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = local.labels

  versioning {
    enabled = true
  }

  dynamic "lifecycle_rule" {
    for_each = var.object_life_days == null ? [] : [var.object_life_days]
    content {
      condition {
        age = lifecycle_rule.value
      }
      action {
        type = "Delete"
      }
    }
  }

  lifecycle_rule {
    condition {
      days_since_noncurrent_time = var.noncurrent_days
    }
    action {
      type = "Delete"
    }
  }
}

resource "google_storage_bucket_iam_member" "runtime" {
  bucket = google_storage_bucket.this.name
  role   = "roles/storage.objectUser"
  member = local.sa
}

# --- secrets: names only ------------------------------------------------------------------------------
# No google_secret_manager_secret_version anywhere: the owner sets each value in Infisical, which syncs it
# here. Replicated in the data region only.

resource "google_secret_manager_secret" "this" {
  for_each  = toset(var.secret_ids)
  project   = var.project
  secret_id = each.value
  labels    = local.labels
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each  = merge({ for k, s in google_secret_manager_secret.this : k => s.id }, var.shared_secret_ids)
  project   = var.project
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = local.sa
}
