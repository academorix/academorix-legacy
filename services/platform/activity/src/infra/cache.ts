import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "activity/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
