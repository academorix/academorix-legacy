import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "workforce/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
