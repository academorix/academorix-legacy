import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  NO_EVIDENCE,
  parseAssumptions,
  parseEvidence,
  parseName,
  parseOptions,
  parsePlot,
} from "../functions/plan-input.function";
import { SAMPLE } from "../../../__tests__/test-world";
import { holdsAPerson } from "../functions/text-guard.function";

/*
 * What a plan may hold (P3): real sizes, whole minor units, short words with no person in them, and no key the service
 * does not know. Pure: no database.
 */

/** The stable code of the error a call throws, or "ok". */
function codeOf(f: () => unknown): string {
  try {
    f();
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
}

describe("words never hold a person", () => {
  it("refuses a reference to a child, an address, a link, a phone, a birth date", () => {
    for (const t of [
      "ATH-•••• 7731",
      "ath_01hx0000000000000000000000",
      "ahmed@example.com",
      "https://example.com/plan",
      "www.example.com",
      "call +971 50 123 4567",
      "0501234567",
      "Layla born 12/03/2015",
      "date of birth 2015-03-12",
      "@layla_khan",
    ])
      expect({ t, person: holdsAPerson(t) }).toEqual({ t, person: true });
  });

  it("keeps places, seasons, ages and plain dates", () => {
    for (const t of [
      "Al Ain North, new site",
      "Option A, two pitches",
      "U10 Boys",
      "Season 2026 2027",
      "Season 2026-2027",
      "Ages 12 13 14 15",
      "Read on 2026-11-20",
      "60 x 40 pitch",
    ])
      expect({ t, person: holdsAPerson(t) }).toEqual({ t, person: false });
  });
});

describe("a plan's name", () => {
  it("is trimmed and kept", () => {
    expect(parseName("  Al Ain   North  ")).toBe("Al Ain North");
  });
  it("is refused when empty, long, not text or naming a person", () => {
    expect(codeOf(() => parseName(""))).toBe("planner_invalid_input");
    expect(codeOf(() => parseName("x".repeat(81)))).toBe("planner_invalid_input");
    expect(codeOf(() => parseName(42))).toBe("planner_invalid_input");
    expect(codeOf(() => parseName("Plan for layla@example.com"))).toBe("planner_person_in_text");
  });
});

describe("the plot", () => {
  it("keeps real lengths and rounds to centimetres", () => {
    expect(parsePlot({ w: 100.004, d: 60, bearingDeg: 90 })).toEqual({
      w: 100,
      d: 60,
      bearingDeg: 90,
    });
    expect(parsePlot({ w: 100, d: 60 })).toEqual({ w: 100, d: 60, bearingDeg: null });
  });
  it("refuses sizes that are not real numbers", () => {
    for (const bad of [
      { w: 0, d: 60 },
      { w: -5, d: 60 },
      { w: Number.NaN, d: 60 },
      { w: Number.POSITIVE_INFINITY, d: 60 },
      { w: "100", d: 60 },
      { w: 100 },
      { w: 100, d: 60, bearingDeg: 400 },
      { w: 100, d: 60, owner: "someone" },
      null,
      [],
    ])
      expect({ bad, code: codeOf(() => parsePlot(bad)) }).toEqual({
        bad,
        code: "planner_invalid_input",
      });
  });
});

describe("the plot step: traced, from a site plan or typed (ACA-3919)", () => {
  /** A 100 x 60 m plot in Al Ain, long side east to west, as corners clicked on the satellite view. */
  const M = (6_371_008.8 * Math.PI) / 180;
  const lat0 = 24.2075;
  const lng0 = 55.7447;
  const kx = M * Math.cos((lat0 * Math.PI) / 180);
  const TRACE = [
    [-50, -30],
    [50, -30],
    [50, 30],
    [-50, 30],
  ].map(([x, y]) => ({ lat: lat0 + y! / M, lng: lng0 + x! / kx }));

  it("works out the sizes from a satellite trace and ignores sizes the client sent", () => {
    const out = parsePlot({
      source: "satellite",
      trace: TRACE,
      w: 5,
      d: 5,
      bearingDeg: 0,
      areaSqm: 1,
    });
    expect(out.source).toBe("satellite");
    expect(out.w).toBeCloseTo(100, 0);
    expect(out.d).toBeCloseTo(60, 0);
    expect(out.bearingDeg).toBeCloseTo(90, 0);
    expect(out.areaSqm).toBeGreaterThan(5990);
    expect(out.areaSqm).toBeLessThan(6010);
    expect(out.trace).toHaveLength(4);
  });

  it("keeps rented and gates on any plot", () => {
    expect(parsePlot({ w: 100, d: 60, rented: true, gates: 2 })).toEqual({
      w: 100,
      d: 60,
      bearingDeg: null,
      rented: true,
      gates: 2,
    });
    expect(parsePlot({ source: "satellite", trace: TRACE, rented: false, gates: 0 })).toMatchObject(
      {
        rented: false,
        gates: 0,
      },
    );
  });

  it("keeps the uploaded site plan with the sizes measured on it", () => {
    const file = newPublicId("file");
    expect(parsePlot({ source: "site_plan", sitePlanFileId: file, w: 80, d: 40 })).toEqual({
      w: 80,
      d: 40,
      bearingDeg: null,
      source: "site_plan",
      sitePlanFileId: file,
    });
  });

  it("refuses a trace that can't be a plot, and fields that belong to another source", () => {
    const file = newPublicId("file");
    for (const bad of [
      { source: "satellite" },
      { source: "satellite", trace: TRACE.slice(0, 2) },
      { source: "satellite", trace: [TRACE[0], TRACE[2], TRACE[1], TRACE[3]] },
      { source: "satellite", trace: [...TRACE.slice(0, 3), { lat: 95, lng: 0 }] },
      { source: "satellite", trace: TRACE.map((c) => ({ ...c, label: "gate by the school" })) },
      { source: "satellite", trace: TRACE, sitePlanFileId: file },
      { source: "site_plan", w: 80, d: 40 },
      { source: "site_plan", sitePlanFileId: "not-a-file", w: 80, d: 40 },
      { source: "site_plan", sitePlanFileId: file, w: 80 },
      { source: "typed", w: 80, d: 40, trace: TRACE },
      { w: 80, d: 40, sitePlanFileId: file },
      { source: "drone", w: 80, d: 40 },
      { w: 80, d: 40, rented: "yes" },
      { w: 80, d: 40, gates: 21 },
      { w: 80, d: 40, gates: 1.5 },
    ])
      expect({ bad, code: codeOf(() => parsePlot(bad)) }).toEqual({
        bad,
        code: "planner_invalid_input",
      });
  });
});

describe("the options", () => {
  it("keeps A and B in order with their spaces", () => {
    const out = parseOptions([...SAMPLE.options].reverse());
    expect(out.map((o) => o.key)).toEqual(["A", "B"]);
    expect(out[0]!.spaces[0]).toEqual({
      kind: "football",
      name: "Main pitch",
      w: 60,
      d: 40,
      parts: 2,
    });
    expect(out[0]!.spaces[1]).toEqual({ kind: "futsal", name: "Small pitch", w: 40, d: 20 });
  });
  it("accepts none (a plot alone is a plan)", () => {
    expect(parseOptions([])).toEqual([]);
  });
  it("refuses a fourth option, a repeated key and an unknown key", () => {
    const o = (key: string) => ({ key, label: "x", spaces: [] });
    expect(codeOf(() => parseOptions([o("A"), o("B"), o("C"), o("A")]))).toBe(
      "planner_invalid_input",
    );
    expect(codeOf(() => parseOptions([o("A"), o("A")]))).toBe("planner_invalid_input");
    expect(codeOf(() => parseOptions([o("D")]))).toBe("planner_invalid_input");
  });
  it("refuses a space that is not a real size or kind", () => {
    const one = (space: unknown) => [{ key: "A", label: "x", spaces: [space] }];
    const ok = { kind: "football", name: "Pitch", w: 60, d: 40 };
    expect(codeOf(() => parseOptions(one(ok)))).toBe("ok");
    for (const bad of [
      { ...ok, w: 0 },
      { ...ok, d: Number.NaN },
      { ...ok, w: 5000 },
      { ...ok, kind: "moonbase" },
      { ...ok, parts: 0 },
      { ...ok, parts: 2.5 },
      { ...ok, notes: "hi" },
    ])
      expect({ bad, code: codeOf(() => parseOptions(one(bad))) }).toEqual({
        bad,
        code: "planner_invalid_input",
      });
  });
  it("refuses a label or a space name that names a person", () => {
    expect(
      codeOf(() =>
        parseOptions([
          { key: "A", label: "Layla's option ath_01hx0000000000000000000000", spaces: [] },
        ]),
      ),
    ).toBe("planner_person_in_text");
    expect(
      codeOf(() =>
        parseOptions([
          {
            key: "A",
            label: "x",
            spaces: [{ kind: "football", name: "call 0501234567", w: 60, d: 40 }],
          },
        ]),
      ),
    ).toBe("planner_person_in_text");
  });
});

describe("the assumptions", () => {
  it("keeps the academy's own figures as given", () => {
    expect(parseAssumptions(SAMPLE.assumptions)).toEqual(SAMPLE.assumptions);
    expect(parseAssumptions({})).toEqual({});
    expect(parseAssumptions({ membershipPerMonth: 35_000 })).toEqual({
      membershipPerMonth: 35_000,
    });
  });
  it("money is whole minor units, shares are whole percents", () => {
    for (const bad of [
      { membershipPerMonth: 350.5 },
      { hirePricePerHour: -1 },
      { lessonPricePerPlace: "60" },
      { padelLessonSharePercent: 120 },
      { scenarios: { base: { hoursBookedPercent: 60.5, placesFilledPercent: 70 } } },
      { scenarios: { wild: { hoursBookedPercent: 60, placesFilledPercent: 70 } } },
      { costs: { groundRent: 1.5 } },
      { setUp: { Z: 100 } },
      { placesPerSession: { moonbase: 10 } },
      { bookableHours: [{ weekday: 9, from: "08:00", to: "20:00" }] },
      { bookableHours: [{ weekday: 1, from: "8am", to: "20:00" }] },
      { currency: "dirham" },
    ])
      expect({ bad, code: codeOf(() => parseAssumptions(bad)) }).toEqual({
        bad,
        code: "planner_invalid_input",
      });
  });
  it("refuses a key the service does not keep, and a source that names a person", () => {
    expect(codeOf(() => parseAssumptions({ parentName: "x" }))).toBe("planner_invalid_input");
    expect(codeOf(() => parseAssumptions({ source: "from layla@example.com" }))).toBe(
      "planner_person_in_text",
    );
  });
});

describe("the evidence of demand", () => {
  it("keeps counts and group words", () => {
    expect(parseEvidence(SAMPLE.evidence)).toEqual(SAMPLE.evidence);
    expect(
      parseEvidence({ ...SAMPLE.evidence, groups: [{ label: "U10 Boys", count: 14 }] }).groups,
    ).toEqual([{ label: "U10 Boys", count: 14 }]);
    expect(NO_EVIDENCE).toEqual({ waitingList: 0, enquiries: 0, hireRequests: 0 });
  });
  it("refuses counts that are not whole numbers, extra keys and a person in a group word", () => {
    expect(codeOf(() => parseEvidence({ waitingList: -1, enquiries: 0, hireRequests: 0 }))).toBe(
      "planner_invalid_input",
    );
    expect(codeOf(() => parseEvidence({ waitingList: 1.5, enquiries: 0, hireRequests: 0 }))).toBe(
      "planner_invalid_input",
    );
    expect(codeOf(() => parseEvidence({ ...SAMPLE.evidence, names: ["Layla"] }))).toBe(
      "planner_invalid_input",
    );
    expect(
      codeOf(() =>
        parseEvidence({ ...SAMPLE.evidence, groups: [{ label: "Layla 0501234567", count: 1 }] }),
      ),
    ).toBe("planner_person_in_text");
  });
});
