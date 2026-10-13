import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

/**
 * Idempotency keyspace for structure writes (24h deduplication per tenant).
 */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "structure/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
