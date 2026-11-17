import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

/**
 * Heartbeats of the cron-driven runs (epoch ms of the last completed run; no tenant, no person).
 * Read by `jobsHeartbeat` for the status page's `GET /health/deep`. Expires after 30 days, so a
 * long-dead environment reads as "unknown" rather than "stale". It lives here and not in cache.ts
 * because cache.ts is generated and holds the idempotency keyspace only.
 */
export const heartbeats = new IntKeyspace<{ name: string }>(cluster, {
  keyPattern: "notifications/heartbeat/:name",
  defaultExpiry: expireInHours(24 * 30),
});
