import { describe, expect, it } from "vitest";

import {
  accentGateFindings,
  BAND_MAX_L,
  baselineTokens,
  computeTheme,
  contrastRatio,
  DARK_MIN_L,
  EMPTY_TENANT_THEME,
  normaliseColor,
  TOKEN_GROUPS,
  TOKEN_NAMES,
  toHex,
  toOklch,
  type ColorMode,
  type TenantThemeInput,
  type ThemeOutput,
  type TokenName,
} from "../src";
import { toEmailPalette } from "../src/email";
import { defs } from "./fixtures";

/*
 * Colour roles (CTO 28 Nov, FIG-88). An academy chooses two colours and each has one job:
 *   ACCENT       `--accent` and its family (primary buttons, the current page, focus and selected
 *                marks) with its readable forms: `focus`, `link`, `mark`, `keyline`, the segment pair
 *   MAIN COLOUR  the academy's brand surfaces: the tinted neutrals, its own `academy-accent` family
 *                (the crest's fill, brand chips) and the `band` behind its name; never a button
 * Both feed light and dark, and every foreground on each role holds the ui.md contrast rule there:
 * where a chosen colour cannot, the engine draws a readable shade of it (the colour itself is kept).
 */

const MODES: readonly ColorMode[] = ["light", "dark"];
const theme = (primary: string | null, accent: string | null): ThemeOutput =>
  computeTheme({ ...EMPTY_TENANT_THEME, primary, accent }, null, defs);
const ratio = (fg: string, bg: string) => contrastRatio(toOklch(fg), toOklch(bg));

/** The tokens the accent may move: its family and its readable forms. */
const ACCENT_TOKENS: ReadonlySet<TokenName> = new Set<TokenName>([
  ...TOKEN_GROUPS.accent,
  "focus",
  "link",
  "mark",
  "keyline",
  "segment",
  "segment-foreground",
  // The field's focus edge is the focus colour; chart series follow the academy's accent (ACA-2372).
  "field-border-focus",
  "chart-accent",
]);

/** The tokens the main colour may move: the brand surfaces. */
const MAIN_TOKENS: ReadonlySet<TokenName> = new Set<TokenName>([
  ...[...TOKEN_GROUPS.surfaces, ...TOKEN_GROUPS.default, ...TOKEN_GROUPS.fields].filter(
    (n) => !ACCENT_TOKENS.has(n),
  ),
  "academy-accent",
  "academy-accent-foreground",
  "academy-accent-soft",
  "academy-accent-soft-foreground",
  "band",
  "band-foreground",
]);

/** The tokens that differ between two outputs, per mode. */
function moved(a: ThemeOutput, b: ThemeOutput): TokenName[] {
  return MODES.flatMap((m) => TOKEN_NAMES.filter((n) => a[m][n] !== b[m][n]));
}

// Two main colours and two accents far from red, amber and green, so no status colour moves.
const DEEP_BLUE = "#0f2f4a";
const PLUM = "#4a1f6b";
const SKY = "#3399cc";
const VIOLET = "#7c5cff";

describe("the accent reaches --accent and only the accent's surfaces", () => {
  it("changing the accent moves the accent family, never a main-colour surface", () => {
    const a = theme(DEEP_BLUE, SKY);
    const b = theme(DEEP_BLUE, VIOLET);
    const diff = moved(a, b);
    expect(diff).toContain("accent");
    for (const n of diff) expect(ACCENT_TOKENS.has(n), n).toBe(true);
    for (const n of MAIN_TOKENS) for (const m of MODES) expect(a[m][n], `${m} ${n}`).toBe(b[m][n]);
  });

  it("the accent as chosen is the light key's face; the main colour is not", () => {
    const o = theme(DEEP_BLUE, SKY);
    expect(o.light.accent).toBe(normaliseColor(SKY));
    expect(o.light.accent).not.toBe(normaliseColor(DEEP_BLUE));
  });

  it("an accent alone leaves the main colour's surfaces on the Academorix baseline", () => {
    const o = theme(null, SKY);
    for (const m of MODES) {
      const base = baselineTokens(m);
      expect(o[m].accent, m).not.toBe(base.accent);
      expect(o[m].band, m).toBe(base.band);
      expect(o[m]["academy-accent"], m).toBe(base["academy-accent"]);
    }
  });
});

describe("the main colour reaches the band and brand surfaces, never --accent", () => {
  it("changing the main colour moves brand surfaces only, never the accent family", () => {
    const a = theme(DEEP_BLUE, SKY);
    const b = theme(PLUM, SKY);
    const diff = moved(a, b);
    expect(diff).toContain("band");
    expect(diff).toContain("academy-accent");
    for (const n of diff) expect(MAIN_TOKENS.has(n), n).toBe(true);
    for (const n of ACCENT_TOKENS)
      for (const m of MODES) expect(a[m][n], `${m} ${n}`).toBe(b[m][n]);
  });

  it("the band carries the main colour in light and dark", () => {
    const o = theme(DEEP_BLUE, SKY);
    const main = toOklch(normaliseColor(DEEP_BLUE) ?? "");
    for (const m of MODES) {
      const band = toOklch(o[m].band);
      expect(Math.abs(band.h - main.h), m).toBeLessThan(1);
      expect(band.l, m).toBeLessThanOrEqual(BAND_MAX_L);
      expect(o[m].band, m).not.toBe(o[m].accent);
    }
  });

  it("with no accent, the accent role falls back to the main colour (one-colour academies)", () => {
    const o = theme(DEEP_BLUE, null);
    expect(o.light.accent).toBe(normaliseColor(DEEP_BLUE));
    expect(o.findings.some((f) => f.code === "BRAND_TENANT_LINK_DERIVED")).toBe(true);
  });
});

describe("readable on both roles, in both themes", () => {
  it("main colour: a pale main colour gets a deeper band with white text, and readable chips", () => {
    const o = theme("#fde047", SKY);
    for (const m of MODES) {
      expect(toOklch(o[m].band).l, m).toBeLessThanOrEqual(BAND_MAX_L);
      expect(ratio(o[m]["band-foreground"], o[m].band), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(o[m]["academy-accent-foreground"], o[m]["academy-accent"]), m).toBeGreaterThan(
        4.5,
      );
      expect(
        ratio(o[m]["academy-accent-soft-foreground"], o[m]["academy-accent-soft"]),
        m,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("main colour: a deep main colour is the band as chosen", () => {
    const o = theme(DEEP_BLUE, SKY);
    for (const m of MODES) {
      expect(o[m].band, m).toBe(normaliseColor(DEEP_BLUE));
      expect(ratio(o[m]["band-foreground"], o[m].band), m).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("accent: a pale accent keeps its face, takes dark words and a deeper ledge and link", () => {
    const o = theme(DEEP_BLUE, "#d9f99d");
    const t = o.light;
    expect(t.accent).toBe(normaliseColor("#d9f99d"));
    expect(t.keyline).not.toBe(t.accent);
    for (const m of MODES) {
      const p = o[m];
      expect(ratio(p["accent-foreground"], p.accent), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p["accent-soft-foreground"], p["accent-soft"]), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p.link, p.background), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p.link, p.surface), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p.keyline, p.background), m).toBeGreaterThanOrEqual(3);
      expect(ratio(p.keyline, p.surface), m).toBeGreaterThanOrEqual(3);
      expect(ratio(p.focus, p.surface), m).toBeGreaterThanOrEqual(3);
    }
    // Never refused: the ledge and the link are readable shades the engine draws.
    expect(
      accentGateFindings({ ...EMPTY_TENANT_THEME, primary: DEEP_BLUE, accent: "#d9f99d" }),
    ).toEqual([]);
  });

  it("accent: a deep accent is lifted on the dark page and keeps 4.5:1 words in both", () => {
    const o = theme(SKY, "#0b1f4a");
    expect(toOklch(o.dark.accent).l).toBeGreaterThanOrEqual(DARK_MIN_L);
    for (const m of MODES) {
      const p = o[m];
      expect(ratio(p.accent, p.background), m).toBeGreaterThanOrEqual(m === "dark" ? 3 : 1);
      expect(ratio(p["accent-foreground"], p.accent), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p.link, p.background), m).toBeGreaterThanOrEqual(4.5);
      expect(ratio(p.mark, p["accent-soft"]), m).toBeGreaterThanOrEqual(3);
      expect(ratio(p.keyline, p.background), m).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("emails follow the roles", () => {
  it("the band is the main colour, the button and the line under the band the accent", () => {
    const input: TenantThemeInput = { ...EMPTY_TENANT_THEME, primary: DEEP_BLUE, accent: SKY };
    const p = toEmailPalette(computeTheme(input, null, defs), baselineTokens("dark").background);
    expect(p?.band).toBe(DEEP_BLUE);
    expect(p?.accent).toBe(SKY);
    expect(p?.keyline).toBe(SKY);
  });

  it("an accent alone keeps the night band", () => {
    const night = baselineTokens("dark").background;
    const p = toEmailPalette(theme(null, SKY), night);
    expect(p?.band).toBe(toHex(toOklch(night)));
    expect(p?.accent).toBe(SKY);
  });
});
