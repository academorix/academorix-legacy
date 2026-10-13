import { CronJob } from "encore.dev/cron";

import { expirySweep } from "./internal";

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
