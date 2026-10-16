import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Operator writes, deduped 24h per (operator, operation, key). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "config/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Bootstrap requests (all, and hinted) per address per minute (hashed keys), see hints.ts. */
export const hintCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "config/hint/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(2),
});
