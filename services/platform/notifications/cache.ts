import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "notifications/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** `GET /ops/outbox` (qa-outbox.ts): per-IP attempt counters (hashed keys), see lib/rate-limit.ts. */
export const opsCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "notifications/ops/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
