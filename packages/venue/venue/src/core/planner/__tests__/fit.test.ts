import { describe, expect, it } from "vitest";
import { capacityOf, fitOption, withConceptLine, type PositionedOption } from "../fit";
import { SET_IN_YOUR_RULE_SET, ruleSetFrom } from "../rules";
import { CONCEPT_LINE } from "../types";
import type { PlanFinding, PlanPlot } from "../types";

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

const by = (list: PlanFinding[], level: PlanFinding["level"]) =>
  list.filter((f) => f.level === level);
const fitLine = (list: PlanFinding[]) => list.find((f) => f.message.startsWith("Yes"));

describe("fit checks on the sample plot (P1)", () => {
  it("option A fits with 8 m spare on the long side", () => {
    const out = fitOption(plot, A);
    expect(fitLine(out)).toMatchObject({
      level: "ok",
      message: "Yes, 8 m spare on the long side.",
      about: "Option A",
    });
    expect(by(out, "refuse")).toEqual([]);
  });

  it("options B and C fit as well", () => {
    for (const option of [B, C]) {
      const out = fitOption(plot, option);
      expect(by(out, "refuse")).toEqual([]);
      expect(fitLine(out)?.message).toMatch(/^Yes, \d+(\.\d+)? m spare on the long side\.$/);
    }
  });

  it("works out the spare of B and C by the documented packing", () => {
    // B: the 60 x 40 pitch takes 66 m with its run-off; both courts and the clubhouse sit in the 14 m beside it: 34 m spare.
    expect(fitLine(fitOption(plot, B))?.message).toBe("Yes, 34 m spare on the long side.");
    // C: a pitch is 26 m turned and 46 m across, so the second opens a second strip: 52 m. Two padel courts sit in the 14 m
    // beside the pitches (20 m long each, one per strip); the third court opens a strip of 10 m (turned) and the clubhouse
    // sits beside it: 62 m used, 38 m spare.
    expect(fitLine(fitOption(plot, C))?.message).toBe("Yes, 38 m spare on the long side.");
  });

  it("refuses a third pitch in option A with the deciding figure (118 m, the plot is 100 m)", () => {
    const third: PositionedOption = {
      ...A,
      spaces: [
        pitch("Pitch 60 x 40", 60, 40, 2),
        pitch("Pitch 40 x 20", 40, 20),
        pitch("Third pitch 40 x 20", 40, 20),
        clubhouse,
      ],
    };
    const out = fitOption(plot, third);
    const refused = by(out, "refuse");
    expect(refused).toHaveLength(1);
    expect(
      refused[0]?.message.startsWith("A third 40 x 20 pitch needs 118 m; the plot is 100 m"),
    ).toBe(true);
    expect(refused[0]?.message).toContain("18 m short");
    expect(refused[0]?.message).toContain("3 m run-off all round");
    expect(refused[0]?.source).toContain("Sample rule value");
    // No "Yes" line when something is refused.
    expect(fitLine(out)).toBeUndefined();
  });

  it("refuses a space wider than the plot with the width it needs", () => {
    const out = fitOption(plot, {
      key: "X",
      label: "Too wide",
      spaces: [pitch("Big pitch", 110, 70)],
    });
    expect(by(out, "refuse")[0]?.message).toBe(
      "A first 110 x 70 pitch needs 76 m across; the plot is 60 m across (3 m run-off all round included).",
    );
  });

  it("does not change the answer when the plot is given with its sides the other way round", () => {
    const out = fitOption({ w: 60, d: 100, bearingDeg: 90 }, A);
    expect(fitLine(out)?.message).toBe("Yes, 8 m spare on the long side.");
  });
});

describe("rule size check (P1, P2)", () => {
  const padelOf = (w: number, d: number): PositionedOption => ({
    key: "P",
    label: "Padel",
    spaces: [{ kind: "padel", name: "Court", w, d }],
  });

  it("warns, naming the source, the figure and the date, when a space is under its rule size", () => {
    const out = fitOption(plot, padelOf(18, 9));
    const warn = by(out, "warn").find((f) => f.about === "Court");
    expect(warn?.source).toBe("International Padel Federation");
    expect(warn?.message).toContain("18 x 9 m");
    expect(warn?.message).toContain("20 x 10 m");
    expect(warn?.message).toContain("2026-11-16");
  });

  it("is ok when the size is met, even turned a quarter turn", () => {
    for (const [w, d] of [
      [20, 10],
      [10, 20],
      [22, 12],
    ] as const) {
      const out = fitOption(plot, padelOf(w, d));
      expect(by(out, "warn").filter((f) => f.about === "Court")).toEqual([]);
      expect(out.find((f) => f.about === "Court")?.level).toBe("ok");
    }
  });

  it("checks a pool's length only, since the rule gives no width", () => {
    const pool = (w: number): PositionedOption => ({
      key: "S",
      label: "Pool",
      spaces: [{ kind: "pool-hall", name: "Pool", w, d: 12 }],
    });
    expect(fitOption(plot, pool(25)).find((f) => f.about === "Pool")).toMatchObject({
      level: "ok",
      source: "World Aquatics",
    });
    const short = fitOption(plot, pool(20)).find((f) => f.about === "Pool");
    expect(short?.level).toBe("warn");
    expect(short?.message).toContain("25 m long");
  });

  it("checks the tennis court with its club-play clear zone (34.75 x 17.07 m)", () => {
    const out = fitOption(plot, {
      key: "T",
      label: "Tennis",
      spaces: [{ kind: "tennis", name: "Court", w: 23.77, d: 10.97 }],
    });
    const warn = out.find((f) => f.about === "Court");
    expect(warn?.level).toBe("warn");
    expect(warn?.message).toContain("34.75 x 17.07 m");
    expect(warn?.source).toBe("ITF");
  });

  it("says Set in your rule set, with no number, for a pitch kind with no rule", () => {
    const out = fitOption(plot, A);
    const line = out.find((f) => f.about === "Pitch 60 x 40");
    expect(line).toMatchObject({ level: "ok", source: null });
    expect(line?.message).toContain(SET_IN_YOUR_RULE_SET);
    expect((line?.message ?? "").replace("Pitch 60 x 40", "")).not.toMatch(/\d/);
    // The clubhouse is not a place for sessions, so it gets no size line at all.
    expect(out.find((f) => f.about === "Clubhouse")).toBeUndefined();
  });

  it("uses a loaded rule set in place of the sample", () => {
    const loaded = ruleSetFrom({
      source: "National federation",
      readOn: "2027-01-05",
      sizes: { football: { w: 65, d: 45, note: "youth format" } },
    });
    const out = fitOption(plot, A, { sets: [loaded as NonNullable<typeof loaded>] });
    const warn = out.find((f) => f.about === "Pitch 60 x 40");
    expect(warn?.level).toBe("warn");
    expect(warn?.source).toBe("National federation");
    expect(warn?.message).toContain("65 x 45 m");
  });
});

describe("sun guidance", () => {
  it("warns on every sample option: the main pitch's long side runs east to west", () => {
    for (const option of [A, B]) {
      const sun = fitOption(plot, option).find((f) => /low sun/.test(f.message));
      expect(sun).toBeDefined();
      expect(sun).toMatchObject({ level: "warn", source: null });
      expect(sun?.message).toContain("Turning it does not fit the plot.");
      expect(sun?.message).toContain("Guidance, not a rule");
    }
  });

  it("is not made when no pitch is in the option, or the plot has no bearing", () => {
    const courts: PositionedOption = { key: "D", label: "Courts", spaces: [padel(1), padel(2)] };
    expect(fitOption(plot, courts).some((f) => /sun/.test(f.message))).toBe(false);
    const noBearing = fitOption({ w: 100, d: 60 }, A);
    expect(noBearing.some((f) => /low sun/.test(f.message))).toBe(false);
    expect(noBearing.find((f) => /sun check/.test(f.message))?.level).toBe("ok");
  });

  it("stays quiet when the long side runs north to south or near it", () => {
    for (const bearing of [0, 20, 160, 180, 340]) {
      expect(
        fitOption({ w: 100, d: 60, bearingDeg: bearing }, A).some((f) => /low sun/.test(f.message)),
      ).toBe(false);
    }
    for (const bearing of [60, 90, 120, 270, 240]) {
      expect(
        fitOption({ w: 100, d: 60, bearingDeg: bearing }, A).some((f) => /low sun/.test(f.message)),
      ).toBe(true);
    }
  });

  it("packs a lone pitch turned for the shortest length, so its long side then runs across the plot", () => {
    const wide: PlanPlot = { w: 100, d: 80, bearingDeg: 90 };
    const one: PositionedOption = {
      key: "E",
      label: "One pitch",
      spaces: [pitch("Pitch", 60, 40)],
    };
    // On 100 x 80 the pitch is packed turned for the shortest length (46 m along), so its long side runs across: north to south.
    expect(fitOption(wide, one).some((f) => /low sun/.test(f.message))).toBe(false);
  });
});

describe("run-off zones (E9)", () => {
  it("finds none crossing in the packed sample options", () => {
    for (const option of [A, B, C]) {
      const out = fitOption(plot, option);
      expect(by(out, "warn").some((f) => /run-off/.test(f.message))).toBe(false);
      expect(
        out.some((f) => f.message === "No run-off crosses another space or the edge of the plot."),
      ).toBe(true);
    }
  });

  it("flags two run-offs that overlap on a placed layout", () => {
    const placed: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...pitch("Pitch 1", 40, 20), x: 0, y: 0 },
        { ...pitch("Pitch 2", 40, 20), x: 42, y: 0 },
      ],
    };
    const out = fitOption(plot, placed);
    const crossings = out.filter((f) => /crosses/.test(f.message));
    expect(crossings).toHaveLength(1);
    expect(crossings[0]?.level).toBe("warn");
    expect(crossings[0]?.message).toContain("3 m run-off of Pitch 1 crosses Pitch 2");
    expect(by(out, "refuse")).toEqual([]);
  });

  it("accepts pitches placed 6 m apart, and flags a run-off over a neighbour's body or past the plot edge", () => {
    const apart: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...pitch("Pitch 1", 40, 20), x: 3, y: 3 },
        { ...pitch("Pitch 2", 40, 20), x: 49, y: 3 },
      ],
    };
    expect(
      fitOption(plot, apart).some((f) => /m run-off of .* (crosses|reaches)/.test(f.message)),
    ).toBe(false);

    const overBody: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...pitch("Pitch 1", 40, 20), x: 3, y: 3 },
        { ...padel(1), x: 44, y: 3 },
      ],
    };
    expect(
      fitOption(plot, overBody).some((f) => /run-off of Pitch 1 crosses Padel 1/.test(f.message)),
    ).toBe(true);

    const edge: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [{ ...pitch("Pitch 1", 40, 20), x: 0, y: 0 }],
    };
    expect(fitOption(plot, edge).some((f) => /past the edge of the plot/.test(f.message))).toBe(
      true,
    );
  });

  it("refuses placed spaces that overlap or sit outside the plot", () => {
    const bad: PositionedOption = {
      key: "P",
      label: "Placed",
      spaces: [
        { ...padel(1), x: 0, y: 0 },
        { ...padel(2), x: 10, y: 5 },
        { ...padel(3), x: 95, y: 0 },
      ],
    };
    const refused = by(fitOption(plot, bad), "refuse").map((f) => f.message);
    expect(refused.some((m) => /Padel 1 and Padel 2 overlap/.test(m))).toBe(true);
    expect(refused.some((m) => /Padel 3 sits outside the plot/.test(m))).toBe(true);
  });
});

describe("withConceptLine", () => {
  it("appends the concept line once, last", () => {
    expect(withConceptLine(["a"])).toEqual(["a", CONCEPT_LINE]);
    expect(withConceptLine(["a", CONCEPT_LINE])).toEqual(["a", CONCEPT_LINE]);
    expect(withConceptLine([CONCEPT_LINE, "a", CONCEPT_LINE])).toEqual(["a", CONCEPT_LINE]);
    expect(withConceptLine([])).toEqual([CONCEPT_LINE]);
  });
});

describe("words of the findings", () => {
  it("never says approved, certified or safe, and uses no em dash", () => {
    for (const option of [A, B, C]) {
      for (const f of fitOption(plot, option)) {
        expect(f.message).not.toMatch(/approved|certified|\bsafe\b/i);
        expect(f.message).not.toContain("—");
      }
    }
  });
});

describe("capacity per space (P1)", () => {
  const places = { "football:60x40": 14, "football:40x20": 12, padel: 4 };
  const base = { placesPerSession: places, hoursPerWeek: 40, bookedPercent: 70 };
  const cautious = { placesPerSession: places, hoursPerWeek: 40, bookedPercent: 50 };

  it("reproduces the base sessions and places of the brief: 84 / 56 / 56 and 1,120 / 784 / 672", () => {
    const football = (o: PositionedOption) => capacityOf(o, base).byKind["football"];
    expect(football(A)).toMatchObject({ sessionsPerWeek: 84, placesPerWeek: 1120 });
    expect(football(B)).toMatchObject({ sessionsPerWeek: 56, placesPerWeek: 784 });
    expect(football(C)).toMatchObject({ sessionsPerWeek: 56, placesPerWeek: 672 });
  });

  it("reproduces the cautious football sessions: 60 / 40 / 40", () => {
    const sessions = (o: PositionedOption) =>
      capacityOf(o, cautious).byKind["football"]?.sessionsPerWeek;
    expect([A, B, C].map(sessions)).toEqual([60, 40, 40]);
  });

  it("counts padel hours apart from football sessions: 56 and 84 at the base case", () => {
    expect(capacityOf(A, base).byKind["padel"]).toBeUndefined();
    expect(capacityOf(B, base).byKind["padel"]?.sessionsPerWeek).toBe(56);
    expect(capacityOf(C, base).byKind["padel"]?.sessionsPerWeek).toBe(84);
  });

  it("counts a split pitch as its parts and leaves the clubhouse out", () => {
    const cap = capacityOf(A, base);
    expect(cap.lines.map((l) => [l.name, l.units])).toEqual([
      ["Pitch 60 x 40", 2],
      ["Pitch 40 x 20", 1],
    ]);
    expect(cap.units).toBe(3);
    expect(cap.lines[0]).toMatchObject({
      placesPerSession: 14,
      sessionsPerWeek: 56,
      placesPerWeek: 784,
    });
    expect(cap.lines[1]).toMatchObject({
      placesPerSession: 12,
      sessionsPerWeek: 28,
      placesPerWeek: 336,
    });
  });

  it("gives null, never zero, for what it was not told", () => {
    const none = capacityOf(A, { placesPerSession: {} });
    expect(none.sessionsPerWeek).toBeNull();
    expect(none.placesPerWeek).toBeNull();
    expect(none.lines.every((l) => l.placesPerSession === null && l.sessionsPerWeek === null)).toBe(
      true,
    );
    const noPlaces = capacityOf(A, {
      placesPerSession: { padel: 4 },
      hoursPerWeek: 40,
      bookedPercent: 70,
    });
    expect(noPlaces.sessionsPerWeek).toBe(84);
    expect(noPlaces.placesPerWeek).toBeNull();
  });

  it("falls back from kind and size to the kind alone", () => {
    const cap = capacityOf(A, {
      placesPerSession: { football: 10 },
      hoursPerWeek: 40,
      bookedPercent: 100,
    });
    expect(cap.placesPerWeek).toBe(80 * 10 + 40 * 10);
  });
});

describe("bad input and futsal sizes (P1)", () => {
  it("refuses a space with no real size instead of saying yes", () => {
    const bad: PositionedOption = {
      key: "X",
      label: "Bad",
      spaces: [{ kind: "football", name: "Pitch", w: Number.NaN, d: 40 }],
    };
    const out = fitOption(plot, bad);
    expect(out.some((f) => f.level === "refuse" && f.about === "Pitch")).toBe(true);
    expect(
      out.some((f) => f.message.startsWith("Yes") && f.level === "ok" && f.about === "Pitch"),
    ).toBe(false);
  });

  it("accepts a futsal pitch inside the FIFA range, not only 40 x 20", () => {
    const o: PositionedOption = {
      key: "F",
      label: "Futsal",
      spaces: [{ kind: "futsal", name: "Pitch", w: 30, d: 18 }],
    };
    const out = fitOption(plot, o);
    expect(out.filter((f) => f.level === "warn" && f.source === "FIFA futsal laws")).toEqual([]);
  });
});
