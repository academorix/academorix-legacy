import { sport, zoneOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  emptyHistory,
  mapMargin,
  periodOf,
  pushTag,
  sessionClock,
  stepTag,
  tapToEventPoint,
  TAG_PERIODS,
  zoneCentre,
} from "../event-tagging.function";

describe("event tagging (ACA-315)", () => {
  it("undo / redo walk the stack and a new tag clears redo", () => {
    const h = pushTag(pushTag(emptyHistory, "a"), "b");
    const u = stepTag(h, "undo")!;
    expect(u).toEqual({ id: "b", next: { done: ["a"], undone: ["b"] } });
    expect(stepTag(u.next, "redo")).toEqual({ id: "b", next: { done: ["a", "b"], undone: [] } });
    expect(pushTag(u.next, "c")).toEqual({ done: ["a", "c"], undone: [] });
    expect(stepTag(emptyHistory, "undo")).toBeNull();
    expect(stepTag(emptyHistory, "redo")).toBeNull();
  });

  it("the session clock is clamped to the session", () => {
    const s = "2026-10-24T10:00:00Z";
    const e = "2026-10-24T11:00:00Z";
    expect(sessionClock(s, e, Date.parse("2026-10-24T09:00:00Z"))).toBe(0);
    expect(sessionClock(s, e, Date.parse("2026-10-24T10:30:00Z"))).toBe(1_800_000);
    expect(sessionClock(s, e, Date.parse("2026-10-24T12:00:00Z"))).toBe(3_600_000);
  });

  it("maps a tap on the view to a normalised point, clamped in the margin", () => {
    const config = sport("football").studio.eventMap!;
    const m = mapMargin(config);
    const width = 300;
    const ppm = width / (config.area.w + 2 * m);
    // The centre of the area and its top-left corner.
    const c = tapToEventPoint(
      config,
      width,
      (m + config.area.w / 2) * ppm,
      (m + config.area.d / 2) * ppm,
    );
    expect(c.x).toBeCloseTo(0.5, 5);
    expect(c.y).toBeCloseTo(0.5, 5);
    expect(tapToEventPoint(config, width, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe("period and zone picking (ACA-315)", () => {
  it("offers none and periods 1 to 4, saved as null or the number", () => {
    expect(TAG_PERIODS).toEqual(["", "1", "2", "3", "4"]);
    expect(TAG_PERIODS.map(periodOf)).toEqual([null, 1, 2, 3, 4]);
  });

  it("puts a picked zone's point inside that zone, for every sport with a map", () => {
    const placed: [string, string | null][] = [];
    for (const key of ["football", "basketball", "tennis"]) {
      const config = sport(key).studio.eventMap!;
      for (const z of config.zones) {
        const c = zoneCentre(config, z.key);
        placed.push([z.key, c ? zoneOf(config, c) : z.key]);
      }
    }
    expect(placed.length).toBeGreaterThan(0);
    for (const [zone, at] of placed) expect(at).toBe(zone);
  });

  it("returns null for a zone no point of the map is in", () => {
    const config = sport("football").studio.eventMap!;
    expect(zoneCentre(config, "no_such_zone")).toBeNull();
  });
});
