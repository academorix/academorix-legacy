/**
 * The brand's rules and faces as the press kit's brand guide shows them (ACA-2340): the logo's
 * minimum size and clear space (`@academorix/brand/LOGO.md`), the lean (`--lean` in tokens.css) and
 * each type face with its families, weights, stack token and licence. The families and licences
 * come from `@academorix/brand/theme-definitions`; the weights are the ones `src/styles/fonts.css`
 * ships. `scripts/__tests__/brand-palette.test.mjs` reads LOGO.md, tokens.css and fonts.css and fails when
 * one of these drifts, so the page never states a rule the brand files do not.
 */
import {
  ACADEMORIX_CYRILLIC_FALLBACK,
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";

import type { PressTypeFace } from "../../constants/marketing/content/schema/land/company.constant";

/** LOGO.md "Minimum size" and "Clear space". */
export const LOGO_RULES = {
  /** The wordmark is never narrower than this on screen. */
  minWidthPx: 96,
  /** ... or this in print. */
  minWidthMm: 22,
  /** The symbol's clear space, one x: this share of the symbol's height. */
  symbolX: { num: 7, den: 64 },
} as const;

/** The lean of titles, the current-page tick, the speed bar and the slash (`--lean`). */
export const LEAN_DEG = -12;

/** The first family of a CSS stack: `'"Barlow Condensed", "Roboto…'` → `Barlow Condensed`. */
const first = (stack: string) => stack.split(",")[0]!.trim().replace(/^"|"$/g, "");

const licence = (family: string) =>
  ACADEMORIX_VETTED_FONTS.find((f) => f.family === family || f.displayFamily === family)?.licence;

/** `OFL-1.1` → `OFL 1.1`. */
const words = (spdx: string | undefined) => (spdx ?? "OFL-1.1").replace(/-(?=\d)/, " ");

const specimen = (family: string) =>
  `https://fonts.google.com/specimen/${encodeURIComponent(family).replace(/%20/g, "+")}`;

export interface TypeFace {
  /** The families, in the order the stack names them. */
  families: string[];
  /** Weights shipped by `src/styles/fonts.css` (`"800 italic"` for an italic). */
  weights: string[];
  /** The stack tokens that use it. */
  tokens: string[];
  licence: string;
  /** Each family's Google Fonts page. */
  links: string[];
}

const face = (families: string[], weights: string[], tokens: string[], lic: string): TypeFace => ({
  families,
  weights,
  tokens,
  licence: lic,
  links: families.map(specimen),
});

const display = first(ACADEMORIX_FONT_BASELINE.display);
const sans = first(ACADEMORIX_FONT_BASELINE.sans);
const arabicDisplay = first(ACADEMORIX_FONT_BASELINE.arabicDisplay);
const arabic = first(ACADEMORIX_FONT_BASELINE.arabic);
const endorse = ACADEMORIX_VETTED_FONTS.find((f) => f.id === "geist")!.family;
const endorseArabic = ACADEMORIX_VETTED_FONTS.find((f) => f.id === "ibm-plex-sans-arabic")!.family;

/** Every face the brand sets, by its role on the page. */
export const TYPE_FACES: Record<PressTypeFace, TypeFace> = {
  display: face(
    [display],
    ["800", "900", "800 italic", "900 italic"],
    ["--font-display"],
    words(licence(display)),
  ),
  sans: face([sans], ["400", "500", "600", "700"], ["--font-sans"], words(licence(sans))),
  endorse: face(
    [endorse, `${endorse} Mono`],
    ["400", "500", "600", "700", "mono 400", "mono 500"],
    ["--font-endorse", "--font-mono"],
    words(licence(endorse)),
  ),
  arabic: face(
    [arabicDisplay, arabic, endorseArabic],
    [`${arabicDisplay} 700 800`, `${arabic} 400 500 700`, "Plex 500 600"],
    ["--font-arabic-display", "--font-arabic"],
    words(licence(arabic)),
  ),
  cyrillic: face(
    [ACADEMORIX_CYRILLIC_FALLBACK.sans, ACADEMORIX_CYRILLIC_FALLBACK.display],
    ["400–700", "800 900 italic"],
    ["ACADEMORIX_CYRILLIC_FALLBACK"],
    "Apache 2.0 / OFL 1.1",
  ),
};
