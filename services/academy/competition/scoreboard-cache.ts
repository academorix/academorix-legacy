import { IntKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { RateLimitKey } from "../../lib/rate-limit";

/** `GET /public/scoreboard/:token` misses per address (hashed keys), see scoreboard-links.ts. */
export const scoreboardMisses = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "competition/scoreboard-miss/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});
