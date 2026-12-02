import { describe, expect, it } from "vitest";

import { parseVenueModel, type VenueModel } from "../model";
import { downtown } from "../../samples/index";
import { publicTourModel, TOUR_SPACES_MAX, tourChoiceProblem } from "../tour";

/*
 * The virtual tour (LV9): only the chosen spaces of the published model, never a schedule link, a gate's note, a
 * fixture's name or (unless chosen) the map pin. Always a valid model.
 */

/** The free text written for staff on gates and fixtures: it must never reach a tour. */
const STAFF_TEXT = [
  ...downtown.gates.flatMap((g) => (g.note ? [g.note] : [])),
  ...downtown.fixtures.flatMap((f) => (f.name ? [f.name] : [])),
];

function linked(): VenueModel {
  const m = structuredClone(downtown);
  m.spaces = m.spaces.map((s, i) => ({ ...s, resourceId: `res_sample${i}` }));
  return m;
}

const ALL = downtown.spaces.map((s) => s.id);

describe("publicTourModel", () => {
  it("shows only the chosen spaces, in the model's order", () => {
    const tour = publicTourModel(linked(), { spaceIds: ["pool", "pitch-2"], showLocation: false });
    expect(tour?.spaces.map((s) => s.id)).toEqual(["pitch-2", "pool"]);
  });

  it("never carries a schedule link", () => {
    const tour = publicTourModel(linked(), { spaceIds: ALL, showLocation: false });
    expect(tour?.spaces.length).toBe(ALL.length);
    expect(tour?.spaces.every((s) => s.resourceId === null)).toBe(true);
    expect(JSON.stringify(tour)).not.toContain("res_");
  });

  it("drops a gate's note and a fixture's name, keeps their places", () => {
    const m = linked();
    expect(m.gates.some((g) => g.note)).toBe(true);
    expect(m.fixtures.some((f) => f.name)).toBe(true);
    const tour = publicTourModel(m, { spaceIds: ALL, showLocation: false });
    expect(tour?.gates.map((g) => g.id)).toEqual(m.gates.map((g) => g.id));
    expect(tour?.gates.every((g) => g.note === undefined)).toBe(true);
    expect(tour?.fixtures.map((f) => [f.kind, f.at])).toEqual(
      m.fixtures.map((f) => [f.kind, f.at]),
    );
    expect(tour?.fixtures.every((f) => f.name === undefined)).toBe(true);
    expect(STAFF_TEXT.length).toBeGreaterThan(0);
    for (const word of STAFF_TEXT) expect(JSON.stringify(tour)).not.toContain(word);
  });

  it("hides the map pin unless the academy shows the location", () => {
    const m = linked();
    expect(m.plot.pin).not.toBeNull();
    expect(publicTourModel(m, { spaceIds: ALL, showLocation: false })?.plot.pin).toBeNull();
    expect(publicTourModel(m, { spaceIds: ALL, showLocation: true })?.plot.pin).toEqual(m.plot.pin);
  });

  it("a part whose whole is not shown stands alone; a shown whole keeps its parts' link", () => {
    const alone = publicTourModel(linked(), { spaceIds: ["pitch-1a"], showLocation: false });
    expect(alone?.spaces).toHaveLength(1);
    expect(alone?.spaces[0]?.parentId).toBeUndefined();
    const both = publicTourModel(linked(), {
      spaceIds: ["pitch-1", "pitch-1a"],
      showLocation: false,
    });
    expect(both?.spaces.find((s) => s.id === "pitch-1a")?.parentId).toBe("pitch-1");
  });

  it("is null when no chosen space is in the model (removed since, or none chosen)", () => {
    expect(publicTourModel(linked(), { spaceIds: [], showLocation: true })).toBeNull();
    expect(publicTourModel(linked(), { spaceIds: ["gone"], showLocation: true })).toBeNull();
  });

  it("ignores an id the model no longer has and keeps the rest", () => {
    const tour = publicTourModel(linked(), { spaceIds: ["gone", "dojo"], showLocation: false });
    expect(tour?.spaces.map((s) => s.id)).toEqual(["dojo"]);
  });

  it("is always a valid venue model and leaves the input untouched", () => {
    const m = linked();
    const before = structuredClone(m);
    const tour = publicTourModel(m, { spaceIds: ALL, showLocation: true });
    expect(tour).not.toBeNull();
    expect(parseVenueModel(tour).ok).toBe(true);
    expect(m).toEqual(before);
  });

  it("keeps the shell the scene draws: plot, buildings and paths", () => {
    const m = linked();
    const tour = publicTourModel(m, { spaceIds: ["pool"], showLocation: false });
    expect(tour?.plot.outline).toEqual(m.plot.outline);
    expect(tour?.buildings.map((b) => b.id)).toEqual(m.buildings.map((b) => b.id));
    expect(tour?.paths).toEqual(m.paths);
  });
});

describe("tourChoiceProblem", () => {
  it("accepts known spaces, each once", () => {
    expect(tourChoiceProblem(downtown, ["pool", "dojo"])).toBeNull();
  });

  it("names what is wrong", () => {
    expect(tourChoiceProblem(downtown, [])).toBe("needs_a_space");
    expect(tourChoiceProblem(downtown, ["pool", "pool"])).toBe("repeated");
    expect(tourChoiceProblem(downtown, ["pool", "gone"])).toBe("unknown_space");
    expect(
      tourChoiceProblem(
        downtown,
        Array.from({ length: TOUR_SPACES_MAX + 1 }, (_, i) => `s${i}`),
      ),
    ).toBe("too_many");
  });
});
