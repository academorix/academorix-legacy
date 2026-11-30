import { describe, expect, it } from "vitest";
import { ADVICE_RULE, adviseOptions, type AdviceEvidence, type AdviceInput } from "../advice";
import { SAMPLE_ASSUMPTIONS } from "../economics";
import type { PositionedOption } from "../fit";
import { CONCEPT_LINE, type PlanPlot } from "../types";

/** The brief's sample plan: Al Ain North, 100 x 60 m, long side east to west. */
const plot: PlanPlot = { w: 100, d: 60, bearingDeg: 90 };

const pitch = (name: string, w: number, d: number, parts?: number) => ({
  kind: parts ? "football" : "futsal",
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

const evidence: AdviceEvidence = {
  waitingList: 31,
  enquiries: 0,
  hireRequests: 22,
  period: "last month",
  groups: [
    { label: "U10 Boys", count: 14 },
    { label: "U12 Girls", count: 9 },
    // Little ones train on the small pitch, so they are not part of the halves sentence.
    { label: "Mini Kickers", count: 8, needsHalves: false },
  ],
};

const input = (over: Partial<AdviceInput> = {}): AdviceInput => ({
  plot,
  options: [A, B, C],
  assumptions: SAMPLE_ASSUMPTIONS,
  evidence,
  ...over,
});

const note = (a: ReturnType<typeof adviseOptions>, key: string) =>
  a.notRecommended.find((n) => n.key === key)?.why;

describe("the sample plan (P6)", () => {
  const advice = adviseOptions(input());

  it("recommends B and says why with its figures", () => {
    expect(advice.recommended).toBe("B");
    expect(advice.recommendedWhy).toContain("Option B leans least on football");
    // The module's base case for B: 314 members (the brief's hand count says 313), so football is AED 251,200.00 and padel
    // AED 58,240.00 (the brief says 250,400.00 and 58,400.00); the share is 81% either way.
    expect(advice.recommendedWhy).toContain("81%");
    expect(advice.recommendedWhy).toContain("AED 251,200.00 of AED 309,440.00");
    expect(advice.recommendedWhy).toContain("Padel brings AED 58,240.00");
    expect(advice.recommendedWhy).toContain("in hours football does not use");
    expect(advice.recommendedWhy).toContain("waiting list is 31");
    expect(advice.recommendedWhy).toContain("no evidence for yet");
    expect(advice.recommendedWhy).toContain("Source: ");
  });

  it("does not recommend C: the U10 and U12 groups have no halves to train on", () => {
    expect(note(advice, "C")).toBe(
      "Option C is not recommended: without a 60 x 40 pitch your U10 Boys and U12 Girls groups have no halves to train on.",
    );
  });

  it("does not recommend A either, because it leans on football more than B", () => {
    expect(note(advice, "A")).toContain("football is 100% of its base-case income against 81%");
    expect(advice.notRecommended.map((n) => n.key)).toEqual(["A", "C"]);
  });

  it("gives the demand sentence apart from capacity, and the groups from the evidence only", () => {
    expect(advice.lines).toContain(
      "448 members is what option A can hold, not what you will get. Your waiting list is 31.",
    );
    expect(advice.lines).toContain(
      "Your waiting list by group: U10 Boys 14, U12 Girls 9, Mini Kickers 8.",
    );
    expect(advice.lines).toContain(
      "You had 22 hire requests last month; option B plans 28 hire hours a week in the base case (your figures).",
    );
  });

  it("carries the low-sun warning on every option where the fit check raises it (A and B here)", () => {
    expect(advice.warnings).toHaveLength(2);
    for (const key of ["A", "B"]) {
      expect(
        advice.warnings.some(
          (w) => w.about.startsWith(`Option ${key}:`) && /low sun/.test(w.message),
        ),
      ).toBe(true);
      expect(advice.lines.some((l) => l.startsWith(`Option ${key}:`) && /low sun/.test(l))).toBe(
        true,
      );
    }
  });

  it("changes nothing: needs approval, ends with the concept line, names its rule", () => {
    expect(advice.requiresApproval).toBe(true);
    expect(advice.conceptLine).toBe(CONCEPT_LINE);
    expect(advice.lines[advice.lines.length - 1]).toBe(CONCEPT_LINE);
    expect(advice.lines).toContain("Nothing is changed until you approve it.");
    expect(advice.rule).toBe(ADVICE_RULE);
    expect(advice.refusals).toEqual([]);
  });

  it("is the same twice and leaves the input alone", () => {
    const i = input();
    const copy = JSON.parse(JSON.stringify(i));
    expect(adviseOptions(i)).toEqual(adviseOptions(i));
    expect(i).toEqual(copy);
  });

  it("never says a layout is approved, certified, safe or compliant", () => {
    const text = [
      advice.recommendedWhy,
      ...advice.lines,
      ...advice.notRecommended.map((n) => n.why),
    ]
      .join(" ")
      .replace(/Nothing is changed until you approve it\./, "");
    expect(text).not.toMatch(/approved|certified|\bsafe\b|compliant|\u2014/i);
  });
});

describe("a bad idea is refused with its reason and source (P6)", () => {
  const third: PositionedOption = {
    ...A,
    spaces: [
      pitch("Pitch 60 x 40", 60, 40, 2),
      pitch("Pitch 40 x 20", 40, 20),
      pitch("Pitch 40 x 20 (third)", 40, 20),
      clubhouse,
    ],
  };
  const advice = adviseOptions(input({ options: [third, B, C] }));

  it("refuses a further 40 x 20 pitch: 118 m against 100 m", () => {
    expect(advice.refusals).toHaveLength(1);
    expect(advice.refusals[0]).toMatchObject({ level: "refuse" });
    expect(advice.refusals[0]?.about).toBe("Option A: Pitch 40 x 20 (third)");
    expect(advice.refusals[0]?.message).toMatch(
      /40 x 20 pitch needs 118 m; the plot is 100 m, so it is 18 m short/,
    );
    expect(
      advice.lines.some((l) => l.startsWith("Option A refused: ") && l.includes("118 m")),
    ).toBe(true);
    const source = advice.refusals[0]?.source;
    // A refusal with a source names it in the text; one without (no published figure) names none.
    expect(!source || advice.lines.some((l) => l.includes(`(source: ${source})`))).toBe(true);
  });

  it("never recommends an option that does not fit, and says why", () => {
    expect(advice.recommended).toBe("B");
    expect(note(advice, "A")).toMatch(
      /^Option A is not recommended: it was refused by the fit checks\. .*118 m/,
    );
  });

  it("says B is the only option left when the others are out", () => {
    expect(advice.recommendedWhy).toContain("Option B is the only option left after the checks.");
  });

  it("recommends nothing when every option is refused", () => {
    const tiny = adviseOptions(input({ plot: { w: 30, d: 20, bearingDeg: 0 } }));
    expect(tiny.recommended).toBeNull();
    expect(tiny.recommendedWhy).toContain("every option was refused");
    expect(tiny.notRecommended.map((n) => n.key)).toEqual(["A", "B", "C"]);
  });
});

describe("evidence decides, and its absence is said plainly (P6)", () => {
  it("recommends nothing without demand evidence, but still refuses and warns", () => {
    const advice = adviseOptions(input({ evidence: undefined }));
    expect(advice.recommended).toBeNull();
    expect(advice.recommendedWhy).toContain("no demand evidence was given");
    expect(advice.notRecommended).toEqual([]);
    expect(advice.warnings.length).toBeGreaterThan(0);
    expect(advice.lines.some((l) => l.includes("is what option"))).toBe(false);
    expect(advice.lines[advice.lines.length - 1]).toBe(CONCEPT_LINE);
    expect(advice.requiresApproval).toBe(true);
  });

  it("treats a null evidence the same as none", () => {
    expect(adviseOptions(input({ evidence: null })).recommended).toBeNull();
  });

  it("omits the groups sentence when the evidence has no groups, and drops nobody for halves", () => {
    const { groups: _groups, ...plain } = evidence;
    const advice = adviseOptions(input({ evidence: plain }));
    // With no named groups C is not cut for halves; it leans least on football so it wins by the stated rule.
    expect(advice.recommended).toBe("C");
    expect(advice.lines.some((l) => l.includes("by group"))).toBe(false);
    expect(advice.lines.some((l) => l.includes("halves"))).toBe(false);
    expect(advice.recommendedWhy).toContain("71%");
  });

  it("takes group names from the evidence, never invents one", () => {
    const advice = adviseOptions(
      input({
        evidence: { ...evidence, groups: [{ label: "U8 Mixed", count: 5 }] },
      }),
    );
    expect(note(advice, "C")).toContain("your U8 Mixed group has no halves to train on");
    expect(note(advice, "C")).not.toContain("U10");
  });

  it("ignores a group with no one on it", () => {
    const advice = adviseOptions(
      input({ evidence: { ...evidence, groups: [{ label: "U6 Mixed", count: 0 }] } }),
    );
    expect(advice.lines.some((l) => l.includes("U6 Mixed"))).toBe(false);
    expect(advice.recommended).toBe("C");
  });

  it("recommends nothing when groups need halves and no option that fits has them", () => {
    const advice = adviseOptions(input({ options: [C] }));
    expect(advice.recommended).toBeNull();
    expect(advice.recommendedWhy).toContain("none of the options that fit has a split pitch");
    expect(note(advice, "C")).toContain("no halves to train on");
  });

  it("breaks a tie on football share by what is left a month, then by key", () => {
    const twin: PositionedOption = { ...B, key: "B2", label: "Mixed twin" };
    const advice = adviseOptions(input({ options: [twin, B, C] }));
    expect(advice.recommended).toBe("B2");
    expect(note(advice, "B")).toContain("as much as option B2");
  });

  it("says plainly when the waiting list covers what football can hold", () => {
    const big = adviseOptions(input({ evidence: { ...evidence, waitingList: 400 } }));
    expect(big.recommendedWhy).toContain(
      "waiting list is 400 and its football can hold 314 members",
    );
  });

  it("rejects a bad number in the evidence", () => {
    expect(() => adviseOptions(input({ evidence: { ...evidence, waitingList: -1 } }))).toThrow(
      RangeError,
    );
  });
});
