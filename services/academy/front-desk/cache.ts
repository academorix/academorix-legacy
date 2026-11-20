import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "frontdesk/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Fixed-window counters for the check-in station's name lookup (per signed-in session). */
export const stationLookups = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "frontdesk/station-lookup/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
