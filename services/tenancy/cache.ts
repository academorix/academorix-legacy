import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../lib/idempotency";
import type { RateLimitKey } from "../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "tenancy/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Public slug checks and academy creation counters (hashed keys), see lib/rate-limit.ts. */
export const signupCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "tenancy/signup/:bucket/:key/:window",
  defaultExpiry: expireInHours(25),
});
