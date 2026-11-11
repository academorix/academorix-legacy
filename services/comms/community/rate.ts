import { COMMUNITY_RATE_LIMITS } from "@academorix/domain";
import { appMeta } from "encore.dev";

import { hit } from "../../lib/rate-limit";
import { writeCounters } from "./cache";

/*
 * Rate limits per member (spec 055 §5): a burst of posts, comments, reactions or reports is
 * refused with `resource_exhausted` (429 + Retry-After over HTTP). Best effort, like every
 * limit here: when the cache is down the write goes through.
 */

export type RateKind = keyof typeof COMMUNITY_RATE_LIMITS;

/*
 * Under `encore test` one synthetic member writes hundreds of items in a second, so the counters
 * are off there unless a test switches them on (`enforceRateLimitsInTests`) — the same shape as
 * `skipIp` in lib/rate-limit.ts. Every other environment always counts.
 */
let enforcedInTests = false;
export const enforceRateLimitsInTests = (on: boolean) => {
  enforcedInTests = on;
};

export async function countWrite(kind: RateKind, tenantId: string, userId: string): Promise<void> {
  if (appMeta().environment.type === "test" && !enforcedInTests) return;
  const rule = COMMUNITY_RATE_LIMITS[kind];
  await hit(
    writeCounters,
    { bucket: `community-${kind}`, max: rule.max, windowMs: rule.windowMs },
    `${tenantId}:${userId}`,
  );
}
