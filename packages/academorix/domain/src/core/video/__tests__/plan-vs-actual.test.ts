import { describe, expect, it } from "vitest";

import type { FormationSlot } from "#core/studio/formations";
import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import { planVsActual, type PlanTrack } from "../plan-vs-actual";

const slots: FormationSlot[] = [
  { id: "gk", role: "GK", depth: 0.05, lateral: 0.5 },
  { id: "lb", role: "LB", depth: 0.25, lateral: 0.25 },
  { id: "rb", role: "RB", depth: 0.25, lateral: 0.75 },
  { id: "cm", role: "CM", depth: 0.45, lateral: 0.5 },
  { id: "lw", role: "LW", depth: 0.65, lateral: 0.25 },
  { id: "rw", role: "RW", depth: 0.65, lateral: 0.75 },
];
const pitch = { lengthM: 60, widthM: 40 };

describe("planVsActual", () => {
  it("a team that holds its shape exactly has zero offset", () => {
    const tracks: PlanTrack[] = slots.map((s, i) => ({
      trackId: `t${i + 1}`,
      shirtNumber: null,
      avgXM: s.depth * 60,
      avgYM: s.lateral * 40,
    }));
    const r = planVsActual({ slots, tracks, pitch, attacksPositiveX: true });
    expect(r.meanOffsetM).toBe(0);
    expect(r.unmatchedSlots).toBe(0);
    expect(r.width).toEqual({ plannedM: 20, actualM: 20 });
    expect(r.depth).toEqual({ plannedM: 36, actualM: 36 });
  });

  it("matches by the lineup's shirt numbers first, then by nearest", () => {
    const tracks: PlanTrack[] = [
      { trackId: "t1", shirtNumber: 9, avgXM: 3, avgYM: 20 }, // stands in goal, but is #9
      { trackId: "t2", shirtNumber: 1, avgXM: 39, avgYM: 10 },
    ];
    const r = planVsActual({
      slots,
      numbers: { lw: 9 },
      tracks,
      pitch,
      attacksPositiveX: true,
    });
    const lw = r.slots.find((s) => s.slotId === "lw")!;
    expect(lw).toMatchObject({ trackId: "t1", shirtNumber: 9, offsetM: 37.4 });
    // t2 goes to the nearest free slot (lw is taken): rw? no — lb / cm / lw area → "cm" is nearest.
    expect(r.slots.filter((s) => s.trackId === "t2")).toHaveLength(1);
    expect(r.unmatchedSlots).toBe(4);
  });

  it("mirrors an away team so both read own goal at x = 0", () => {
    const tracks: PlanTrack[] = [{ trackId: "t1", shirtNumber: 1, avgXM: 57, avgYM: 20 }];
    const r = planVsActual({ slots: [slots[0]!], tracks, pitch, attacksPositiveX: false });
    expect(r.slots[0]).toMatchObject({ actualXM: 3, offsetM: 0 });
  });

  it("no tracks: every slot unmatched, nothing invented", () => {
    const r = planVsActual({ slots, tracks: [], pitch, attacksPositiveX: true });
    expect(r.meanOffsetM).toBeNull();
    expect(r.width.actualM).toBeNull();
    expect(r.unmatchedSlots).toBe(6);
  });

  it("is deterministic over the shared fixture's home team", () => {
    const home = VIDEO_FAKE_RESULT_V1.tracks.filter((t) => t.teamSide === "home");
    const a = planVsActual({
      slots,
      tracks: home,
      pitch: VIDEO_FAKE_RESULT_V1.pitch,
      attacksPositiveX: true,
    });
    const b = planVsActual({
      slots,
      tracks: home,
      pitch: VIDEO_FAKE_RESULT_V1.pitch,
      attacksPositiveX: true,
    });
    expect(a).toEqual(b);
    expect(a.unmatchedSlots).toBe(0);
    expect(a.slots.find((s) => s.slotId === "gk")?.shirtNumber).toBe(1);
  });
});

describe("videoMetricDisplay", () => {
  it("shows top speed in km/h and distances in whole metres", async () => {
    const { videoMetricDisplay } = await import("../wire");
    expect(videoMetricDisplay("top_speed_mps", 7.5)).toEqual({
      value: 27,
      unit: "km/h",
      decimals: 1,
    });
    expect(videoMetricDisplay("distance_m", 4120.6)).toEqual({
      value: 4121,
      unit: "m",
      decimals: 0,
    });
    expect(videoMetricDisplay("sprints", 3)).toMatchObject({ value: 3, unit: "count" });
  });
});
