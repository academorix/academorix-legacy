import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for the settings write (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "ai/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Fixed-window counters for model calls (per user per minute, per tenant per hour). */
export const callCounter = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "ai/rl/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(70),
});
