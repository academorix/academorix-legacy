import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "development/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** `GET /public/shares/:token` misses per address (hashed keys), see api-shares.ts. */
export const publicShareMisses = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "development/share-miss/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
