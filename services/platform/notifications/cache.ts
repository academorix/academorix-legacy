import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";
import type { RateLimitKey } from "../../lib/rate-limit";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "notifications/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** `/ops/test/*` (the preview inbox + webhook replay): per-IP attempt counters (hashed keys). */
export const opsTestCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "notifications/ops-test/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
