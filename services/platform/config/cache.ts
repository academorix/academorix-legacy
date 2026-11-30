import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Operator writes, deduped 24h per (operator, operation, key). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "config/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Bootstrap requests (all, and hinted) per address per minute (hashed keys), see hints.ts. */
export const hintCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "config/hint/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(2),
});

/** `GET /internal/deploy/migrations` calls per address per minute (deploy-guard.ts, ACA-2851). */
export const deployGuardCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "config/deploy-guard/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(2),
});
