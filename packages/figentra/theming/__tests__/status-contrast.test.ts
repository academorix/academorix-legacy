import { AI_TOKENS } from "@academorix/brand/ai-mark";
import { AI_STATE_SPEC, AI_STATES } from "@academorix/brand/ai-states";
import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  contrastRatio,
  mixOklab,
  ROW_STATES,
  toOklch,
  type ColorMode,
} from "../src";
import {
  aiStatusPair,
  dimensionPair,
  noticePair,
  toastPair,
} from "../../../../apps/academorix/console/src/components/platform/status-tokens";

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

    for (const kind of ["tip", "info", "success", "warning", "danger", "ai", "loading"] as const) {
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

    // R1-38d: a soft chip on hover keeps its soft foreground readable, and the hover is a real step.
    it(`${mode}: the soft hover partners keep AA under the soft foreground and differ from the soft fill`, () => {
      for (const s of ["success", "warning", "danger"] as const) {
        expect(ratio(`${s}-soft-foreground`, `${s}-soft-hover`), s).toBeGreaterThanOrEqual(4.5);
        const soft = c(`${s}-soft`);
        const hover = c(`${s}-soft-hover`);
        // 0.03 in OKLCH lightness, with a hair of float tolerance (0.03 can come out as 0.02999…).
        expect(Math.abs(hover.l - soft.l), `${s} step`).toBeGreaterThanOrEqual(0.03 - 1e-9);
        expect(Math.abs(hover.h - soft.h), `${s} hue`).toBeLessThan(0.5);
      }
    });

    // The Academorix AI look (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI"): brand colours, never the
    // academy's, so they are measured against the baseline grounds here.
    it(`${mode}: the AI mark, edge and glint reach their pairs on the page and the card`, () => {
      const ai = AI_TOKENS[mode];
      const v = (hex: string) => toOklch(hex);
      for (const bg of ["background", "surface", "surface-secondary"]) {
        // The mark, the "AI" tag, the hint link and the AI draft label are text-safe.
        expect(contrastRatio(v(ai.ink.value), c(bg))).toBeGreaterThanOrEqual(4.5);
      }
      for (const bg of ["background", "surface"]) {
        // The AiAction sits on the page or a card; its edge is the control's boundary.
        expect(contrastRatio(v(ai.edge.value), c(bg))).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(v(ai["edge-still"].value), c(bg))).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(v(ai.glint.value), c(bg))).toBeGreaterThanOrEqual(3);
      }
      // On a Volt ground (marketing): graphite.
      expect(
        contrastRatio(v(ai["on-volt"].value), toOklch(baselineTokens("light").accent)),
      ).toBeGreaterThanOrEqual(4.5);
      // The AI ink is the brand's readable accent (--mark) in this mode.
      expect(contrastRatio(v(ai.ink.value), c("mark"))).toBeLessThan(1.05);
    });

    // AI status chips (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 6): each state's words on its
    // soft chip, and the AI mark (working) as a graphic on the neutral chip.
    for (const state of AI_STATES) {
      it(`${mode}: AI status / ${state}`, () => {
        const p = aiStatusPair(AI_STATE_SPEC[state].tone);
        expect(ratio(p.fg, p.bg)).toBeGreaterThanOrEqual(p.min);
      });
    }
    it(`${mode}: the AI mark reads on the working chip and the AI draft label on the card`, () => {
      const ink = toOklch(AI_TOKENS[mode].ink.value);
      const working = aiStatusPair(AI_STATE_SPEC.working.tone);
      expect(contrastRatio(ink, c(working.bg), c("background"))).toBeGreaterThanOrEqual(3);
      // The draft label: muted words beside the AI ink mark, on the page and the card.
      for (const bg of ["background", "surface"])
        expect(ratio("muted", bg)).toBeGreaterThanOrEqual(4.5);
    });

    // The row states of assets/css/theme.css (--surface-row-hover and --surface-selected; ROW_STATES).
    const pct = ROW_STATES[mode];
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

  it("the AI mark never puts Volt on Paper: the light ink is grass-volt, Volt fails there", () => {
    const paper = toOklch(baselineTokens("light").background);
    expect(contrastRatio(toOklch(AI_TOKENS.dark.ink.value), paper)).toBeLessThan(3);
    expect(contrastRatio(toOklch(AI_TOKENS.light.ink.value), paper)).toBeGreaterThanOrEqual(4.5);
  });
});
