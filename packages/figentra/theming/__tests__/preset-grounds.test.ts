import { describe, expect, it } from "vitest";
import {
  computeTheme,
  contrastRatio,
  EMPTY_TENANT_THEME,
  TOKEN_GROUPS,
  toOklch,
  VENDORED_PRESETS,
} from "../src";
import { defs } from "../src/testing/fixtures";

const MODES = ["light", "dark"] as const;
const PRESETS = VENDORED_PRESETS.map((p) => p.id);
/**
 * What a person's colour may never move (ACA-2372). A field's focus edge (`field-border-focus`) is
 * the focus colour by design (`followFocusAndForeground`), so it belongs to the focus family.
 */
const ACADEMY_OWNED = [
  ...TOKEN_GROUPS.surfaces,
  ...TOKEN_GROUPS.fields.filter((n) => n !== "field-border-focus"),
  ...TOKEN_GROUPS.default,
  ...TOKEN_GROUPS.academy,
  ...TOKEN_GROUPS.chart,
  ...TOKEN_GROUPS.semantic,
] as const;
const BRANDED = { ...EMPTY(), primary: "#1b5e20", accent: "#ff6f00" };

describe("a person's colour preset recolours their accent surfaces only (ACA-2372)", () => {
  it.each(PRESETS)(
    "%s: pages, fields, the academy's second colour, chart series and status colours stay the academy's",
    (id) => {
      const moved: string[] = [];
      for (const input of [null, BRANDED]) {
        const academy = computeTheme(input as never, null, defs);
        const t = computeTheme(input as never, { preset: id, textSize: "md" } as never, defs);
        // A token the contrast gate had to adjust is the gate's, not the preset's.
        const gated = (n: string) => t.findings.some((f) => f.subject.startsWith(`token:${n}/`));
        for (const mode of MODES)
          for (const n of ACADEMY_OWNED)
            if (!gated(n) && t[mode][n] !== academy[mode][n])
              moved.push(`${input ? "branded" : "baseline"} ${mode} ${n}`);
      }
      expect(moved).toEqual([]);
    },
  );

  it.each(PRESETS)("%s: the chart accent is the academy's accent, whatever the preset", (id) => {
    for (const input of [null, BRANDED]) {
      const academy = computeTheme(input as never, null, defs);
      const t = computeTheme(input as never, { preset: id, textSize: "md" } as never, defs);
      for (const mode of MODES) {
        expect(t[mode]["chart-accent"], `${id} ${mode}`).toBe(academy[mode].accent);
        expect(academy[mode]["chart-accent"]).toBe(academy[mode].accent);
      }
    }
  });

  it.each(PRESETS)(
    "%s: readable in light and dark (dark accent 3:1 on the page; its text 4.5:1, link 4.5:1, focus 3:1 in both)",
    (id) => {
      for (const input of [null, BRANDED]) {
        const t = computeTheme(input as never, { preset: id, textSize: "md" } as never, defs);
        // In light the accent is a fill, like Volt (ui.md 4 "Readable accent"): its text, the
        // link and the focus ring carry the contrast there; on the dark page it is a 3:1 colour too.
        const darkPage = toOklch(t.dark.background);
        expect(
          contrastRatio(toOklch(t.dark.accent), darkPage),
          `${id} dark accent`,
        ).toBeGreaterThanOrEqual(3);
        for (const mode of MODES) {
          const page = toOklch(t[mode].background);
          const accent = toOklch(t[mode].accent);
          expect(
            contrastRatio(toOklch(t[mode]["accent-foreground"]), accent, page),
            `${id} ${mode} accent-foreground`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(toOklch(t[mode].link), page),
            `${id} ${mode} link`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(toOklch(t[mode].focus), page),
            `${id} ${mode} focus`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    },
  );
});

function EMPTY() {
  return structuredClone(EMPTY_TENANT_THEME);
}
