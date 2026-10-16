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
  keyPattern: "scheduling/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** `GET /feeds/:feedId/:file` fetches per feed and misses per address (hashed keys), feeds.ts. */
export const feedCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "scheduling/feed/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
