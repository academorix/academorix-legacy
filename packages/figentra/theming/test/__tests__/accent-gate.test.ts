import { describe, expect, it } from "vitest";

import {
  accentGateFindings,
  computeTheme,
  EMPTY_TENANT_THEME,
  type TenantThemeInput,
  pairMin,
} from "../../src";

const theme = (primary: string | null, accent: string | null = null): TenantThemeInput => ({
  ...EMPTY_TENANT_THEME,
  primary,
  accent,
});

describe("accentGateFindings (UI standard L22)", () => {
  it("passes no colours and the baseline", () => {
    expect(accentGateFindings(null)).toEqual([]);
    expect(accentGateFindings(EMPTY_TENANT_THEME)).toEqual([]);
  });

  it("passes a deep explicit accent", () => {
    expect(accentGateFindings(theme(null, "#1f6feb"))).toEqual([]);
    expect(accentGateFindings(theme(null, "#0b6e4f"))).toEqual([]);
  });

  it("refuses a pale accent with the pair and the ratio, never moving it", () => {
    for (const c of ["#d9f99d", "#ffffff", "#facc15"]) {
      const f = accentGateFindings(theme(null, c));
      expect(f.length, c).toBeGreaterThan(0);
      for (const x of f) {
        expect(x.severity).toBe("error");
        expect(x.resolved).toBe(false);
        expect(x.subject).toBe("accent");
        expect(x.expected).toMatch(/^3:1 key ledge/);
        expect(Number(x.actual)).toBeLessThan(3);
      }
    }
  });

  it("leaves danger, success and warning off the accent family (L22)", () => {
    const base = computeTheme(null, null, defs());
    const t = computeTheme(theme("#7c3aed", "#0b6e4f"), null, defs());
    for (const mode of ["light", "dark"] as const)
      for (const k of ["danger", "success", "warning"] as const)
        expect(t[mode][k], `${mode} ${k}`).toBe(base[mode][k]);
  });
});

function defs() {
  return {
    fonts: { byId: new Map(), baseline: undefined },
    presets: { byId: new Map() },
  } as never;
}

describe("a primary alone", () => {
  it("is judged on its text pairs only; the derived accent is not refused", () => {
    expect(accentGateFindings(theme("#1f6feb"))).toEqual([]);
  });
});

describe("the accent gate's thresholds come from the declared pairs (lead, wave 9)", () => {
  it("every edge and text pair it checks is declared in PAIRS with the ratio it uses", () => {
    expect(pairMin("keyline", "background")).toBe(3);
    expect(pairMin("keyline", "surface")).toBe(3);
    expect(pairMin("mark", "accent-soft")).toBe(3);
    expect(pairMin("accent-foreground", "accent")).toBe(4.5);
    expect(pairMin("accent-soft-foreground", "accent-soft")).toBe(4.5);
    // The chosen segment's edge on its track is gated too (THEME-S).
    expect(pairMin("segment-edge", "field-background")).toBe(3);
  });
});
