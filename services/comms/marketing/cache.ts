import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for this service's writes (24 h per tenant). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "marketing/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Per-tenant send limits (campaign sends, test sends, public unsubscribe), lib/rate-limit.ts. */
export const sendLimits = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "marketing/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
