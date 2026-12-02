import { describe, expect, it } from "vitest";
import { SET_IN_YOUR_RULE_SET, ruleSetFrom } from "../rules";
import {
  MALFORMED_STANDARD_MESSAGE,
  STALE_AFTER_DAYS,
  checkAgainstStandard,
  standardLines,
  type StandardResult,
} from "../standard";
import { CONCEPT_LINE } from "../types";
import type { PlanOption, PlanPlot } from "../types";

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

const B: PlanOption = {
  key: "B",
  label: "Mixed",
  spaces: [pitch("Pitch 60 x 40", 60, 40, 2), padel(1), padel(2), clubhouse],
};

const SOURCE = "Sample standard (test)";

const sample = (
  sizes: Record<string, { w: number; d: number; note: string }>,
  readOn = "2026-11-16",
) => ruleSetFrom({ source: SOURCE, readOn, sizes });

const smallSizes = {
  padel: { w: 20, d: 10, note: "court 20 x 10 m inside the walls" },
  football: { w: 50, d: 30, note: "a test youth pitch" },
};

const FORBIDDEN = /\b(approved|certified|safe|safely|compliant|passes|passed|meets)\b/i;
const EM_DASH = "—";

const ok = (r: StandardResult) => {
  if (!r.ok) throw new Error("expected a check, got a refusal");
  return r;
};

describe("checkAgainstStandard (P11)", () => {
  it("option B against a sample standard gives size lines and the positive line", () => {
    const r = ok(checkAgainstStandard(plot, B, sample(smallSizes), "2026-11-19"));
    expect(r.standard).toEqual({ source: SOURCE, readOn: "2026-11-16" });
    expect(r.stale).toBe(false);
    expect(r.conceptLine).toBe(CONCEPT_LINE);
    expect(r.findings.map((f) => f.level)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(r.findings[0]?.message).toBe(
      `Pitch 60 x 40 is 60 x 40 m, at least the ${SOURCE} size of 50 x 30 m, read on 2026-11-16.`,
    );
    expect(r.findings.at(-1)).toEqual({
      level: "ok",
      message: `The sizes in this plan are at least the sizes in ${SOURCE}, read on 2026-11-16.`,
      source: SOURCE,
      about: "Option B",
    });
  });

  it("a standard larger than a padel court warns with its source, figure and date", () => {
    const big = sample({ padel: { w: 24, d: 12, note: "a larger test court" } }, "2026-10-01");
    const r = ok(checkAgainstStandard(plot, B, big, "2026-11-19"));
    const warns = r.findings.filter((f) => f.level === "warn");
    expect(warns.map((f) => f.about)).toContain("Padel 1");
    const w = warns.find((f) => f.about === "Padel 1");
    expect(w?.source).toBe(SOURCE);
    expect(w?.message).toContain("20 x 10 m");
    expect(w?.message).toContain("24 x 12 m");
    expect(w?.message).toContain(SOURCE);
    expect(w?.message).toContain("read on 2026-10-01");
    expect(
      r.findings.some((f) => f.message.startsWith("The sizes in this plan are at least")),
    ).toBe(false);
  });

  it("a kind the standard has no figure for says Set in your rule set, with no number", () => {
    const r = ok(checkAgainstStandard(plot, B, sample({ padel: smallSizes.padel }), "2026-11-19"));
    const line = r.findings.find((f) => f.message.includes(SET_IN_YOUR_RULE_SET));
    expect(line).toBeDefined();
    expect(line?.about).toBe("Pitch 60 x 40");
    expect(line?.message).toBe(
      `Football pitch: this standard has no size for it. ${SET_IN_YOUR_RULE_SET}.`,
    );
    expect(line?.message).not.toMatch(/\d/);
    // the clubhouse has no size rule and gets no line; the padel courts are compared
    expect(r.findings.filter((f) => f.message.includes(SET_IN_YOUR_RULE_SET))).toHaveLength(1);
  });

  it("says it once for a kind used by several spaces", () => {
    const two: PlanOption = {
      key: "X",
      label: "Two pitches",
      spaces: [pitch("P1", 40, 20), pitch("P2", 40, 20)],
    };
    const r = ok(checkAgainstStandard(plot, two, sample({ padel: smallSizes.padel })));
    expect(r.findings.filter((f) => f.message.includes(SET_IN_YOUR_RULE_SET))).toHaveLength(1);
  });

  it("reports a standard older than the limit as stale, with the sentence", () => {
    const r = ok(checkAgainstStandard(plot, B, sample(smallSizes, "2025-01-01"), "2026-11-19"));
    expect(r.stale).toBe(true);
    const line = r.findings.find((f) => f.about === "Standard");
    expect(line).toMatchObject({
      level: "warn",
      message: "This standard was read on 2025-01-01; check it is still current.",
      source: SOURCE,
    });
  });

  it("is not stale on the limit day, under it, or without a now", () => {
    const readOn = "2025-11-19";
    expect(ok(checkAgainstStandard(plot, B, sample(smallSizes, readOn), "2026-11-19")).stale).toBe(
      false,
    );
    expect(ok(checkAgainstStandard(plot, B, sample(smallSizes, readOn), "2026-11-20")).stale).toBe(
      true,
    );
    expect(ok(checkAgainstStandard(plot, B, sample(smallSizes, "2020-01-01"))).stale).toBe(false);
    expect(
      ok(checkAgainstStandard(plot, B, sample(smallSizes, "2020-01-01"), "not a date")).stale,
    ).toBe(false);
    expect(
      ok(checkAgainstStandard(plot, B, sample(smallSizes, "2027-01-01"), "2026-11-19")).stale,
    ).toBe(false);
    expect(STALE_AFTER_DAYS).toBe(365);
  });

  it("takes the stale limit as an input", () => {
    const std = sample(smallSizes, "2026-11-01");
    expect(ok(checkAgainstStandard(plot, B, std, "2026-11-19", { staleAfterDays: 30 })).stale).toBe(
      false,
    );
    expect(ok(checkAgainstStandard(plot, B, std, "2026-11-19", { staleAfterDays: 10 })).stale).toBe(
      true,
    );
    // a bad limit falls back to the default
    expect(
      ok(checkAgainstStandard(plot, B, std, "2026-11-19", { staleAfterDays: Number.NaN })).stale,
    ).toBe(false);
    expect(ok(checkAgainstStandard(plot, B, std, "2026-11-19", { staleAfterDays: -5 })).stale).toBe(
      false,
    );
  });

  it("carries a version and hash only when given", () => {
    const r = ok(
      checkAgainstStandard(plot, B, sample(smallSizes), undefined, {
        version: "v3",
        hash: "abc123",
      }),
    );
    expect(r.standard).toEqual({
      source: SOURCE,
      readOn: "2026-11-16",
      version: "v3",
      hash: "abc123",
    });
  });

  it("refuses a malformed standard with a typed result, never a throw", () => {
    const bad = ruleSetFrom({ source: SOURCE, readOn: "16 Nov 2026", sizes: smallSizes });
    expect(bad).toBeNull();
    const r = checkAgainstStandard(plot, B, bad, "2026-11-19");
    expect(r).toEqual({
      ok: false,
      error: { code: "malformed_standard", message: MALFORMED_STANDARD_MESSAGE },
      findings: [],
      stale: false,
      conceptLine: CONCEPT_LINE,
    });
    // a set that was built by hand and would not pass the loader is refused as well
    const broken = { source: "", readOn: "2026-11-16", sizes: {} } as never;
    expect(checkAgainstStandard(plot, B, broken).ok).toBe(false);
    expect(() => checkAgainstStandard(plot, B, undefined as never)).not.toThrow();
  });

  it("refuses a space with no real size instead of reading it as at least the standard", () => {
    const odd: PlanOption = {
      key: "Y",
      label: "Odd",
      spaces: [{ kind: "padel", name: "Court", w: 0, d: 10 }],
    };
    const r = ok(checkAgainstStandard(plot, odd, sample({ padel: smallSizes.padel })));
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.level).toBe("refuse");
    expect(r.findings.some((f) => f.message.startsWith("The sizes in this plan"))).toBe(false);
  });

  it("names a pool by length only where the standard has no width", () => {
    const pool: PlanOption = {
      key: "P",
      label: "Pool",
      spaces: [{ kind: "pool-hall", name: "Pool", w: 20, d: 12 }],
    };
    const r = ok(
      checkAgainstStandard(plot, pool, sample({ "pool-hall": { w: 25, d: 0, note: "test pool" } })),
    );
    expect(r.findings[0]?.level).toBe("warn");
    expect(r.findings[0]?.message).toContain("25 m long");
  });

  it("never writes a forbidden word or an em dash, over every output", () => {
    const results: StandardResult[] = [
      checkAgainstStandard(plot, B, sample(smallSizes), "2026-11-19"),
      checkAgainstStandard(
        plot,
        B,
        sample({ padel: { w: 24, d: 12, note: "larger" } }),
        "2026-11-19",
      ),
      checkAgainstStandard(
        plot,
        B,
        sample({ padel: smallSizes.padel }, "2020-01-01"),
        "2026-11-19",
      ),
      checkAgainstStandard(plot, B, null),
    ];
    for (const r of results) {
      const text = [JSON.stringify(r), ...standardLines(r)].join("\n");
      expect(text).not.toMatch(FORBIDDEN);
      expect(text).not.toContain(EM_DASH);
    }
  });

  it("standardLines ends with the concept line exactly once", () => {
    const r = checkAgainstStandard(plot, B, sample(smallSizes), "2026-11-19");
    const lines = standardLines(r);
    expect(lines.at(-1)).toBe(CONCEPT_LINE);
    expect(lines.filter((l) => l === CONCEPT_LINE)).toHaveLength(1);
    expect(standardLines(checkAgainstStandard(plot, B, null))).toEqual([
      MALFORMED_STANDARD_MESSAGE,
      CONCEPT_LINE,
    ]);
  });
});
