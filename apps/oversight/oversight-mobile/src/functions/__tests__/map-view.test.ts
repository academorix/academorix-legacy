import type { MapAcademiesView } from "@academorix/oversight-api";
import { describe, expect, it } from "vitest";

import { BAND_MARK, bandCounts, boundsOf, markOf, pinsOf } from "../map-view.function";

const academy = (id: string, en: string) => ({ id, name: { en } });

const view = {
  branches: [
    {
      branchId: "br-2",
      academy: academy("ac-2", "Zayed Swim"),
      name: { en: "Main pool" },
      areaId: "a1",
      officeId: "o1",
      at: [55.3, 25.2],
      band: "below",
      score: 41,
      licence: "expiring",
    },
    {
      branchId: "br-1",
      academy: academy("ac-1", "Al Noor Football"),
      name: { en: "North pitch" },
      areaId: "a1",
      officeId: "o1",
      at: [55.1, 25.1],
      band: "meets",
      score: 88,
      licence: "licensed",
    },
  ],
  inspections: [
    {
      id: "in-2",
      at: [55.3, 25.2],
      academy: academy("ac-2", "Zayed Swim"),
      time: "13:00",
      kind: "unannounced",
      status: "planned",
    },
    {
      id: "in-1",
      at: [55.1, 25.1],
      academy: academy("ac-1", "Al Noor Football"),
      time: "09:30",
      kind: "planned",
      status: "next",
    },
  ],
} as unknown as MapAcademiesView;

describe("pins", () => {
  it("draws the branches in a stable order", () => {
    const pins = pinsOf(view, "academies");
    expect(pins.map((p) => p.id)).toEqual(["branch:br-1", "branch:br-2"]);
  });

  it("draws today's visits in the order of the day", () => {
    const pins = pinsOf(view, "visits");
    expect(pins.map((p) => p.id)).toEqual(["visit:in-1", "visit:in-2"]);
  });

  it("draws nothing without a view", () => {
    expect(pinsOf(null, "academies")).toEqual([]);
  });

  it("tells every band apart by shape and icon, not by colour alone", () => {
    const shapes = new Set(
      ["meets", "improving", "below", "provisional"].map((b) => BAND_MARK[b as "meets"].shape),
    );
    expect(shapes.size).toBe(4);
    const [first] = pinsOf(view, "academies");
    expect(markOf(first!)).toEqual({ tone: "success", icon: "check", shape: "circle" });
  });

  it("counts the bands for the legend", () => {
    expect(bandCounts(pinsOf(view, "academies"))).toEqual([
      { band: "meets", count: 1 },
      { band: "below", count: 1 },
    ]);
  });
});

describe("bounds", () => {
  it("boxes the places", () => {
    expect(
      boundsOf([
        [55.1, 25.1],
        [55.3, 25.2],
      ]),
    ).toEqual([55.1, 25.1, 55.3, 25.2]);
  });

  it("widens a single place so the map does not zoom to the street", () => {
    const b = boundsOf([[55, 25]])!;
    expect(b[2] - b[0]).toBeCloseTo(0.02);
    expect(b[3] - b[1]).toBeCloseTo(0.02);
  });

  it("skips a place that is not on the earth and answers null with none", () => {
    expect(
      boundsOf([
        [Number.NaN, 1],
        [200, 10],
      ]),
    ).toBeNull();
    expect(boundsOf([])).toBeNull();
  });
});
