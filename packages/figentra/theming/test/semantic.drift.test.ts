import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { renderNativeThemeCss, renderWebThemeCss } from "../src/build/theme-css";
import {
  BASE_RADIUS,
  BRAND_PRIMITIVES,
  RADIUS_STEPS,
  TOKEN_NAMES,
  baselineTokens,
  computeTheme,
  contrastRatio,
  toOklch,
  VENDORED_PRESETS,
  type ColorMode,
} from "../src";
import { FIELD_FILL_MIN_DL } from "../src/core/derive";
import { defs, randomInput, rng } from "./fixtures";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");
const MODES: readonly ColorMode[] = ["light", "dark"];

describe("one semantic theme for every app (drift)", () => {
  it("css/theme.css (console + landing) is the generator's output", () => {
    expect(read("../css/theme.css")).toBe(renderWebThemeCss());
  });

  it("css/native.css (mobile) is the generator's output", () => {
    expect(read("../css/native.css")).toBe(renderNativeThemeCss());
  });

  it("web and native carry the same value for every token in both modes", () => {
    const web = read("../css/theme.css");
    const native = read("../css/native.css");
    const [webLight, webDark] = web.split(/\n\.dark,/);
    const [nativeLight, nativeDark] = native.split("@variant dark");
    for (const [w, n, mode] of [
      [webLight!, nativeLight!, "light"],
      [webDark!, nativeDark!, "dark"],
    ] as const) {
      const t = baselineTokens(mode);
      for (const name of TOKEN_NAMES) {
        expect(w, `${mode} web --${name}`).toContain(`  --${name}: ${t[name]};`);
        expect(n, `${mode} native --color-${name}`).toContain(`--color-${name}: ${t[name]};`);
        expect(n, `${mode} native --${name}`).toContain(`--${name}: var(--color-${name});`);
      }
    }
  });

  it("the apps consume the generated files", () => {
    for (const f of [
      "../../../../apps/console/src/styles.css",
      "../../../../apps/web/styles/globals.css",
    ])
      expect(read(f), f).toContain('@import "@academorix/theming/theme.css";');
    expect(read("../../../../apps/mobile/global.css")).toContain(
      '@import "@academorix/theming/native.css";',
    );
  });

  it("brand primitives match @academorix/brand/tokens.css", () => {
    const brand = read("../../../academorix/brand/tokens.css");
    for (const [name, value] of Object.entries(BRAND_PRIMITIVES))
      expect(brand, name).toContain(`--${name}: ${value};`);
  });

  it("radius: md is the base (fields = radius × 1.5)", () => {
    expect(RADIUS_STEPS.md).toEqual(BASE_RADIUS);
    expect(renderWebThemeCss()).toContain(`--field-radius: ${BASE_RADIUS.fieldRadius};`);
  });
});

describe("borderless filled fields (owner request)", () => {
  const r = rng(43);
  const themes = [
    { name: "baseline", out: computeTheme(null, null, defs) },
    ...VENDORED_PRESETS.map((p) => ({
      name: `preset ${p.id}`,
      out: computeTheme(null, { mode: "system", preset: p.id, textSize: "md" }, defs),
    })),
    ...Array.from({ length: 12 }, (_, i) => ({
      name: `tenant #${i}`,
      out: computeTheme(randomInput(r), null, defs),
    })),
  ];

  for (const { name, out } of themes)
    for (const mode of MODES)
      it(`${name} · ${mode}: no field border, fill ΔL ≥ 0.06 from page and card, ring ≥ 3:1`, () => {
        const t = out[mode];
        for (const n of ["field-border", "field-border-hover", "field-border-focus"] as const)
          expect(toOklch(t[n]).alpha, n).toBe(0);
        const field = toOklch(t["field-background"]);
        for (const g of ["background", "surface"] as const)
          expect(Math.abs(field.l - toOklch(t[g]).l), g).toBeGreaterThanOrEqual(
            FIELD_FILL_MIN_DL - 1e-9,
          );
        const ground = toOklch(t.background);
        expect(contrastRatio(toOklch(t.focus), field, ground)).toBeGreaterThanOrEqual(3);
        expect(
          contrastRatio(toOklch(t["field-placeholder"]), field, ground),
        ).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(toOklch(t["field-foreground"]), field, ground)).toBeGreaterThanOrEqual(
          4.5,
        );
      });
});
