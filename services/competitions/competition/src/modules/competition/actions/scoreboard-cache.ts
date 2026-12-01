import { IntKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../platform/service-kit/cache-cluster";
import type { RateLimitKey } from "../../../../../../platform/service-kit/rate-limit";

/** `GET /public/scoreboard/:token` misses per address (hashed keys), see scoreboard-links.ts. */
export const scoreboardMisses = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "competition/scoreboard-miss/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
