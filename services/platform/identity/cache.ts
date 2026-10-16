import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "identity/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Public identity counters (hashed keys, see lib/rate-limit.ts): sign-up, resend, password
 * reset and policy, identifier lookup, and Better Auth's own `/auth/*` limiter
 * (auth-rate-limit.ts). Each rule has its own bucket.
 */
export const signupAttempts = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "identity/signup/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
