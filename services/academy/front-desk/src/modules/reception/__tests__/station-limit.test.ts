import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";

import { consume, hit, RATE_LIMITED, type RateLimitKey } from "../../../../../../lib/rate-limit";
import {
  STATION_LOOKUP_HOURLY_RULE,
  STATION_LOOKUP_RULE,
  stationLookupRules,
} from "../actions/station";

/* The station lookup's limits (re-review P7): per minute AND per hour, and closed when the counter is down. */

const memory = () => {
  const counts = new Map<string, number>();
  return {
    async increment(k: RateLimitKey, by: number) {
      const id = `${k.bucket}/${k.key}/${k.window}`;
      counts.set(id, (counts.get(id) ?? 0) + by);
      return counts.get(id)!;
    },
  } as unknown as IntKeyspace<RateLimitKey>;
};
const broken = {
  async increment() {
    throw new Error("cache down");
  },
} as unknown as IntKeyspace<RateLimitKey>;

describe("station lookup limits", () => {
  it("has a per-minute and an hourly rule", () => {
    expect(stationLookupRules).toEqual([STATION_LOOKUP_RULE, STATION_LOOKUP_HOURLY_RULE]);
    expect(STATION_LOOKUP_HOURLY_RULE).toMatchObject({ max: 600, windowMs: 3_600_000 });
  });

  it("the hourly rule refuses the 601st search in an hour and lets the next hour start fresh", async () => {
    const c = memory();
    const t0 = 10 * 3_600_000;
    for (let i = 0; i < 600; i++)
      expect((await consume(c, STATION_LOOKUP_HOURLY_RULE, "s", t0 + i * 5)).allowed).toBe(true);
    expect((await consume(c, STATION_LOOKUP_HOURLY_RULE, "s", t0 + 3_000_000)).allowed).toBe(false);
    expect((await consume(c, STATION_LOOKUP_HOURLY_RULE, "s", t0 + 3_600_000)).allowed).toBe(true);
  });

  it("fails closed for the station when the counter is down, open for every other caller", async () => {
    await expect(hit(broken, STATION_LOOKUP_RULE, "s", Date.now(), true)).rejects.toMatchObject({
      message: RATE_LIMITED,
    });
    // The default stays fail-open (sign-up must not lock everyone out when Redis is down).
    await expect(hit(broken, STATION_LOOKUP_RULE, "s")).resolves.toBeUndefined();
    expect((await consume(broken, STATION_LOOKUP_RULE, "s", 0, true)).allowed).toBe(false);
  });
});
