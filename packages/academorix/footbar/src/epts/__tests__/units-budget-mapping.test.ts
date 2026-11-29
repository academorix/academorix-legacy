import { describe, expect, it, vi } from "vitest";

import { createRequestBudget, isoWeekStart } from "../../client/budget";
import { SESSION_DETAIL, SESSION_DETAIL_SPARSE } from "../../__recorded__/recorded";
import { toActivity, toWearableMetrics } from "../mapping";
import { sessionDetailSchema } from "../schemas";
import { formatDistance, formatDuration, formatPercent, formatSpeed } from "../units";

describe("units", () => {
  it("converts SI to display units", () => {
    expect(formatSpeed(8.42)).toBe("30.3 km/h");
    expect(formatSpeed(8.42, "imperial")).toBe("18.8 mph");
    expect(formatSpeed(null)).toBe("—");
    expect(formatDistance(6420.4)).toBe("6.42 km");
    expect(formatDistance(712.9)).toBe("713 m");
    expect(formatDistance(6420.4, "imperial")).toBe("3.99 mi");
    expect(formatDistance(500, "imperial")).toBe("547 yd");
    expect(formatDuration(4980.5)).toBe("1:23:01");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatPercent(54.3)).toBe("54%");
  });
});

describe("request budget", () => {
  it("alerts once at 70 % of the weekly cap and resets on Monday", async () => {
    let now = new Date("2026-09-23T12:00:00Z");
    const onAlert = vi.fn();
    const b = createRequestBudget({ weeklyCap: 100, now: () => now, onAlert });
    await b.record(69);
    expect((await b.status()).level).toBe("ok");
    expect((await b.record()).level).toBe("warning");
    await b.record(5);
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(await b.canSpend(25)).toBe(true);
    expect(await b.canSpend(26)).toBe(false);
    expect((await b.record(25)).level).toBe("exhausted");
    now = new Date("2026-09-28T00:00:01Z");
    expect(await b.status()).toMatchObject({
      used: 0,
      level: "ok",
      weekStart: "2026-09-28T00:00:00.000Z",
    });
    expect(isoWeekStart(new Date("2026-09-27T23:59:59Z")).toISOString()).toBe(
      "2026-09-21T00:00:00.000Z",
    );
  });

  it("is uncapped on Starter", async () => {
    const b = createRequestBudget({ weeklyCap: null });
    expect((await b.record(1000)).level).toBe("uncapped");
    expect(await b.canSpend(10_000)).toBe(true);
  });
});

describe("mapping", () => {
  it("maps a Footbar session to WearableMetrics in SI", () => {
    const m = toWearableMetrics(sessionDetailSchema.parse(SESSION_DETAIL));
    expect(m).toMatchObject({
      durationS: 6612,
      playingTimeS: 4980.5,
      distanceM: 6420.4,
      hsrPlusM: 712.9,
      sprintCount: 14,
      maxSprintSpeedMps: 8.42,
      accelerationS: 2.05,
      runCount: 47,
      shotCount: 5,
      maxShotSpeedMps: 24.6,
      rating: 3.8,
    });
    expect(m.splits[1]).toEqual({
      startsAt: "2026-09-21T09:50:00Z",
      walkM: 180,
      runM: 240,
      sprintM: 61,
    });
  });

  it("drops the rating outside matches and tolerates missing fields", () => {
    const m = toWearableMetrics(sessionDetailSchema.parse(SESSION_DETAIL_SPARSE));
    expect(m).toMatchObject({ rating: null, maxShotSpeedMps: null, runCount: null, splits: [] });
    expect(toActivity("11")).toBe("match");
    expect(toActivity("ss")).toBe("small_sided");
    expect(toActivity(null)).toBe("training");
  });
});
