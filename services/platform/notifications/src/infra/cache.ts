import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";
import type { RateLimitKey } from "../../../../lib/rate-limit";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "notifications/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Heartbeats of the cron-driven runs (epoch ms of the last completed run; no tenant, no person).
 * Read by `jobsHeartbeat` for the status page's `GET /health/deep`. Expires after 30 days, so a
 * long-dead environment reads as "unknown" rather than "stale".
 */
export const heartbeats = new IntKeyspace<{ name: string }>(cluster, {
  keyPattern: "notifications/heartbeat/:name",
  defaultExpiry: expireInHours(24 * 30),
});

/**
 * Attempts of one announcement fan-out batch (ACA-2120): incremented by the subscription handler
 * so it knows its final attempt (Encore does not pass the attempt number). Ids and an offset only.
 */
export const fanoutAttempts = new IntKeyspace<{
  tenant: string;
  announcement: string;
  from: number;
}>(cluster, {
  keyPattern: "notifications/fanout-attempts/:tenant/:announcement/:from",
  defaultExpiry: expireInHours(24),
});

/**
 * Per-IP limit on the public short-link resolver `GET /go/:code` (ACA-2146), lib/rate-limit.ts.
 * Only a salted hash of the address is a key; nothing else is stored.
 */
export const goLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "notifications/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
