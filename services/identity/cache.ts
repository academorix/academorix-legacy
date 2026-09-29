import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../lib/idempotency";
import type { RateLimitKey } from "../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "identity/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Public sign-up counters (per IP hash, per email hash), see lib/rate-limit.ts. */
export const signupAttempts = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "identity/signup/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
