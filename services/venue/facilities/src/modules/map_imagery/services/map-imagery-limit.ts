import { IntKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";
import type { RateLimitKey } from "../../../../../../lib/rate-limit";

/**
 * The custom-domain imagery proxy's per-academy counter (ACA-1914, `IMAGERY_PROXY_MAX_PER_MINUTE`): one-minute windows keyed by
 * a salted hash of the academy id, never the id itself. Kept apart from the generated `cache.ts`.
 */
export const imageryLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "facilities/imagery/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
