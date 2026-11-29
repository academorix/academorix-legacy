// Academorix file contract:
// Purpose: Declares the support-grant-expiry cron job that calls the expiry sweep every five minutes.
// Boundary: what support-grant-expiry.listener declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { CronJob } from "encore.dev/cron";

import { apiKeyRequestRetention } from "../../../../api-key-requests";
import { expirySweep } from "../actions/internal.action";
import { opsBootstrap } from "../actions/ops-bootstrap.action";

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
