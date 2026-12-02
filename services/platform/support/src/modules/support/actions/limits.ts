// Academorix file contract:
// Purpose: limits, the rate counters of support's public and member request endpoints.
// Boundary: what limits declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: services/platform/service-kit/rate-limit.ts

import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../../service-kit/cache-cluster";

import type { RateLimitKey } from "../../../../../service-kit/rate-limit";

/**
 * Counters of the app requests (app-requests.ts, ACA-2607): per network, per email, per member, per
 * academy and for everyone together. Keys are salted hashes (lib/rate-limit.ts), never an address or
 * an email. The windows are sliding (one hour at most), so the expiry outlives two of them.
 */
export const appRequestLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "support/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(3),
});
