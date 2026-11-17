// Academorix file contract:
// Purpose: station cache service, part of the front_desk module.
// Boundary: what station-cache.service declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";
import type { RateLimitKey } from "../../../../../../lib/rate-limit";

/** Fixed-window counters for the check-in station's name lookup (per signed-in session). */
export const stationLookups = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "frontdesk/station-lookup/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});
