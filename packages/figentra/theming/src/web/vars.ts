/*
 * The CSS variables a Theme Output sets on `:root` for one mode. One function, used by both the
 * runtime (`applyTheme`) and the stored Pre-paint Theme, so what the pre-paint script applies
 * before first paint is exactly what the runtime applies after compute (Property 7).
 */

import { toHex, toOklch } from "../core/color";
import type { ThemeOutput } from "../core/compute";
import { rowSelectedColour } from "../core/semantic";
import { TOKEN_NAMES, type ColorMode, type ModePreference } from "../core/tokens";

export type CssVars = Record<`--${string}`, string>;

/**
 * Every variable the runtime may set or clean up (so a switch back to baseline can remove them
 * all). `--radius` and `--field-radius` are no longer written (the corner roles live in
 * css/roles.css, never inline) but stay listed, so a value an older session left inline on
 * `<html>` is removed on the next apply.
 */
export const MANAGED_VARS: readonly `--${string}`[] = [
  ...TOKEN_NAMES.map((n) => `--${n}` as const),
  "--radius",
  "--field-radius",
  // The selected row, reduced per academy (CN-1d); the baseline keeps the stylesheet's mix.
  "--surface-selected",
  // Fonts are no longer written inline (R1-38c): an inline value beats the `:lang(ar)` rules.
  // The names stay managed so a value an older session left inline is removed on the next apply.
  "--font-sans",
  "--font-display",
  "--font-arabic",
  "--font-arabic-display",
];

/**
 * Tokens css/roles.css owns in the console and Ops, so the run time must not write them: an inline
 * value would beat the stylesheet. The field fill is the card's own colour there (`var(--surface)`),
 * which follows an academy's surface by itself. The three edge colours are still written. The name
 * stays in `MANAGED_VARS`, so an inline fill left by an older session is removed on the next apply.
 */
const ROLES_OWN: ReadonlySet<string> = new Set(["field-background"]);

/** The variables for a mode. The baseline sets none: the stylesheet already is the baseline. */
export function cssVariables(output: ThemeOutput, mode: ColorMode): CssVars {
  if (output.isBaseline) return {};
  const vars: CssVars = {};
  for (const n of TOKEN_NAMES) if (!ROLES_OWN.has(n)) vars[`--${n}`] = output[mode][n];
  // CN-1d: the stylesheet mixes the accent in at a fixed share, which an academy's darker accent
  // can push below 4.5:1 for muted text; the run time writes the reduced mix (rowSelectedMix).
  vars["--surface-selected"] = rowSelectedColour(output[mode], mode);
  return vars;
}

/** The root attribute that names an academy's vetted font; the stylesheet maps it to the font variables. */
export const FONT_ATTRIBUTE = "data-academy-font";

/**
 * A Theme Output that names the vetted font it was computed with (`null` = the baseline face).
 * `computeTheme` sets it from the academy's `fontId` once the id is known to the vetted list.
 */
export type ThemeOutputWithFont = ThemeOutput & { fontId?: string | null };

/** The vetted font id for the root attribute, or null (absent: the baseline, and every baseline theme). */
export function fontIdOf(output: ThemeOutputWithFont): string | null {
  return output.isBaseline ? null : (output.fontId ?? null);
}

/** Root font size for a text scale ("" = the stylesheet's own 100%). */
export const rootFontSize = (scale: number): string => (scale === 1 ? "" : `${scale * 100}%`);

/**
 * The Pre-paint Theme record's version. Readers (`createThemeStorage().read`, the Pre-paint
 * Script inlined in apps/academorix/console/index.html) ignore any other version, so the page then paints
 * with the stylesheet's default tokens and the real theme applies on load. Bump it whenever the
 * variables a record carries change meaning.
 *
 * 4: a personal colour recolours accent surfaces only (ACA-2372): a record written before it has
 * no `--chart-accent` and still carries the old tinted surfaces for a person with a preset
 * colour, which would flash the old look on the first paint after the deploy.
 * 3: no inline fonts, the academy font travels as `font` (an attribute). A version 2 record
 * still carries inline fonts that would beat the Arabic rules, and a version 1 record paints the
 * old corners.
 */
export const PREPAINT_VERSION = 4 as const;

/** What the Pre-paint Theme stores (small, JSON-safe, enough to paint without computing). */
export interface PrePaintRecord {
  v: typeof PREPAINT_VERSION;
  hash: string;
  mode: ModePreference;
  vars: Record<ColorMode, CssVars>;
  fontSize: string;
  /** The vetted font id for `data-academy-font`, null for the baseline face. */
  font: string | null;
  logo: ThemeOutput["logo"];
  isBaseline: boolean;
  /**
   * The browser-chrome colour per mode (`<meta name="theme-color">`, hex like `themeColor`), so a
   * return visit paints the academy's bar before the app mounts. Optional: a record written
   * before it simply leaves the static tags.
   */
  tc?: Record<ColorMode, string>;
}

export function prePaintRecord(output: ThemeOutputWithFont): PrePaintRecord {
  return {
    v: PREPAINT_VERSION,
    hash: output.hash,
    mode: output.mode,
    vars: { light: cssVariables(output, "light"), dark: cssVariables(output, "dark") },
    fontSize: rootFontSize(output.textScale),
    font: fontIdOf(output),
    logo: output.logo,
    isBaseline: output.isBaseline,
    tc: {
      light: toHex(toOklch(output.light.background)),
      dark: toHex(toOklch(output.dark.background)),
    },
  };
}

/** `system` → the OS scheme; otherwise the preference itself. */
export function resolveMode(pref: ModePreference, prefersDark: boolean): ColorMode {
  return pref === "system" ? (prefersDark ? "dark" : "light") : pref;
}
