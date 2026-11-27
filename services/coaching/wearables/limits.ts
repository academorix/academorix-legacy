import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { RateLimitKey } from "../../lib/rate-limit";

/** Public OAuth callback counters (hashed client address, see lib/rate-limit.ts). */
export const publicLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "wearables/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
