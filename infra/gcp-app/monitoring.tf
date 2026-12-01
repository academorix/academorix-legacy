# Safeguarding routing backlog (ACA-2933, promotion #7 r2): a Cloud Monitoring alert policy on the
# safety-dsl-rota Pub/Sub subscription's oldest_unacked_message_age, the true backlog the app cannot
# see (a message Pub/Sub has not handed over yet never reaches the app's own monitor). It notifies
# Better Stack's Google Monitoring integration through a notification channel found by its display
# name (var.betterstack_alert_channel); the channel and its token-bearing URL are made by a person,
# never here. With the variable empty (the default) nothing is created, so this file plans nothing
# until the channel exists. Plan only for now: the CTO applies once the projects' billing is back.
# Runbook: apps/academorix/docs/src/internal/runbooks/incident.md §5b.
#
# safety-dsl-rota (iam grant-changed → the Designated Safeguarding Lead rota) retries a failing
# message for about an hour (services/care/safety/src/modules/read_model/listeners/wiring.listener.ts: 10 s doubling to 5 min, 16 retries),
# so a stuck grant change keeps the oldest unacknowledged age rising past the threshold well before
# it dead-letters. The alert carries the subscription and an age only: no academy, person or case.

data "google_monitoring_notification_channel" "betterstack" {
  count        = var.betterstack_alert_channel == "" ? 0 : 1
  display_name = var.betterstack_alert_channel
}

resource "google_monitoring_alert_policy" "dsl_rota_backlog" {
  count        = var.betterstack_alert_channel == "" ? 0 : 1
  display_name = "Academorix safeguarding routing backlog (${var.environment})"
  combiner     = "OR"
  severity     = "CRITICAL"

  conditions {
    display_name = "safety-dsl-rota: oldest unacknowledged grant change older than ${var.dsl_rota_backlog_threshold_seconds} s"
    condition_threshold {
      # Encore names the GCP subscription after the Encore one; match it by its name, not its
      # generated suffix.
      filter          = "resource.type = \"pubsub_subscription\" AND metric.type = \"pubsub.googleapis.com/subscription/oldest_unacked_message_age\" AND resource.label.subscription_id = monitoring.regex.full_match(\".*safety-dsl-rota.*\")"
      comparison      = "COMPARISON_GT"
      threshold_value = var.dsl_rota_backlog_threshold_seconds
      duration        = "60s"
      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }
      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  notification_channels = [data.google_monitoring_notification_channel.betterstack[0].name]

  documentation {
    mime_type = "text/markdown"
    content   = "Safeguarding routing delayed: a grant change on safety-dsl-rota has waited longer than its limit, so the Designated Safeguarding Lead rota may be out of date. Follow apps/academorix/docs/src/internal/runbooks/incident.md section 5b (check the DSL rota first). This alert carries no academy, person or case."
  }

  user_labels = {
    issue   = "aca-2933"
    service = "safety"
  }
}
