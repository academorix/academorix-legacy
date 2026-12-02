import { ADVICE_RULE, CONCEPT_LINE, SAMPLE_ASSUMPTIONS, adviseOptions } from "@academorix/venue";
import { describe, expect, it } from "vitest";

import {
  ADVICE_FIGURES,
  evidenceOrNone,
  missingFigures,
  planAdvice,
  sourcesOf,
  type StoredOption,
} from "../functions/advice.function";
import { NO_EVIDENCE } from "../functions/plan-input.function";

/*
 * Planner row P6 on the server (ACA-1310): the advice for a stored plan comes from its own stored figures only, through the
 * engine's `adviseOptions`; a plan missing a figure recommends nothing and names it, never a sample figure in its place.
 * Every answer carries the rule, the sources with their dates, the concept line last, and changes nothing. Pure.
 */

const plot = { w: 100, d: 60, bearingDeg: 90 };
const pitch = (name: string, w: number, d: number, parts?: number) => ({
  kind: parts ? "football" : "futsal",
  name,
  w,
  d,
  ...(parts ? { parts } : {}),
});
const padel = (n: number) => ({ kind: "padel", name: `Padel ${n}`, w: 20, d: 10 });
const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };

const options: StoredOption[] = [
  {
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
  },
  {
    key: "A",
    label: "Football first",
    spaces: [pitch("Pitch 60 x 40", 60, 40, 2), pitch("Pitch 40 x 20", 40, 20), clubhouse],
  },
  {
    key: "B",
    label: "Mixed",
    spaces: [pitch("Pitch 60 x 40", 60, 40, 2), padel(1), padel(2), clubhouse],
  },
];

const evidence = {
  waitingList: 31,
  enquiries: 0,
  hireRequests: 22,
  period: "last month",
  groups: [
    { label: "U10 Boys", count: 14 },
    { label: "U12 Girls", count: 9 },
  ],
};

describe("planAdvice (ACA-1310)", () => {
  it("is the engine's advice on the plan's own figures, options in key order", () => {
    const got = planAdvice({ plot, options, assumptions: SAMPLE_ASSUMPTIONS, evidence });
    const engine = adviseOptions({
      plot,
      options: [...options].sort((x, y) => x.key.localeCompare(y.key)),
      assumptions: SAMPLE_ASSUMPTIONS,
      evidence,
    });
    expect(got.recommended).toBe(engine.recommended);
    expect(got.lines).toEqual(engine.lines);
    expect(got.rule).toBe(ADVICE_RULE);
    expect(got.missingFigures).toEqual([]);
    expect(got.figuresSource).toBe(SAMPLE_ASSUMPTIONS.source);
    expect(got.requiresApproval).toBe(true);
    expect(got.lines.at(-1)).toBe(CONCEPT_LINE);
  });

  it("a plan missing figures recommends nothing, names them, and never fills them from the sample", () => {
    const { membershipPerMonth: _m, costs: _c, ...partial } = SAMPLE_ASSUMPTIONS;
    const got = planAdvice({ plot, options, assumptions: partial, evidence });
    expect(got.recommended).toBeNull();
    expect(got.missingFigures).toEqual(["membershipPerMonth", "costs"]);
    expect(got.recommendedWhy).toContain("membershipPerMonth and costs");
    expect(got.recommendedWhy).toContain("a sample figure is never used");
    expect(got.lines.join(" ")).not.toContain("AED");
    expect(got.lines.at(-1)).toBe(CONCEPT_LINE);
    expect(got.lines).toContain("Nothing is changed until you approve it.");
  });

  it("an empty plan names every figure and still recommends nothing", () => {
    expect(missingFigures({})).toEqual([...ADVICE_FIGURES]);
    expect(missingFigures(null)).toEqual([...ADVICE_FIGURES]);
    const got = planAdvice({ plot, options: [], assumptions: {}, evidence: NO_EVIDENCE });
    expect(got.recommended).toBeNull();
    expect(got.figuresSource).toBeNull();
  });

  it("the stored default evidence is no evidence: nothing is recommended, capacity is not demand", () => {
    expect(evidenceOrNone(NO_EVIDENCE)).toBeNull();
    expect(evidenceOrNone(null)).toBeNull();
    expect(
      evidenceOrNone({ ...NO_EVIDENCE, groups: [{ label: "U10 Boys", count: 0 }] }),
    ).toBeNull();
    expect(evidenceOrNone(evidence)).toEqual(evidence);
    const got = planAdvice({
      plot,
      options,
      assumptions: SAMPLE_ASSUMPTIONS,
      evidence: NO_EVIDENCE,
    });
    expect(got.recommended).toBeNull();
    expect(got.recommendedWhy).toContain("no demand evidence");
  });

  it("a refused option names its source with the date the figures were read", () => {
    const tooBig: StoredOption = {
      key: "A",
      label: "Too many courts",
      spaces: Array.from({ length: 30 }, (_, i) => padel(i + 1)),
    };
    const got = planAdvice({
      plot,
      options: [tooBig],
      assumptions: SAMPLE_ASSUMPTIONS,
      evidence,
    });
    expect(got.recommended).toBeNull();
    expect(got.refusals.length).toBeGreaterThan(0);
    for (const s of got.sources) expect(s.source.length).toBeGreaterThan(0);
    expect(
      sourcesOf([
        { level: "refuse", message: "x", source: "International Padel Federation", about: "y" },
        { level: "refuse", message: "x", source: "International Padel Federation", about: "z" },
        { level: "warn", message: "x", source: null, about: "z" },
        { level: "warn", message: "x", source: "Unknown body", about: "z" },
      ]),
    ).toEqual([
      { source: "International Padel Federation", readOn: "2026-11-16" },
      { source: "Unknown body", readOn: null },
    ]);
  });

  it("never calls a layout approved, certified or safe", () => {
    for (const assumptions of [SAMPLE_ASSUMPTIONS, {}]) {
      const text = planAdvice({ plot, options, assumptions, evidence }).lines.join(" ");
      expect(text).not.toMatch(/\b(?:approved|certified|safe|compliant)\b/i);
    }
  });
});
