import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  computeTheme,
  TOKEN_GROUPS,
  toOklch,
  VENDORED_PRESETS,
  type TokenMap,
  type TokenName,
} from "../src";
import { defs, randomInput, rng } from "../src/testing/fixtures";

/*
 * The neutral band (owner, 19 Nov: "why is there a reddish background?"; lead: K approved). Grounds,
 * surfaces, edges, fields and the default group are NEUTRALS: warm at most, never red. Red is for danger
 * only. Measured in OKLCH, every neutral token either has no hue to speak of (chroma under 0.004) or its
 * hue is OUTSIDE the red-to-pink range (330 to 50 degrees) and its chroma stays very low (0.02 at most),
 * for the baseline, every colour preset and any academy, red and pink ones included (an academy's
 * primary tints the neutrals with its hue: a red one used to turn the whole ground and every surface
 * red; `tint` in src/core/derive.ts now keeps the baseline tint instead).
 */

// `field-border-focus` is the accent's focus ring, not a neutral. The selected segment pair is not one
// either: ui.md "Selected / current" and C2/C3 make the chosen segment the accent-soft fill (its pair is
// pinned in compute.test.ts "segment thumb follows the academy accent"); its edge stays a neutral.
const ACCENT_IN_NEUTRAL_GROUPS: readonly TokenName[] = [
  "field-border-focus",
  "segment",
  "segment-foreground",
];
const NEUTRALS: readonly TokenName[] = [
  ...TOKEN_GROUPS.surfaces,
  ...TOKEN_GROUPS.default,
  ...TOKEN_GROUPS.fields,
].filter((n) => !ACCENT_IN_NEUTRAL_GROUPS.includes(n));
const HUELESS = 0.004;
const MAX_CHROMA = 0.02;
/** The red-to-pink range: from 330 degrees round through 0 to 50. */
const inRedToPink = (h: number) => h >= 330 || h <= 50;

function offenders(t: TokenMap): string[] {
  const out: string[] = [];
  for (const n of NEUTRALS) {
    const value = t[n];
    // Only opaque colours: a token may be "transparent" or carry alpha (scrollbar); those are read as given.
    const c = toOklch(value);
    if (!Number.isFinite(c.h)) continue;
    if (c.c > MAX_CHROMA) out.push(`${n} chroma ${c.c.toFixed(4)} > ${MAX_CHROMA} (${value})`);
    else if (c.c >= HUELESS && inRedToPink(c.h))
      out.push(`${n} hue ${c.h.toFixed(0)} is red to pink at chroma ${c.c.toFixed(4)} (${value})`);
  }
  return out;
}

const REDS = [
  "#e11d48",
  "#dc2626",
  "#be123c",
  "#f43f5e",
  "#ec4899",
  "#db2777",
  "#ff0066",
  "#b91c1c",
  "#f97316",
];
const r = rng(19);
const themes: { name: string; mode: "light" | "dark"; t: TokenMap }[] = [];
for (const mode of ["light", "dark"] as const) {
  themes.push({ name: `baseline ${mode}`, mode, t: baselineTokens(mode) });
  for (const p of VENDORED_PRESETS)
    themes.push({
      name: `preset ${p.id} ${mode}`,
      mode,
      t: computeTheme(null, { mode: "system", preset: p.id, textSize: "md" }, defs)[mode],
    });
  for (const c of REDS)
    themes.push({
      name: `academy ${c} ${mode}`,
      mode,
      t: computeTheme({ ...randomInput(rng(3)), primary: c, accent: null }, null, defs)[mode],
    });
  for (let i = 0; i < 24; i++)
    themes.push({
      name: `random academy #${i} ${mode}`,
      mode,
      t: computeTheme(randomInput(r), null, defs)[mode],
    });
}

describe("neutral tokens stay in the warm band, never red to pink", () => {
  it.each(themes)("$name", ({ t }) => {
    expect(offenders(t)).toEqual([]);
  });

  it("every shipped stylesheet's neutral tokens are inside the band (theme, brand, landing)", async () => {
    const { readFileSync } = await import("node:fs");
    const files = [
      "../assets/css/theme.css",
      "../../../academorix/brand/assets/css/tokens.css",
      "../../../../apps/academorix/landing/src/styles/land.css",
    ];
    const bad: string[] = [];
    for (const f of files) {
      const css = readFileSync(new URL(f, import.meta.url), "utf8");
      for (const m of css.matchAll(/--([a-z-]+):\s*(oklch\([^)]+\))\s*;/g)) {
        const name = m[1] as TokenName;
        if (!NEUTRALS.includes(name)) continue;
        const c = toOklch(m[2]!);
        if (c.c >= HUELESS && (inRedToPink(c.h) || c.c > MAX_CHROMA))
          bad.push(`${f.split("/").pop()} --${name}: ${m[2]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
