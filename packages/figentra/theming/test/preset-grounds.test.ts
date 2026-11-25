import { describe, expect, it } from "vitest";
import { computeTheme, contrastRatio, EMPTY_TENANT_THEME, toOklch, VENDORED_PRESETS } from "../src";
import { defs } from "./fixtures";

const LIME_HUE = /oklch\(\S+ \S+ 13\d(\.\d+)?\)/;
const SECOND_COLOUR = [
  "academy-accent",
  "academy-accent-foreground",
  "academy-accent-soft",
  "academy-accent-soft-foreground",
  "mark",
  "keyline",
] as const;

describe("a colour preset on the Academorix baseline (ACA-2129)", () => {
  it("Cobalt in dark: the accent holds 3:1 on the page, so keys, rings and chart lines read", () => {
    const t = computeTheme(null, { preset: "cobalt", textSize: "md" } as never, defs);
    for (const n of ["accent", "mark", "keyline", "focus"] as const)
      expect(
        contrastRatio(toOklch(t.dark[n]), toOklch(t.dark.background)),
        n,
      ).toBeGreaterThanOrEqual(3);
  });

  it.each(VENDORED_PRESETS.filter((p) => p.id !== "ink").map((p) => p.id))(
    "%s: no Academorix lime in the accent, mark, keyline or academy family, in either mode",
    (id) => {
      const t = computeTheme(null, { preset: id, textSize: "md" } as never, defs);
      for (const mode of ["light", "dark"] as const)
        for (const n of SECOND_COLOUR)
          expect(t[mode][n], `${id} ${mode} ${n}`).not.toMatch(LIME_HUE);
    },
  );

  it("an academy's own second colour is tenant-owned: a preset leaves it", () => {
    const base = computeTheme(null, null, defs);
    const t = computeTheme(
      { ...EMPTY(), primary: "#1b5e20", accent: "#ff6f00" } as never,
      { preset: "cobalt", textSize: "md" } as never,
      defs,
    );
    expect(t.dark.keyline).not.toBe(base.dark.keyline);
    expect(t.dark.keyline).toBe(
      computeTheme({ ...EMPTY(), primary: "#1b5e20", accent: "#ff6f00" } as never, null, defs).dark
        .keyline,
    );
  });
});

function EMPTY() {
  return structuredClone(EMPTY_TENANT_THEME);
}
