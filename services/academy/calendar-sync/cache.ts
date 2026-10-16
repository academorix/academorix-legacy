import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "calendar-sync/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Public OAuth callback counters (hashed client address, see lib/rate-limit.ts). */
export const publicLimits = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "calendar-sync/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
