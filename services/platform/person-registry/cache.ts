import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "person-registry/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Lookups per caller (`tenant:user`) in the current hour window: 10 allowed (LOOKUP_LIMIT). */
export const lookupCounter = new IntKeyspace<{ caller: string; window: string }>(strictCluster, {
  keyPattern: "person-registry/lookups/:caller/:window",
  defaultExpiry: expireInHours(2),
});
