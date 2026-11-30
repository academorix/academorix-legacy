// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { runDeliveries, runDigests } from "../modules/notifications/actions/api.action";
import { notificationsHeartbeat } from "../modules/notifications/actions/betterstack-heartbeat.action";
import { runWorkflows, sweepBackgroundJobs } from "../modules/notifications/actions/jobs.action";
import { runWhatsAppTemplateSync } from "../modules/whatsapp/actions/whatsapp-templates.action";

export const _deliveries = new CronJob("notifications-deliveries", {
  title:
    "Send due / deferred notifications, retry failed deliveries, release scheduled announcements",
  every: "1m",
  endpoint: runDeliveries,
});

export const _digests = new CronJob("notifications-digests", {
  title: "Send daily digests at each recipient's digest time",
  every: "15m",
  endpoint: runDigests,
});

export const _betterStackHeartbeat = new CronJob("notifications-betterstack-heartbeat", {
  title: "Better Stack heartbeat: ping when deliveries are flowing (nothing stuck over 10 minutes)",
  every: "5m",
  endpoint: notificationsHeartbeat,
});

export const _backgroundJobs = new CronJob("notifications-background-jobs", {
  title: "Background jobs: resume a queued import / export whose worker stopped, or fail it",
  every: "1m",
  endpoint: sweepBackgroundJobs,
});

export const _workflows = new CronJob("notifications-workflows", {
  title: "Run due workflow steps: WhatsApp receipt timeouts, SMS / email fallback, retries",
  every: "1m",
  endpoint: runWorkflows,
});

export const _whatsappTemplateSync = new CronJob("notifications-whatsapp-templates", {
  title: "Sync WhatsApp template approval status from Meta",
  every: "1h",
  endpoint: runWhatsAppTemplateSync,
});
