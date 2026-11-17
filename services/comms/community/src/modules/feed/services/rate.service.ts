// Academorix file contract:
// Purpose: Counts per-member bursts of posts, comments, reactions and reports and refuses the excess with resource_exhausted, off under encore test unless a test switches it on.
// Boundary: what rate.service declares and nothing the rest of the feed module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { COMMUNITY_RATE_LIMITS } from "@academorix/domain";
import { appMeta } from "encore.dev";
import type { IntKeyspace } from "encore.dev/storage/cache";

import { hit, type RateLimitKey } from "../../../../../../lib/rate-limit";
import { writeCounters } from "../../../../cache";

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
 *
 * Switched on, a test counts in this process, not in the cache: Encore's local / test Redis keeps
 * about 100 keys and drops the rest every second, so in a long test file (idempotency records,
 * relay logs, …) a counter could vanish halfway through a burst and the write past the limit went
 * through (CI, the S6 edit test). The rule, key and window are the same; only the store differs.
 */
let testCounts: Map<string, number> | null = null;
export const enforceRateLimitsInTests = (on: boolean) => {
  testCounts = on ? new Map() : null;
};

/** The in-process counter a test switched on (the IntKeyspace methods `hit` uses). */
const testCounter = {
  async increment(k: RateLimitKey, delta = 1): Promise<number> {
    const id = `${k.bucket}/${k.key}/${k.window}`;
    const n = (testCounts?.get(id) ?? 0) + delta;
    testCounts?.set(id, n);
    return n;
  },
} as unknown as IntKeyspace<RateLimitKey>;

export async function countWrite(kind: RateKind, tenantId: string, userId: string): Promise<void> {
  const inTest = appMeta().environment.type === "test";
  if (inTest && !testCounts) return;
  const rule = COMMUNITY_RATE_LIMITS[kind];
  await hit(
    inTest ? testCounter : writeCounters,
    { bucket: `community-${kind}`, max: rule.max, windowMs: rule.windowMs },
    `${tenantId}:${userId}`,
  );
}
