// Academorix file contract:
// Purpose: cache, part of this unit.
// Boundary: what cache declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { IntKeyspace, StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for the operator writes (24 h, platform-wide: tenant is always "platform"). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "website/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Per-visitor limit of the public endpoints (`lib/rate-limit.ts`: only a salted hash is stored). */
export const publicLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "website/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
