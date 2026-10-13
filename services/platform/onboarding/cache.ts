import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

/** Replay store for this service's writes (progress records, not money: best effort is enough). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "onboarding/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
