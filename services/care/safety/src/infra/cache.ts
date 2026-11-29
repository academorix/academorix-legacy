import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";

/**
 * Safety service idempotency store. Short-lived (operations on safety data should
 * not retry automatically—most are decision points with side effects).
 */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "safety/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
