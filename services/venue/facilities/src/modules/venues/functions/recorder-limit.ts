import { IntKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../platform/service-kit/cache-cluster";
import type { RateLimitKey } from "../../../../../../platform/service-kit/rate-limit";

/**
 * The venue recorder's counters (ACA-2832): pairing attempts per network and across the platform, and requests per
 * recorder. Keys are salted hashes (`rate-limit.ts`), never an address or an id. Kept apart from the generated
 * `cache.ts`; the expiry outlives two windows so a sliding rule can read the previous one.
 */
export const recorderLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "facilities/recorder/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(30),
});
