import { IntKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../platform/service-kit/cache-cluster";
import type { RateLimitKey } from "../../../../../../platform/service-kit/rate-limit";

/**
 * The authority map's tile proxy counter (ACA-890, `TILE_PROXY_MAX_PER_MINUTE`): one-minute windows keyed
 * by a salted hash of the authority id (lib/rate-limit.ts), never a person. Kept apart from cache.ts.
 */
export const tileLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "oversight/tiles/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
