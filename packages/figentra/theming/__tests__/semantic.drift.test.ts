import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  renderNativeThemeCss,
  renderWebRolesCss,
  renderWebRolesFile,
  renderWebThemeCss,
} from "../src/core/build/theme-css.plugin";
import {
  BASE_RADIUS,
  BRAND_PRIMITIVES,
  DENSITY_LEVELS,
  EXTRA_COLOUR_NAMES,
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
import { defs, randomInput, rng } from "../src/testing/fixtures";
import { CONSOLE_FONT_STACKS, VETTED_FONTS } from "../src/testing/vetted-fonts";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");
const MODES: readonly ColorMode[] = ["light", "dark"];

describe("one semantic theme for every app (drift)", () => {
  it("assets/css/theme.css (console + landing) is the generator's output", () => {
    expect(read("../assets/css/theme.css")).toBe(renderWebThemeCss());
  });

  it("assets/css/native.css (mobile) is the generator's output", () => {
    expect(read("../assets/css/native.css")).toBe(renderNativeThemeCss());
  });

  it("assets/css/roles.css (console + Ops) is the generator's output", () => {
    expect(read("../assets/css/roles.css")).toBe(
      renderWebRolesFile(VETTED_FONTS, CONSOLE_FONT_STACKS),
    );
  });

  it("web and native carry the same value for every token in both modes", () => {
    const web = read("../assets/css/theme.css");
    const native = read("../assets/css/native.css");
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
      "../../../../apps/academorix/console/src/styles/styles.css",
      "../../../../apps/academorix/ops/src/styles/styles.css",
      "../../../../apps/academorix/landing/src/styles/globals.css",
    ])
      expect(read(f), f).toContain('@import "@academorix/theming/theme.css";');
    // The console, Ops and the landing import roles.css straight after theme.css (only comments
    // between). R1-01 (16 Nov) left the landing out until a later decision (radius plan, open
    // question 3); the component language of 17 Nov (ui.md C4, C9: one field look, 4 px controls,
    // 6 px surfaces) moved it onto the one control look (d82314f104).
    for (const f of [
      "../../../../apps/academorix/console/src/styles/styles.css",
      "../../../../apps/academorix/ops/src/styles/styles.css",
      "../../../../apps/academorix/landing/src/styles/globals.css",
    ])
      expect(read(f), f).toMatch(
        /@import "@academorix\/theming\/theme\.css";\s*(\/\*[\s\S]*?\*\/\s*)?@import "@academorix\/theming\/roles\.css";/,
      );
    expect(read("../../../../apps/academorix/mobile/src/styles/global.css")).toContain(
      '@import "@academorix/theming/native.css";',
    );
  });

  it("web and mobile declare the same extra colours in both modes, and the apps declare none (R1-38b, rule 9)", () => {
    const web = read("../assets/css/theme.css");
    const native = read("../assets/css/native.css");
    const [webLight, webDark] = web.split(/\n\.dark,/);
    const [nativeLight, nativeDark] = native.split("@variant dark");
    for (const [w, n, mode] of [
      [webLight!, nativeLight!, "light"],
      [webDark!, nativeDark!, "dark"],
    ] as const)
      for (const name of EXTRA_COLOUR_NAMES) {
        expect(w, `${mode} web --${name}`).toMatch(new RegExp(`^  --${name}: `, "m"));
        expect(n, `${mode} native --color-${name}`).toMatch(
          new RegExp(`^\\s+--color-${name}: `, "m"),
        );
        expect(n, `${mode} native --${name}`).toContain(`--${name}: var(--color-${name});`);
      }
    for (const f of [
      "../../../../apps/academorix/console/src/styles/styles.css",
      "../../../../apps/academorix/ops/src/styles/styles.css",
    ]) {
      const css = read(f);
      for (const name of [
        ...EXTRA_COLOUR_NAMES,
        ...Object.keys(DENSITY_LEVELS.comfortable),
        "surface-hover",
        "font-sans",
        "font-display",
      ])
        expect(css, `${f} --${name}`).not.toMatch(new RegExp(`^\\s*--${name}:`, "m"));
    }
  });

  it("roles.css carries the fonts, the densities and the cursor block once (R1-38b, R1-38e)", () => {
    const roles = renderWebRolesCss(CONSOLE_FONT_STACKS);
    for (const [name, value] of Object.entries(CONSOLE_FONT_STACKS.base))
      expect(roles).toContain(`  --${name}: ${value};`);
    for (const [name, value] of Object.entries(CONSOLE_FONT_STACKS.arabic))
      expect(roles).toContain(`  --${name}: ${value};`);
    expect(roles.match(/:root:lang\(ar\) \{/g)).toHaveLength(1);
    for (const level of ["compact", "dense"])
      expect(roles).toContain(`:root[data-density="${level}"] {\n  --density-stack:`);
    expect(roles.match(/cursor: not-allowed;/g)).toHaveLength(1);
    expect(roles).toContain(".cursor-grab:active {");
    // The family names the run time knows are never renamed here.
    for (const n of ["--font-sans", "--font-display"]) expect(roles).toContain(n);
  });

  it("brand primitives match @academorix/brand/tokens.css", () => {
    const brand = read("../../../academorix/brand/assets/css/tokens.css");
    for (const [name, value] of Object.entries(BRAND_PRIMITIVES))
      expect(brand, name).toContain(`--${name}: ${value};`);
  });

  it("radius: md is the base (fields = radius × 1.5)", () => {
    expect(RADIUS_STEPS.md).toEqual(BASE_RADIUS);
    expect(renderWebThemeCss()).toContain(`--field-radius: ${BASE_RADIUS.fieldRadius};`);
  });
});

describe("filled fields: the fill stays apart from the page and the card (landing and app draw no edge)", () => {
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
      it(`${name} · ${mode}: fill ΔL ≥ 0.06 from page and card, ring ≥ 3:1`, () => {
        const t = out[mode];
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
