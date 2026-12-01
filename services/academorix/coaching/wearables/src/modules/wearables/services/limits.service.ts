// Academorix file contract:
// Purpose: limits, part of this unit.
// Boundary: what limits declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md

import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "#lib/cache-cluster";

import type { RateLimitKey } from "#lib/rate-limit";

/** Public OAuth callback counters (hashed client address, see platform/service-kit/rate-limit.ts). */
export const publicLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "wearables/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
