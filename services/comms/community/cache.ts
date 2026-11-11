import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "community/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Per-member write counters (posts, comments, reactions, reports), see `rate.ts`. The key is a
 * salted hash of tenant + user (lib/rate-limit.ts); no id is stored in the cache.
 */
export const writeCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "community/rate/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
