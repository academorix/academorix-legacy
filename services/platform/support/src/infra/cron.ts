// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { expirySweep } from "../modules/support_access/actions/internal.action";
import { opsBootstrap } from "../modules/support_access/actions/ops-bootstrap.action";
import { apiKeyRequestRetention } from "../modules/support/actions/api-key-requests.action";
import { sampleHealth } from "../modules/support/actions/health-history.action";

export const _healthSample = new CronJob("support-health-sample", {
  title: "Keep an hourly sample of the platform health counts for the ops dashboard",
  every: "1h",
  endpoint: sampleHealth,
});

/**
 * Expire Support Grants whose time is up: status → expired, sessions ended, grantor notified,
 * audited. Requests are refused at expiry regardless (the authHandler checks the grant on every
 * request); the sweep makes the status, the notice and the record catch up.
 */
export const _supportGrantExpiry = new CronJob("support-grant-expiry", {
  title: "Expire support access grants, end their sessions and notify the grantor",
  every: "5m",
  endpoint: expirySweep,
});

/**
 * The first Ops operators (ACA-2142): a no-op unless the OpsBootstrapOperators secret is set, the roster is empty and has
 * never been used; it applies once, as soon as the named people have verified accounts.
 */
export const _opsBootstrap = new CronJob("ops-bootstrap", {
  title:
    "Add the first Ops operators from the OpsBootstrapOperators secret (once, on an empty roster)",
  every: "10m",
  endpoint: opsBootstrap,
});

/** The developer API's request log is kept 90 days (ACA-949). */
export const _apiKeyRequestRetention = new CronJob("support-api-request-log-retention", {
  title: "Drop API key request log rows older than 90 days",
  schedule: "35 3 * * *",
  endpoint: apiKeyRequestRetention,
});
