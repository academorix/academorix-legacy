import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  computeTheme,
  EMPTY_TENANT_THEME,
  mixOklab,
  toOklch,
  type ColorMode,
  type Oklch,
  type TenantThemeInput,
  type TokenMap,
} from "../src";
import { defs } from "./fixtures";

/*
 * The selected / current ring (ui.md 5e "Selected / current", C2; owner test round 27 Nov 2026, CTO
 * ruling): the 1 px inset ring on a chosen segment, tab, toggle, radio card, tag or the rail's current
 * item is an accent TINT: the accent at low strength mixed into the fill it rings, the same family as
 * that fill and a little stronger, in light and dark; never dark, never a grey or neutral line.
 *
 * And a person's colour preset keeps the selected segment pair (C2/C3, compute.ts NOT_NEUTRAL): the
 * thumb, its text, its ring and the focus edge are never swapped for the preset's neutral.
 *
 * The ring values are read from css/controls.css itself, so a changed mix fails here.
 */

const css = readFileSync(new URL("../css/controls.css", import.meta.url), "utf8");

/** The `--name: value;` lines of the first block whose selector list starts with `head`. */
function block(head: string): Record<string, string> {
  const at = css.indexOf(head);
  expect(at, head).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries(
    [...body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [
      m[1] ?? "",
      (m[2] ?? "").trim(),
    ]),
  );
}

const BLOCKS: Record<ColorMode, Record<string, string>> = {
  light: block(":root,\n.light"),
  dark: block(".dark,\n[data-theme"),
};
const MODES = ["light", "dark"] as const;
const RINGS = ["lit-edge", "segment-lit-edge"] as const;
/** The fill each ring sits on. */
const FILL = { "lit-edge": "accent-soft", "segment-lit-edge": "segment" } as const;

interface Mix {
  strong: string;
  share: number;
  fill: string;
}

/** `color-mix(in oklab, var(--strong) N%, var(--fill))`: the only shape a ring may take. */
function readMix(value: string | undefined): Mix {
  const m = /^color-mix\(in oklab, var\(--([a-z-]+)\) (\d+)%, var\(--([a-z-]+)\)\)$/.exec(
    value ?? "",
  );
  expect(m, `a ring this test can read: ${value}`).not.toBeNull();
  return { strong: m?.[1] ?? "", share: Number(m?.[2] ?? 0), fill: m?.[3] ?? "" };
}

function token(t: TokenMap, name: string): Oklch {
  const v = (t as Record<string, string | undefined>)[name];
  expect(v, name).toBeDefined();
  return toOklch(v ?? "");
}

function ring(t: TokenMap, mode: ColorMode, name: (typeof RINGS)[number]): Oklch {
  const mix = readMix(BLOCKS[mode][name]);
  return mixOklab(token(t, mix.strong), mix.share, token(t, mix.fill), 100 - mix.share);
}

/** Hue distance in degrees, round the wheel. */
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const CRIMSON: TenantThemeInput = { ...EMPTY_TENANT_THEME, primary: "#B3123A" };
const COBALT_ACADEMY: TenantThemeInput = { ...EMPTY_TENANT_THEME, primary: "#1F4FD1" };
const INPUTS: readonly [string, TenantThemeInput | null][] = [
  ["the Academorix baseline", null],
  ["a crimson academy", CRIMSON],
  ["a blue academy", COBALT_ACADEMY],
];
const appearance = (preset: string) => ({
  mode: "system" as const,
  preset,
  textSize: "md" as const,
});

describe("the selected ring is an accent tint (ui.md Selected / current)", () => {
  it("each ring mixes the accent into the fill it rings, at low strength", () => {
    for (const mode of MODES)
      for (const name of RINGS) {
        const mix = readMix(BLOCKS[mode][name]);
        expect(mix.fill, `${mode} ${name}`).toBe(FILL[name]);
        expect(["accent", "chart-accent"], `${mode} ${name}`).toContain(mix.strong);
        expect(mix.share, `${mode} ${name}: low strength`).toBeGreaterThanOrEqual(25);
        expect(mix.share, `${mode} ${name}: low strength`).toBeLessThanOrEqual(60);
      }
  });

  for (const [label, input] of INPUTS)
    it(`${label}: a little stronger than its fill, the same hue, never dark or neutral`, () => {
      const out = computeTheme(input, appearance("academy"), defs);
      for (const mode of MODES)
        for (const name of RINGS) {
          const t = out[mode];
          const fill = token(t, FILL[name]);
          const edge = ring(t, mode, name);
          const at = `${label} ${mode} ${name}`;
          // The accent's family: a real hue (not a grey line), the fill's hue.
          expect(edge.c, `${at}: not neutral`).toBeGreaterThanOrEqual(0.05);
          expect(hueGap(edge.h, fill.h), `${at}: the fill's hue`).toBeLessThanOrEqual(25);
          // Stronger than the fill: more colour.
          expect(edge.c, `${at}: stronger than the fill`).toBeGreaterThan(fill.c);
          // Never dark: on a light page a light tint, on a dark page lighter than its fill.
          if (mode === "light") expect(edge.l, `${at}: never dark`).toBeGreaterThanOrEqual(0.6);
          else expect(edge.l, `${at}: lighter than the fill`).toBeGreaterThan(fill.l);
        }
    });

  it("without a colour preset the segment's ring and the other rings are one colour", () => {
    for (const [label, input] of INPUTS) {
      const out = computeTheme(input, appearance("academy"), defs);
      for (const mode of MODES) {
        const a = ring(out[mode], mode, "lit-edge");
        const b = ring(out[mode], mode, "segment-lit-edge");
        expect(Math.abs(a.l - b.l) + Math.abs(a.c - b.c), `${label} ${mode}`).toBeLessThan(1e-6);
      }
    }
  });
});

describe("a colour preset keeps the selected segment pair (C2/C3, NOT_NEUTRAL)", () => {
  const presets = defs.presets.ids.filter((id) => id !== "academy");

  it("there are presets to try", () => {
    expect(presets.length).toBeGreaterThan(0);
  });

  for (const [label, input] of INPUTS)
    it(`${label}: segment, its text, its ring and the focus edge survive every preset`, () => {
      const academy = computeTheme(input, appearance("academy"), defs);
      for (const id of presets) {
        const out = computeTheme(input, appearance(id), defs);
        const preset = defs.presets.byId.get(id);
        expect(preset, id).toBeDefined();
        for (const mode of MODES) {
          const t = out[mode];
          const at = `${label} ${id} ${mode}`;
          expect(t.segment, `${at} segment`).toBe(academy[mode].segment);
          expect(t["segment-foreground"], `${at} segment-foreground`).toBe(
            academy[mode]["segment-foreground"],
          );
          // The ring of the thumb reads the academy's accent and the kept thumb: unchanged.
          const kept = ring(academy[mode], mode, "segment-lit-edge");
          const now = ring(t, mode, "segment-lit-edge");
          expect(
            Math.abs(kept.l - now.l) + Math.abs(kept.c - now.c) + hueGap(kept.h, now.h) / 360,
            `${at} segment-lit-edge`,
          ).toBeLessThan(1e-6);
          // The focus edge is the focus colour that came out, never the preset's neutral edge.
          expect(t["field-border-focus"], `${at} field-border-focus`).toBe(t.focus);
          const presetEdge = preset?.[mode]["field-border-focus"];
          if (presetEdge !== undefined && presetEdge !== t.focus)
            expect(t["field-border-focus"], `${at} not the preset's neutral`).not.toBe(presetEdge);
        }
      }
    });
});
