import { describe, expect, it } from "vitest";
import { checkVenue, tally } from "../../planning/checks";
import { pointInPolygon, spaceCorners } from "../../model/geometry";
import { parseVenueModel, type VenueModel } from "../../model/model";
import { fitOption, packOption, plotFrame, type PositionedOption } from "../fit";
import { RUN_OFFS } from "../rules";
import { convertOption, toVenueModel } from "../to-model";
import { CONCEPT_LINE } from "../types";
import type { PlanPlot } from "../types";

/** The brief's sample plan: Al Ain North, a rented plot of 100 x 60 m whose long side runs east to west. */
const plot: PlanPlot = { w: 100, d: 60, bearingDeg: 90 };

const pitch = (name: string, w: number, d: number, parts?: number) => ({
  kind: "football",
  name,
  w,
  d,
  ...(parts ? { parts } : {}),
});
const padel = (n: number) => ({ kind: "padel", name: `Padel ${n}`, w: 20, d: 10 });
const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };

const A: PositionedOption = {
  key: "A",
  label: "Football first",
  spaces: [pitch("Pitch 60 x 40", 60, 40, 2), pitch("Pitch 40 x 20", 40, 20), clubhouse],
};
const B: PositionedOption = {
  key: "B",
  label: "Mixed",
  spaces: [pitch("Pitch 60 x 40", 60, 40, 2), padel(1), padel(2), clubhouse],
};
const C: PositionedOption = {
  key: "C",
  label: "Courts",
  spaces: [
    pitch("Pitch 1", 40, 20),
    pitch("Pitch 2", 40, 20),
    padel(1),
    padel(2),
    padel(3),
    clubhouse,
  ],
};
const sample = [A, B, C];

const fails = (m: VenueModel) => checkVenue(m).filter((c) => c.level === "fail");
const insidePlot = (m: VenueModel) =>
  m.spaces.every((s) => spaceCorners(s).every((p) => pointInPolygon(p, m.plot.outline)));

describe("options A, B and C open as venue models (P16, S7)", () => {
  it("convert, pass the model schema and the venue checks with no failure", () => {
    for (const option of sample) {
      const model = toVenueModel(plot, option);
      expect(parseVenueModel(model).ok).toBe(true);
      expect(fails(model)).toEqual([]);
      expect(tally(checkVenue(model)).fail).toBe(0);
    }
  });

  it("puts every space inside the plot", () => {
    for (const option of sample) {
      const model = toVenueModel(plot, option);
      expect(model.plot.size).toEqual([100, 60]);
      expect(insidePlot(model)).toBe(true);
    }
  });

  it("makes a split pitch a group with two parts inside it", () => {
    for (const option of [A, B]) {
      const model = toVenueModel(plot, option);
      const whole = model.spaces.find((s) => s.name === "Pitch 60 x 40");
      expect(whole?.group).toBe(true);
      const parts = model.spaces.filter((s) => s.parentId === whole?.id);
      expect(parts.map((p) => p.name)).toEqual(["Pitch 60 x 40, half A", "Pitch 60 x 40, half B"]);
      expect(parts.every((p) => p.kind === "part")).toBe(true);
      // Two equal halves of a 60 x 40 pitch: 30 x 40 each, side by side.
      expect(parts.map((p) => p.rect)).toEqual([
        [3, 3, 30, 40],
        [33, 3, 30, 40],
      ]);
    }
    // An option with no split pitch has no parts.
    expect(toVenueModel(plot, C).spaces.some((s) => s.parentId)).toBe(false);
  });

  it("matches the fit packing: option A's small pitch stands across the plot beside the big one", () => {
    const model = toVenueModel(plot, A);
    const small = model.spaces.find((s) => s.name === "Pitch 40 x 20");
    // 66 m for the big pitch with its run-off, then 26 m turned: the body is 20 x 40 at x 69, drawn as 40 x 20 turned a quarter.
    expect(small?.rotation).toBe(90);
    expect(small?.rect).toEqual([59, 13, 40, 20]);
    const [clubhouseSpace] = model.spaces.filter((s) => s.kind === "reception");
    expect(clubhouseSpace?.buildingId).toBe("A-b3");
    expect(model.buildings).toHaveLength(1);
    expect(model.buildings[0]).toMatchObject({
      id: "A-b3",
      name: "Clubhouse",
      rect: clubhouseSpace?.rect,
      levels: [{ id: "G", short: "G" }],
    });
  });

  it("uses the same length of the plot as the fit check, for A, B and C", () => {
    for (const option of sample) {
      const { alongUsed } = convertOption(plot, option);
      const yes = fitOption(plot, option).find((f) => f.message.startsWith("Yes"));
      expect(yes?.message).toContain(`${100 - (alongUsed as number)} m spare`);
    }
  });

  it("agrees with the shared packing on the spare length and the refusals, for A, B and C and a turned room", () => {
    const shortPlot: PlanPlot = { w: 70, d: 60, bearingDeg: 90 };
    const narrowPlot: PlanPlot = { w: 100, d: 12, bearingDeg: 90 };
    // A room 8 x 18 m on a plot 12 m across has to lie turned: 18 m along, 8 m across.
    const hall = { kind: "reception", name: "Hall", w: 8, d: 18 };
    const turnedRoom: PositionedOption = { key: "T", label: "Turned room", spaces: [hall] };
    const cases: [PlanPlot, PositionedOption][] = [
      [plot, A],
      [plot, B],
      [plot, C],
      [shortPlot, A],
      [shortPlot, B],
      [shortPlot, C],
      [narrowPlot, turnedRoom],
    ];
    for (const [p, option] of cases) {
      const packed = packOption(plotFrame(p), option.spaces, RUN_OFFS);
      const converted = convertOption(p, option);
      const findings = fitOption(p, option);
      // The same length used, so the same spare.
      expect(converted.alongUsed).toBe(packed.usedLength);
      const yes = findings.find((f) => f.message.startsWith("Yes"));
      const spare = Math.max(0, packed.spare);
      const expectedYes =
        packed.refused.length > 0
          ? undefined
          : spare > 0
            ? `Yes, ${spare} m spare on the long side.`
            : "Yes, with no spare on the long side.";
      expect(yes?.message).toBe(expectedYes);
      // The same refusals: the spaces drawn outside the plot are the ones the shared packing refuses, in the fit check's words.
      expect(converted.unplaced).toEqual(
        [...packed.refused]
          .sort((a, b) => a.index - b.index)
          .map((r) => (option.spaces[r.index] as { name: string }).name),
      );
      const refusals = findings.filter((f) => f.level === "refuse").map((f) => f.message);
      for (const r of packed.refused)
        expect(refusals.some((m) => m.startsWith(r.message))).toBe(true);
      expect(refusals).toHaveLength(packed.refused.length);
    }
    // Known figures: A leaves 8 m on the sample plot, and on the short plot refuses its second pitch.
    expect(packOption(plotFrame(plot), A.spaces, RUN_OFFS).spare).toBe(8);
    expect(convertOption(shortPlot, A).unplaced).toEqual(["Pitch 40 x 20"]);
  });

  it("draws a turned room with its sides swapped and the same length as the packing", () => {
    const narrowPlot: PlanPlot = { w: 100, d: 12, bearingDeg: 90 };
    const turnedRoom: PositionedOption = {
      key: "T",
      label: "Turned room",
      spaces: [{ kind: "reception", name: "Hall", w: 8, d: 18 }],
    };
    const packed = packOption(plotFrame(narrowPlot), turnedRoom.spaces, RUN_OFFS);
    expect(packed.placed[0]).toMatchObject({ turned: true, along: 18, across: 8 });
    const { model, alongUsed } = convertOption(narrowPlot, turnedRoom);
    expect(alongUsed).toBe(18);
    expect(model.spaces[0]?.rect).toEqual([0, 0, 18, 8]);
    expect(model.spaces[0]?.rotation).toBe(0);
  });

  it("marks a pitch right to its edge so the lines are the size typed", () => {
    const model = toVenueModel(plot, B);
    expect(model.spaces.find((s) => s.name === "Pitch 60 x 40")?.spec).toEqual({ inset: 0 });
    expect(model.spaces.find((s) => s.name === "Padel 1")?.spec).toBeUndefined();
  });

  it("gives the same ids and the same model on every run", () => {
    for (const option of sample) {
      const first = toVenueModel(plot, option);
      const second = toVenueModel(plot, option);
      expect(second).toEqual(first);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    }
    const ids = toVenueModel(plot, B).spaces.map((s) => s.id);
    expect(ids).toEqual(["B-s1", "B-s1-p1", "B-s1-p2", "B-s2", "B-s3", "B-s4"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("does not change what it is given", () => {
    const before = JSON.stringify(B);
    toVenueModel(plot, B);
    expect(JSON.stringify(B)).toBe(before);
  });

  it("is the same on a plot given with its sides the other way round", () => {
    const turnedPlot: PlanPlot = { w: 60, d: 100, bearingDeg: 90 };
    expect(toVenueModel(turnedPlot, B)).toEqual(toVenueModel(plot, B));
  });
});

describe("an option that does not fit", () => {
  const tooMany: PositionedOption = {
    key: "A",
    label: "Football first plus a third pitch",
    spaces: [...A.spaces, pitch("Third pitch", 40, 20)],
  };

  it("still returns the model, and the venue checks show the failure", () => {
    const { model, unplaced } = convertOption(plot, tooMany);
    expect(unplaced).toEqual(["Third pitch"]);
    const third = model.spaces.find((s) => s.name === "Third pitch");
    expect(third).toBeDefined();
    const failure = fails(model);
    expect(failure.map((f) => f.message)).toEqual(["Third pitch crosses the plot's edge"]);
    expect(failure[0]?.spaceId).toBe(third?.id);
    // The spaces that did fit are still where they were.
    expect(model.spaces.find((s) => s.name === "Pitch 60 x 40")?.rect).toEqual([3, 3, 60, 40]);
    // The drawing's extent grows to hold it, and the model still parses.
    expect(model.plot.size[0]).toBeGreaterThan(100);
    expect(parseVenueModel(model).ok).toBe(true);
  });

  it("carries the fit check's own refusal in the notes, with the concept line last", () => {
    const { notes } = convertOption(plot, tooMany);
    expect(notes.some((n) => n.includes("needs 118 m") && n.includes("the plot is 100 m"))).toBe(
      true,
    );
    expect(notes).toContain(
      "Third pitch did not fit, so it is drawn outside the plot to show that it crosses the plot's edge.",
    );
    expect(notes.at(-1)).toBe(CONCEPT_LINE);
    expect(notes.filter((n) => n === CONCEPT_LINE)).toHaveLength(1);
    expect(fitOption(plot, tooMany).some((f) => f.level === "refuse")).toBe(true);
  });

  it("shows a failure even when the space is short of the plot by less than its run-off", () => {
    // The big pitch takes 66 m and the small one 26 m turned: 92 m, so a 91 m plot is short by 1 m, less than the 3 m run-off.
    const shortPlot: PlanPlot = { w: 91, d: 60, bearingDeg: 90 };
    const { model, unplaced } = convertOption(shortPlot, A);
    expect(unplaced).toEqual(["Pitch 40 x 20"]);
    expect(fails(model).map((f) => f.message)).toEqual(["Pitch 40 x 20 crosses the plot's edge"]);
  });

  it("refuses a space too wide for the plot, and shows it outside", () => {
    const wide: PositionedOption = { key: "W", label: "Wide", spaces: [pitch("Huge", 120, 80)] };
    const { model, unplaced, notes } = convertOption(plot, wide);
    expect(unplaced).toEqual(["Huge"]);
    expect(fails(model)).toHaveLength(1);
    expect(notes.some((n) => n.includes("needs"))).toBe(true);
  });

  it("leaves a space with no real size out of the model and says so", () => {
    const bad: PositionedOption = {
      key: "Z",
      label: "Bad",
      spaces: [{ kind: "padel", name: "Broken court", w: 0, d: 10 }, padel(1)],
    };
    const { model, notes } = convertOption(plot, bad);
    expect(model.spaces.map((s) => s.name)).toEqual(["Padel 1"]);
    expect(model.spaces[0]?.id).toBe("Z-s2");
    expect(notes.some((n) => n.startsWith("Broken court: its size is not a real length"))).toBe(
      true,
    );
  });
});

describe("places given by the person, and other shapes", () => {
  it("uses the places the person gave when every space has one", () => {
    const placed: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...padel(1), x: 5, y: 5 },
        { ...padel(2), x: 30, y: 40 },
        { ...clubhouse, x: 60, y: 10 },
      ],
    };
    const { model, alongUsed } = convertOption(plot, placed);
    expect(alongUsed).toBeNull();
    expect(model.spaces.map((s) => s.rect)).toEqual([
      [5, 5, 20, 10],
      [30, 40, 20, 10],
      [60, 10, 12, 10],
    ]);
    expect(fails(model)).toEqual([]);
  });

  it("shows a space the person put outside the plot as a failure", () => {
    const placed: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...padel(1), x: 95, y: 5 },
        { ...padel(2), x: 30, y: 40 },
      ],
    };
    const model = toVenueModel(plot, placed);
    expect(fails(model).map((f) => f.message)).toEqual(["Padel 1 crosses the plot's edge"]);
  });

  it("splits a turned pitch the way it lies, parts inside the whole", () => {
    // A 40 x 60 pitch is 46 m by 66 m with its run-off: on a 50 m wide plot it can only lie turned a quarter.
    const narrow: PlanPlot = { w: 100, d: 50, bearingDeg: null };
    const upright: PositionedOption = { key: "U", label: "Up", spaces: [pitch("Up", 40, 60, 2)] };
    const m = toVenueModel(narrow, upright);
    expect(fails(m)).toEqual([]);
    const up = m.spaces.find((s) => s.name === "Up");
    expect(up?.rotation).toBe(90);
    const halves = m.spaces.filter((s) => s.parentId === up?.id);
    expect(halves).toHaveLength(2);
    expect(halves[0]?.rect[2]).toBe(halves[1]?.rect[2]);
    expect(insidePlot(m)).toBe(true);
  });

  it("does not turn a pitch that already fits, and refuses one that fits neither way", () => {
    const split: PositionedOption = { key: "S", label: "Split", spaces: [pitch("Big", 60, 40, 2)] };
    const fine = toVenueModel({ w: 100, d: 50 }, split);
    expect(fine.spaces.find((s) => s.name === "Big")?.rotation).toBe(0);
    expect(fails(fine)).toEqual([]);
    expect(fails(toVenueModel({ w: 100, d: 44 }, split)).length).toBeGreaterThan(0);
  });

  it("splits into more than two parts and draws a room in its own building", () => {
    const hall: PositionedOption = {
      key: "H",
      label: "Hall",
      spaces: [
        { kind: "multi-use", name: "Sports hall", w: 34, d: 20, parts: 3 },
        { kind: "unknown-thing", name: "Clubhouse", w: 10, d: 8 },
      ],
    };
    const model = toVenueModel(plot, hall);
    expect(fails(model)).toEqual([]);
    const parts = model.spaces.filter((s) => s.parentId === "H-s1");
    expect(parts.map((p) => p.name)).toEqual([
      "Sports hall, part 1",
      "Sports hall, part 2",
      "Sports hall, part 3",
    ]);
    expect(parts.every((p) => p.buildingId === "H-b1" && p.level === 0)).toBe(true);
    expect(model.buildings.map((b) => b.id)).toEqual(["H-b1", "H-b2"]);
    expect(model.buildings[0]?.levels[0]?.height).toBe(7);
    expect(model.spaces.find((s) => s.name === "Clubhouse")?.kind).toBe("reception");
    expect(parseVenueModel(model).ok).toBe(true);
  });

  it("draws a turned room with its sides swapped, never rotated", () => {
    const rooms: PositionedOption = {
      key: "R",
      label: "Rooms",
      spaces: [
        { kind: "multi-use", name: "Hall", w: 34, d: 20 },
        { kind: "multi-use", name: "Second hall", w: 34, d: 20 },
        { kind: "multi-use", name: "Third hall", w: 34, d: 20 },
      ],
    };
    const model = toVenueModel({ w: 100, d: 50 }, rooms);
    expect(model.spaces.every((s) => s.rotation === 0)).toBe(true);
    expect(parseVenueModel(model).ok).toBe(true);
    expect(fails(model)).toEqual([]);
  });

  it("derives the plan's up from the plot's bearing and sanitises ids", () => {
    expect(toVenueModel({ w: 100, d: 60, bearingDeg: 90 }, A).plot.bearingDeg).toBe(0);
    expect(toVenueModel({ w: 100, d: 60, bearingDeg: 0 }, A).plot.bearingDeg).toBe(270);
    expect(toVenueModel({ w: 100, d: 60, bearingDeg: null }, A).plot.bearingDeg).toBe(0);
    const odd = toVenueModel(plot, { ...B, key: "Option B / v2" });
    expect(odd.spaces[0]?.id).toBe("Option-B-v2-s1");
    expect(parseVenueModel(odd).ok).toBe(true);
    expect(odd.name).toBe("Planned venue, option Option B / v2");
  });

  it("names the venue, takes a pin, and leaves out the entrance on request", () => {
    const named = toVenueModel(plot, B, { name: "Al Ain North", pin: { lat: 24.26, lng: 55.7 } });
    expect(named.name).toBe("Al Ain North, option B");
    expect(named.plot.pin).toEqual({ lat: 24.26, lng: 55.7 });
    expect(named.gates).toHaveLength(1);
    expect(toVenueModel(plot, B, { gate: false }).gates).toEqual([]);
  });

  it("says nothing of approval, safety or compliance, and uses no em dash", () => {
    const text = JSON.stringify([
      ...sample.map((o) => toVenueModel(plot, o)),
      convertOption(plot, { ...A, spaces: [...A.spaces, pitch("Third pitch", 40, 20)] }).notes,
    ]);
    expect(text).not.toMatch(/approved|certified|\bsafe\b|compliant/i);
    expect(text).not.toContain("—");
  });
});
