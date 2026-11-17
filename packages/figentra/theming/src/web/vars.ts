/*
 * The CSS variables a Theme Output sets on `:root` for one mode. One function, used by both the
 * runtime (`applyTheme`) and the stored Pre-paint Theme, so what the pre-paint script applies
 * before first paint is exactly what the runtime applies after compute (Property 7).
 */

import type { ThemeOutput } from "../core/compute";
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
  vars["--font-sans"] = output.fonts.sans;
  vars["--font-display"] = output.fonts.display;
  vars["--font-arabic"] = output.fonts.arabic;
  vars["--font-arabic-display"] = output.fonts.arabicDisplay;
  return vars;
}

/** Root font size for a text scale ("" = the stylesheet's own 100%). */
export const rootFontSize = (scale: number): string => (scale === 1 ? "" : `${scale * 100}%`);

/** What the Pre-paint Theme stores (small, JSON-safe, enough to paint without computing). */
export interface PrePaintRecord {
  /** 2: no radius, a real field edge. A version 1 record paints the old corners for a frame, so it is ignored. */
  v: 2;
  hash: string;
  mode: ModePreference;
  vars: Record<ColorMode, CssVars>;
  fontSize: string;
  logo: ThemeOutput["logo"];
  isBaseline: boolean;
}

export function prePaintRecord(output: ThemeOutput): PrePaintRecord {
  return {
    v: 2,
    hash: output.hash,
    mode: output.mode,
    vars: { light: cssVariables(output, "light"), dark: cssVariables(output, "dark") },
    fontSize: rootFontSize(output.textScale),
    logo: output.logo,
    isBaseline: output.isBaseline,
  };
}

/** `system` → the OS scheme; otherwise the preference itself. */
export function resolveMode(pref: ModePreference, prefersDark: boolean): ColorMode {
  return pref === "system" ? (prefersDark ? "dark" : "light") : pref;
}
