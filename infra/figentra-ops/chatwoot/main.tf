# Chatwoot (ACA-2119) on the shared ops platform, CTO ruling 3 (27 Nov):
#
#   web        Cloud Run service figentra-chatwoot (infra/gcp-modules/cloud-run-service): Rails + Action Cable,
#              runs db:chatwoot_prepare before it serves, at least one instance;
#   worker     Cloud Run worker pool figentra-chatwoot-worker (infra/gcp-modules/cloud-run-worker-pool):
#              Sidekiq, always one instance (min instances 1), no URL, nobody can call it;
#   retention  Cloud Run job figentra-chatwoot-retention, started daily by Cloud Scheduler: deletes what
#              privacy policy v1.0 section 11 says we no longer keep (see local.retention_script).
#
# All three exist only when var.serve is true (the owner's cost yes for Chatwoot, its secret values set in
# Infisical, and the public-access decision made: var.public_access).
#
# Data: its database on the shared Cloud SQL instance (IAM sign-in through the Auth Proxy sidecar, no
# password), Redis database index 1 on the shared Memorystore, and one private bucket mounted at
# /app/storage with Cloud Storage FUSE for Active Storage (ACTIVE_STORAGE_SERVICE=local). Chatwoot's own
# Google Cloud Storage service needs a service-account key (GCS_CREDENTIALS, no IAM option in its
# config/storage.yml at v4.19.1); the mount uses the runtime account's own identity, so no key exists.
#
# Settings (ruling 3), the same for web, worker and the retention job:
#   - telemetry off: DISABLE_TELEMETRY (no instance metrics, no events to the Chatwoot hub);
#   - hub push off: ENABLE_PUSH_RELAY_SERVER=false (no push relayed through Chatwoot's servers);
#   - mail through Resend SMTP only (smtp.resend.com:587, STARTTLS, the shared ops-resend-smtp-key);
#   - sign-up closed: ENABLE_ACCOUNT_SIGNUP=false (also Chatwoot's installation default);
#   - two-step sign-in required for every agent (CTO ruling 1, 27 Nov): Chatwoot's MFA needs the three
#     Active Record encryption keys (secret names only); Chatwoot cannot force it, so each agent turns it
#     on at onboarding and the daily job logs how many have not (apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md section 3);
#   - Arabic and English: English is the default for pages before sign-in; Arabic per account and agent;
#   - support.chat.provider stays `none` (ADR 0055): nothing here changes the platform setting.

module "base" {
  source = "../app-base"

  project               = var.project
  region                = var.region
  environment           = var.environment
  app                   = "chatwoot"
  service_account_email = var.service_account_email
  sql_instance          = var.cloud_sql.instance
  bucket_suffix         = "storage"
  # No age-based deletion on the bucket: an attachment goes when its conversation is deleted (the retention
  # job, then Sidekiq purges the file); a deleted or replaced object's old version goes after 7 days.
  secret_ids = [
    "chatwoot-secret-key-base",
    "chatwoot-hmac-token",
    "chatwoot-ar-encryption-primary-key",
    "chatwoot-ar-encryption-deterministic-key",
    "chatwoot-ar-encryption-key-derivation-salt"
  ]
  shared_secret_ids = { smtp = var.smtp_secret_id }
}

locals {
  labels = {
    app         = "figentra-chatwoot"
    environment = var.environment
    managed-by  = "terraform"
  }

  env = {
    RAILS_ENV           = "production"
    NODE_ENV            = "production"
    INSTALLATION_ENV    = "docker"
    RAILS_LOG_TO_STDOUT = "true"
    LOG_LEVEL           = "info"
    FRONTEND_URL        = var.public_url
    # Cloud Run ends TLS and sends X-Forwarded-Proto https: Rails redirects plain http and marks cookies secure.
    FORCE_SSL = "true"

    ENABLE_ACCOUNT_SIGNUP    = "false"
    DISABLE_TELEMETRY        = "true"
    ENABLE_PUSH_RELAY_SERVER = "false"
    # Rate limits on sign-in, password reset and the super-admin login (per IP and per email).
    ENABLE_RACK_ATTACK = "true"
    DEFAULT_LOCALE     = "en"

    # The Auth Proxy sidecar on 127.0.0.1 signs in as the service account's IAM database user: no password.
    POSTGRES_HOST     = "127.0.0.1"
    POSTGRES_PORT     = "5432"
    POSTGRES_DATABASE = module.base.database
    POSTGRES_USERNAME = module.base.database_user
    REDIS_URL         = var.redis_url

    RAILS_MAX_THREADS   = "5"
    SIDEKIQ_CONCURRENCY = "10"

    # Figentra Desk's own mail (agent notifications, password resets). Each product's inbox has its own
    # sender (Academorix Support's is set on its inbox). Needs figentra.com verified in the Resend account
    # whose key is ops-resend-smtp-key (apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md section 7).
    MAILER_SENDER_EMAIL       = "Figentra Desk <desk@figentra.com>"
    SMTP_DOMAIN               = "figentra.com"
    SMTP_ADDRESS              = "smtp.resend.com"
    SMTP_PORT                 = "587"
    SMTP_USERNAME             = "resend"
    SMTP_AUTHENTICATION       = "login"
    SMTP_ENABLE_STARTTLS_AUTO = "true"

    # Active Storage on the bucket mounted at /app/storage (Rails.root/storage).
    ACTIVE_STORAGE_SERVICE = "local"
  }

  secret_env = {
    SECRET_KEY_BASE                              = { secret = module.base.secrets["chatwoot-secret-key-base"] }
    SMTP_PASSWORD                                = { secret = var.smtp_secret_id }
    ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY         = { secret = module.base.secrets["chatwoot-ar-encryption-primary-key"] }
    ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY   = { secret = module.base.secrets["chatwoot-ar-encryption-deterministic-key"] }
    ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT = { secret = module.base.secrets["chatwoot-ar-encryption-key-derivation-salt"] }
  }

  storage = {
    storage = {
      bucket     = module.base.bucket
      mount_path = "/app/storage"
      # Objects restored from a backup copy carry no folder placeholders; implicit-dirs still lists them.
      mount_options = ["implicit-dirs"]
    }
  }

  cloud_sql_proxy = {
    image                    = var.cloud_sql.proxy_image
    instance_connection_name = var.cloud_sql.instance_connection_name
    cpu                      = var.cloud_sql.proxy_cpu
    memory                   = var.cloud_sql.proxy_memory
  }

  # Production only (owner decision 27 Nov: no staging ops infra): the running services keep deletion
  # protection, so turning an app off first needs a reviewed change to this line. The data (module.base)
  # never depends on serve.
  deletion_protection = true

  # The image's entrypoint waits for the database (pg_isready on POSTGRES_HOST) before it runs anything.
  entrypoint = ["docker/entrypoints/rails.sh"]

  # Redis over TLS (CTO ruling 3, 27 Nov; production): REDIS_URL is rediss://, and every Redis client in
  # Chatwoot v4.19.1 (lib/redis/config.rb, config/cable.yml) verifies the peer (REDIS_OPENSSL_VERIFY_MODE is
  # never set to none) against OpenSSL's default store. That store reads SSL_CERT_FILE, so a small shim
  # copies the image's system bundle (mail and webhooks still need it), adds the instance's CA from
  # REDIS_CA_PEM (public, not a secret) and runs the image's entrypoint. Without TLS nothing changes.
  redis_tls_env = var.redis_ca_pem == "" ? {} : { REDIS_CA_PEM = var.redis_ca_pem }
  run_env       = merge(local.env, local.redis_tls_env)
  redis_tls_shim = join("\n", [
    "bundle=''",
    "for f in /etc/ssl/cert.pem /etc/ssl/certs/ca-certificates.crt; do if [ -s \"$f\" ]; then bundle=\"$f\"; break; fi; done",
    "if [ -z \"$bundle\" ]; then echo 'redis-tls: no system CA bundle in the image' >&2; exit 1; fi",
    "cat \"$bundle\" > /tmp/ca-with-redis.pem || exit 1",
    "printf '%s\\n' \"$REDIS_CA_PEM\" >> /tmp/ca-with-redis.pem || exit 1",
    "export SSL_CERT_FILE=/tmp/ca-with-redis.pem",
    "exec \"$@\"",
  ])
  command = var.redis_ca_pem == "" ? local.entrypoint : concat(["sh", "-c", local.redis_tls_shim, "redis-tls"], local.entrypoint)

  # Retention (CTO ruling 6): the period is the root setting chatwoot_retention_days (730 today), from
  # privacy policy v1.0 section 11 "demo and contact requests: up to 24 months after our last contact";
  # section 3 lists support data as messages, call notes and attachments, and no clause names support
  # conversations, so the owner and counsel confirm it (apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md section 5). The
  # root's validation holds the ceiling. A conversation whose last activity is older than the setting is
  # deleted with its messages and attachments; a contact with no conversation left and no activity for as
  # long goes too. Destroying runs Chatwoot's own callbacks, so attachments are purged by Sidekiq.
  retention_script = <<-RUBY
    days = Integer(ENV.fetch("RETENTION_DAYS"))
    raise "RETENTION_DAYS must be at least 30" unless days >= 30
    cutoff = days.days.ago
    conversations = 0
    Conversation.where("COALESCE(conversations.last_activity_at, conversations.updated_at) < ?", cutoff)
                .find_each(batch_size: 100) { |c| c.destroy!; conversations += 1 }
    contacts = 0
    Contact.where("COALESCE(contacts.last_activity_at, contacts.updated_at) < ?", cutoff)
           .where.not(id: Conversation.where.not(contact_id: nil).select(:contact_id))
           .find_each(batch_size: 100) { |c| c.destroy!; contacts += 1 }
    puts({ job: "chatwoot-retention", days: days, cutoff: cutoff.utc.iso8601,
           conversations_deleted: conversations, contacts_deleted: contacts }.to_json)
    # Access check (CTO ruling 1): sign-up stays closed and every agent and super admin has two-step
    # sign-in on. Chatwoot v4.19.1 cannot force two-step, so this daily line is the check
    # (apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md section 3). Counts only, never a name or an email.
    begin
      people = User.where(id: AccountUser.select(:user_id)).or(User.where(type: "SuperAdmin"))
      puts({ job: "chatwoot-access-check",
             account_signup: GlobalConfigService.load("ENABLE_ACCOUNT_SIGNUP", "false").to_s,
             users: people.count,
             without_two_step: people.where(otp_required_for_login: false).count }.to_json)
    rescue StandardError => e
      puts({ job: "chatwoot-access-check", error: e.class.name }.to_json)
    end
  RUBY
}

# --- web ----------------------------------------------------------------------------------------------

module "web" {
  source = "../../gcp-modules/cloud-run-service"
  count  = var.serve ? 1 : 0

  project               = var.project
  region                = var.region
  name                  = "figentra-chatwoot"
  image                 = var.image
  service_account_email = var.service_account_email
  deletion_protection   = local.deletion_protection
  ingress               = var.ingress # LB only (CTO 27 Nov): *.run.app closed, the root refuses anything else while serving
  invoker_members       = []
  # Agents sign in from browsers with no Google identity, so a usable Chatwoot is public; Chatwoot's own
  # sign-in (two-step, sign-up closed) is then the gate. A CTO decision with no default (the root refuses
  # to serve without it): apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md section 2.
  public_invoker = var.public_access == true

  command = local.command
  args    = ["sh", "-c", "bundle exec rails db:chatwoot_prepare && exec bundle exec rails s -p 3000 -b 0.0.0.0"]

  # One instance always warm (a Rails cold start is slow for an agent), a second under load. Several
  # instances are safe: sessions and Action Cable live in Redis, files in the bucket.
  min_instances = 1
  max_instances = 2
  concurrency   = 80
  cpu           = "1"
  memory        = "2Gi"
  # An open Action Cable websocket is a request, so CPU is allocated while agents are connected.
  cpu_idle        = true
  timeout_seconds = 3600 # websockets live as long as a request may
  port            = 3000
  health_path     = "/api"
  # 24 x 10 s = 240 s, Cloud Run's ceiling: the first start loads the schema (db:chatwoot_prepare).
  startup_failure_threshold = 24

  vpc_egress      = var.vpc_egress
  cloud_sql_proxy = local.cloud_sql_proxy
  gcs_volumes     = local.storage

  env        = local.run_env
  secret_env = local.secret_env
  labels     = local.labels

  depends_on = [module.base]
}

# --- worker (Sidekiq) -----------------------------------------------------------------------------------

module "worker" {
  source = "../../gcp-modules/cloud-run-worker-pool"
  count  = var.serve ? 1 : 0

  project               = var.project
  region                = var.region
  name                  = "figentra-chatwoot-worker"
  image                 = var.image
  service_account_email = var.service_account_email
  deletion_protection   = local.deletion_protection

  # Min instances 1 (ruling 3): mail, notifications, file purges and Chatwoot's scheduled jobs run here.
  instance_count = 1
  command        = local.command
  args           = ["bundle", "exec", "sidekiq", "-C", "config/sidekiq.yml"]
  cpu            = "1"
  memory         = "2Gi"

  vpc_egress      = var.vpc_egress
  cloud_sql_proxy = local.cloud_sql_proxy
  gcs_volumes     = local.storage

  env        = local.run_env
  secret_env = local.secret_env
  labels     = local.labels

  depends_on = [module.base, module.web]
}

# --- retention (privacy policy v1.0) ------------------------------------------------------------------

resource "google_cloud_run_v2_job" "retention" {
  count               = var.serve ? 1 : 0
  project             = var.project
  location            = var.region
  name                = "figentra-chatwoot-retention"
  deletion_protection = local.deletion_protection
  labels              = local.labels

  template {
    labels      = local.labels
    task_count  = 1
    parallelism = 1

    template {
      service_account       = var.service_account_email
      execution_environment = "EXECUTION_ENVIRONMENT_GEN2"
      timeout               = "3600s"
      max_retries           = 1

      vpc_access {
        egress = var.vpc_egress.egress
        network_interfaces {
          network    = var.vpc_egress.network
          subnetwork = var.vpc_egress.subnetwork
        }
      }

      volumes {
        name = "storage"
        gcs {
          bucket        = module.base.bucket
          mount_options = ["implicit-dirs"]
        }
      }

      containers {
        name       = "app"
        image      = var.image
        depends_on = ["cloud-sql-proxy"]
        command    = local.command
        # When the runner ends, it stops the proxy (quitquitquit) so the task can finish, and keeps the
        # runner's exit code.
        args = [
          "sh",
          "-c",
          "bundle exec rails runner \"$RETENTION_SCRIPT\"; rc=$?; wget -q -O /dev/null --post-data='' http://127.0.0.1:9091/quitquitquit || true; exit $rc",
        ]

        resources {
          limits = {
            cpu    = "1"
            memory = "2Gi"
          }
        }

        dynamic "env" {
          for_each = merge(local.run_env, {
            RETENTION_DAYS   = tostring(var.retention_days)
            RETENTION_SCRIPT = local.retention_script
          })
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = local.secret_env
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value.secret
                version = "latest"
              }
            }
          }
        }

        volume_mounts {
          name       = "storage"
          mount_path = "/app/storage"
        }
      }

      containers {
        name  = "cloud-sql-proxy"
        image = var.cloud_sql.proxy_image
        args = [
          "--private-ip",
          "--auto-iam-authn",
          "--structured-logs",
          "--address=127.0.0.1",
          "--port=5432",
          "--health-check",
          "--http-address=0.0.0.0",
          "--http-port=9801",
          "--quitquitquit",
          "--admin-port=9091",
          var.cloud_sql.instance_connection_name,
        ]

        resources {
          limits = {
            cpu    = var.cloud_sql.proxy_cpu
            memory = var.cloud_sql.proxy_memory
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
      }
    }
  }

  depends_on = [module.base, module.web]
}

# Cloud Scheduler starts the job with the runtime account's own token: that account may run this job and
# nothing else in Cloud Run.
resource "google_cloud_run_v2_job_iam_member" "retention_runner" {
  count    = var.serve ? 1 : 0
  project  = var.project
  location = var.region
  name     = google_cloud_run_v2_job.retention[0].name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${var.service_account_email}"
}

resource "google_cloud_scheduler_job" "retention" {
  count       = var.serve ? 1 : 0
  project     = var.project
  region      = var.region
  name        = "figentra-chatwoot-retention"
  description = "Daily: delete Chatwoot conversations and contacts past privacy policy v1.0 retention (ACA-2119)."
  schedule    = "30 3 * * *"
  time_zone   = "Asia/Dubai"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project}/locations/${var.region}/jobs/${google_cloud_run_v2_job.retention[0].name}:run"
    oauth_token {
      service_account_email = var.service_account_email
      scope                 = "https://www.googleapis.com/auth/cloud-platform"
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.retention_runner]
}
