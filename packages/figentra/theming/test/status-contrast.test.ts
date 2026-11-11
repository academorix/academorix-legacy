import { describe, expect, it } from "vitest";

import { baselineTokens, contrastRatio, mixOklab, toOklch, type ColorMode } from "../src";
import {
  dimensionPair,
  noticePair,
  toastPair,
} from "../../../../apps/console/src/components/platform/status-tokens";

const MODES: readonly ColorMode[] = ["light", "dark"];
const TONES = ["default", "accent", "success", "warning", "danger"] as const;
const DIMENSIONS = ["status", "eligibility", "attention"] as const;

describe("spec 056 §9: status, eligibility, attention and toasts meet WCAG AA in both modes", () => {
  for (const mode of MODES) {
    const t = baselineTokens(mode);
    // HeroUI derives default-soft as 50% default over the card; every other name is a theme token.
    const c = (name: string) =>
      name === "default-soft"
        ? mixOklab(toOklch(t.default), 50, toOklch(t.surface), 50)
        : toOklch(t[name as keyof typeof t]);
    const ratio = (fg: string, bg: string) => contrastRatio(c(fg), c(bg), c("background"));

    for (const dimension of DIMENSIONS) {
      for (const tone of TONES) {
        it(`${mode}: ${dimension} / ${tone}`, () => {
          const p = dimensionPair(dimension, tone);
          expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(p.min);
        });
      }
    }

    for (const tone of TONES.filter((x) => x !== "default")) {
      it(`${mode}: toast / ${tone}`, () => {
        const p = toastPair(tone);
        expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(p.min);
      });
    }

    for (const kind of ["tip", "info", "success", "warning", "danger"] as const) {
      it(`${mode}: notice / ${kind}`, () => {
        const p = noticePair(kind);
        expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(p.min);
      });
    }

    // 2026-11 colour audit: the readable accent and amber the console uses for text and edges.
    it(`${mode}: --mark and the readable amber reach AA on the page and the card`, () => {
      const amber = mode === "light" ? "warning-soft-foreground" : "warning";
      for (const bg of ["background", "surface"]) {
        expect(ratio("mark", bg)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(amber, bg)).toBeGreaterThanOrEqual(4.5);
        expect(ratio("link", bg)).toBeGreaterThanOrEqual(4.5);
        expect(ratio("muted", bg)).toBeGreaterThanOrEqual(4.5);
      }
    });

    // Mirrors --surface-hover / --surface-selected in apps/console/src/styles.css.
    const pct = mode === "light" ? { hover: 6, selected: 28 } : { hover: 9, selected: 24 };
    const surface = c("surface");
    const hover = mixOklab(c("foreground"), pct.hover, surface, 100 - pct.hover);
    const selected = mixOklab(c("accent"), pct.selected, surface, 100 - pct.selected);

    it(`${mode}: text stays readable on hover and selected rows`, () => {
      for (const row of [hover, selected]) {
        expect(contrastRatio(c("foreground"), row)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c("muted"), row)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${mode}: hover and selected differ from the card and each other`, () => {
      expect(Math.abs(hover.l - surface.l)).toBeGreaterThan(0.02);
      // Volt is nearly as light as white: its chroma carries the selection.
      expect(Math.abs(selected.l - surface.l) + Math.abs(selected.c - surface.c)).toBeGreaterThan(
        0.04,
      );
      expect(Math.abs(selected.l - hover.l) + Math.abs(selected.c - hover.c)).toBeGreaterThan(
        0.005,
      );
    });
  }

  it("dark surface levels step up: background < surface < secondary < tertiary, overlay above card", () => {
    const t = baselineTokens("dark");
    const l = (n: string) => toOklch(t[n as keyof typeof t]).l;
    expect(l("background")).toBeLessThan(l("surface"));
    expect(l("surface")).toBeLessThan(l("surface-secondary"));
    expect(l("surface-secondary")).toBeLessThan(l("surface-tertiary"));
    expect(l("overlay")).toBeGreaterThan(l("surface"));
    expect(l("border")).toBeGreaterThan(l("separator"));
  });
});
