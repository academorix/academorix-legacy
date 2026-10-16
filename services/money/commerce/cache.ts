import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

/**
 * Replay store for commerce's non-money writes (retrying / cancelling a background process).
 * Money movements keep their own durable table (`financial_idempotency`, op.ts) — never this.
 */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "commerce/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
