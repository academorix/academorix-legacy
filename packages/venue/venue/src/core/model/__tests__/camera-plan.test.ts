import { describe, expect, it } from "vitest";

import {
  CAMERA_LIMITS,
  CAMERA_REACH_M,
  cameraBearing,
  cameraProblem,
  cameraReach,
  cameraSees,
  COVERAGE_GRID,
  coverageSamples,
  isCameraFeed,
  planCoverage,
  roundPlacement,
  spaceCoverage,
  type CameraPlacement,
  type PlannedCameraInput,
} from "../camera-plan";
import type { Space, VenueModel } from "../model";
import { downtown } from "../../samples/index";

/*
 * Camera planning (LV13): a planned camera is checked against the published plan, and what it would see of its space
 * is measured on the ground with a pinhole view (16:9). Planning only: no picture, no person.
 */

const pitch1 = downtown.spaces.find((s) => s.id === "pitch-1");
if (!pitch1) throw new Error("the downtown sample has Pitch 1");

/** On the north fence of Pitch 1 (x 4 to 64, y 4 to 44), 6 m up, looking south (down the page). */
const north: CameraPlacement = {
  at: [34, 2.4],
  heightM: 6,
  tiltDeg: 28,
  headingDeg: 180,
  lensDeg: 110,
};
/** The same on the south side, looking north. */
const south: CameraPlacement = {
  at: [34, 45.6],
  heightM: 6,
  tiltDeg: 28,
  headingDeg: 0,
  lensDeg: 110,
};

const input = (over: Partial<PlannedCameraInput> = {}): PlannedCameraInput => ({
  ...north,
  name: "Pitch 1 north",
  spaceId: "pitch-1",
  feed: "recorder",
  mountedOn: "North fence post",
  ...over,
});

describe("cameraProblem", () => {
  it("accepts a camera on the plan, meant for a space it has", () => {
    expect(cameraProblem(downtown, input())).toBeNull();
    expect(cameraProblem(downtown, input({ mountedOn: null, feed: "phone" }))).toBeNull();
  });

  it("names a missing, long or contact-holding name", () => {
    expect(cameraProblem(downtown, input({ name: "   " }))).toBe("name_empty");
    expect(cameraProblem(downtown, input({ name: "x".repeat(CAMERA_LIMITS.name + 1) }))).toBe(
      "name_too_long",
    );
    expect(cameraProblem(downtown, input({ name: "Call 050 123 4567" }))).toBe("name_has_contact");
    expect(cameraProblem(downtown, input({ name: "coach@example.com" }))).toBe("name_has_contact");
  });

  it("names a long or contact-holding note", () => {
    expect(
      cameraProblem(downtown, input({ mountedOn: "x".repeat(CAMERA_LIMITS.mountedOn + 1) })),
    ).toBe("note_too_long");
    expect(cameraProblem(downtown, input({ mountedOn: "Key with 0501234567" }))).toBe(
      "note_has_contact",
    );
  });

  it("refuses an unknown feed", () => {
    expect(cameraProblem(downtown, input({ feed: "live" }))).toBe("feed_unknown");
    expect(isCameraFeed("own_stream")).toBe(true);
    expect(isCameraFeed("rtsp")).toBe(false);
  });

  it("refuses figures out of range or not numbers", () => {
    const bad: Partial<PlannedCameraInput>[] = [
      { heightM: 0.4 },
      { heightM: 40.1 },
      { tiltDeg: -1 },
      { tiltDeg: 91 },
      { lensDeg: 19 },
      { lensDeg: 171 },
      { headingDeg: -0.1 },
      { headingDeg: 360 },
      { headingDeg: Number.NaN },
      { heightM: Number.POSITIVE_INFINITY },
      { at: [Number.NaN, 2] },
    ];
    for (const over of bad) expect(cameraProblem(downtown, input(over))).toBe("number_invalid");
  });

  it("refuses a spot off the plan's drawing; its very edge is on it", () => {
    expect(cameraProblem(downtown, input({ at: [-0.01, 10] }))).toBe("outside_plot");
    expect(cameraProblem(downtown, input({ at: [10, 80.01] }))).toBe("outside_plot");
    expect(cameraProblem(downtown, input({ at: [120, 80] }))).toBeNull();
    expect(cameraProblem(downtown, input({ at: [0, 0] }))).toBeNull();
  });

  it("refuses a space the plan does not have", () => {
    expect(cameraProblem(downtown, input({ spaceId: "pitch-9" }))).toBe("space_unknown");
  });
});

describe("cameraSees", () => {
  it("sees the pitch in front, not what is behind or far to the side", () => {
    expect(cameraSees(north, [34, 20])).toBe(true);
    expect(cameraSees(north, [34, 1])).toBe(false);
    expect(cameraSees(north, [5, 6])).toBe(false);
  });

  it("does not see the ground just below it, nor past its reach", () => {
    expect(cameraSees(north, [34, 4])).toBe(false);
    const level: CameraPlacement = { ...north, tiltDeg: 0 };
    expect(cameraSees(level, [34, 2.4 + CAMERA_REACH_M - 1])).toBe(true);
    expect(cameraSees(level, [34, 2.4 + CAMERA_REACH_M + 1])).toBe(false);
  });

  it("turns clockwise with the heading: 90 looks right, 270 looks left", () => {
    const east: CameraPlacement = { ...north, at: [60, 24], headingDeg: 90 };
    expect(cameraSees(east, [80, 24])).toBe(true);
    expect(cameraSees(east, [40, 24])).toBe(false);
    const west: CameraPlacement = { ...east, headingDeg: 270 };
    expect(cameraSees(west, [40, 24])).toBe(true);
    expect(cameraSees(west, [80, 24])).toBe(false);
  });

  it("a camera looking straight down sees round its foot", () => {
    const down: CameraPlacement = { ...north, at: [34, 24], tiltDeg: 90 };
    expect(cameraSees(down, [34, 24])).toBe(true);
    expect(cameraSees(down, [34, 60])).toBe(false);
  });

  it("a wider lens sees more", () => {
    const narrow: CameraPlacement = { ...north, lensDeg: 30 };
    expect(cameraSees(north, [50, 20])).toBe(true);
    expect(cameraSees(narrow, [50, 20])).toBe(false);
  });
});

describe("cameraReach", () => {
  it("runs from the foot of the picture to its top edge, or the reach when it looks above the horizon", () => {
    const r = cameraReach(north);
    expect(r.nearM).toBeGreaterThan(2);
    expect(r.nearM).toBeLessThan(3);
    expect(r.farM).toBe(CAMERA_REACH_M);
    const steep = cameraReach({ ...north, tiltDeg: 60, lensDeg: 40 });
    expect(steep.farM).toBeLessThan(CAMERA_REACH_M);
    expect(steep.farM).toBeGreaterThan(steep.nearM);
    expect(cameraReach({ ...north, tiltDeg: 90 }).nearM).toBe(0);
  });
});

describe("coverage", () => {
  it("samples the space on its grid, turned with it", () => {
    expect(coverageSamples(pitch1)).toHaveLength(COVERAGE_GRID * COVERAGE_GRID);
    const turned: Pick<Space, "rect" | "rotation"> = { rect: [0, 0, 10, 2], rotation: 90 };
    const xs = coverageSamples(turned).map((p) => p[0]);
    // turned a quarter, the 10 m side runs down the page: x stays within 1 m of the centre (5)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(4 - 1e-9);
    expect(Math.max(...xs)).toBeLessThanOrEqual(6 + 1e-9);
  });

  it("one camera sees most of Pitch 1; two from both ends see more; none sees nothing", () => {
    const one = spaceCoverage(pitch1, [north]);
    expect(one).toBeGreaterThan(50);
    expect(one).toBeLessThan(100);
    const both = spaceCoverage(pitch1, [north, south]);
    expect(both).toBeGreaterThan(one);
    expect(spaceCoverage(pitch1, [])).toBe(0);
  });

  it("is 100 only when every sample is seen", () => {
    const high: CameraPlacement = {
      at: [34, 24],
      heightM: 40,
      tiltDeg: 90,
      headingDeg: 0,
      lensDeg: 170,
    };
    expect(spaceCoverage(pitch1, [high])).toBe(100);
    const away: CameraPlacement = { ...north, headingDeg: 0 };
    expect(spaceCoverage(pitch1, [away])).toBe(0);
  });

  it("lists every space with the cameras meant for it; a camera for a removed space is in none", () => {
    const plan = planCoverage(downtown, [
      { ...north, id: "a", spaceId: "pitch-1" },
      { ...south, id: "b", spaceId: "pitch-1" },
      { ...north, id: "c", spaceId: "gone" },
    ]);
    expect(plan.map((p) => p.spaceId)).toEqual(downtown.spaces.map((s) => s.id));
    const p1 = plan.find((p) => p.spaceId === "pitch-1");
    expect(p1?.cameraIds).toEqual(["a", "b"]);
    expect(p1?.coverage).toBe(spaceCoverage(pitch1, [north, south]));
    expect(plan.find((p) => p.spaceId === "pool")).toEqual({
      spaceId: "pool",
      cameraIds: [],
      coverage: 0,
    });
    expect(plan.some((p) => p.cameraIds.includes("c"))).toBe(false);
  });
});

describe("cameraBearing", () => {
  it("applies the plan's own north and names the nearest of eight points", () => {
    expect(cameraBearing(downtown, 180)).toEqual({ bearingDeg: 180, point: "S" });
    expect(cameraBearing(downtown, 0)).toEqual({ bearingDeg: 0, point: "N" });
    const turned: Pick<VenueModel, "plot"> = { plot: { ...downtown.plot, bearingDeg: 90 } };
    expect(cameraBearing(turned, 180)).toEqual({ bearingDeg: 270, point: "W" });
    expect(cameraBearing(turned, 300)).toEqual({ bearingDeg: 30, point: "NE" });
    expect(cameraBearing({ plot: { ...downtown.plot, bearingDeg: -45 } }, 0).point).toBe("NW");
    expect(cameraBearing(downtown, 359.97)).toEqual({ bearingDeg: 0, point: "N" });
  });
});

describe("roundPlacement", () => {
  it("keeps metres to the centimetre and degrees to a tenth; a heading rounding to 360 is 0", () => {
    expect(
      roundPlacement({
        at: [34.004, 2.4049],
        heightM: 6.006,
        tiltDeg: 28.04,
        headingDeg: 359.96,
        lensDeg: 110.06,
      }),
    ).toEqual({ at: [34, 2.4], heightM: 6.01, tiltDeg: 28, headingDeg: 0, lensDeg: 110.1 });
  });
});
