/*
 * A brand palette from one colour (owner asks 2026-10-17 §5, branding step): eleven OKLCH shades
 * 50…950 on the primary's hue, the derived secondary, and the filled colour with its contrast-
 * checked foreground in light and dark. Display only — the theme itself is still computed by
 * `computeTheme` from the same primary, so the preview and the saved theme agree.
 */

import { clamp, contrastRatio, parseColor, toHex, type Oklch } from "./color";
import { accentFamily, deriveAccent } from "./derive";

export const PALETTE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type PaletteStep = (typeof PALETTE_STEPS)[number];

/** Target lightness per step: an even ramp from paper (0.97) to near-ink (0.22). */
const STEP_L: Readonly<Record<PaletteStep, number>> = {
  50: 0.97,
  100: 0.935,
  200: 0.88,
  300: 0.8,
  400: 0.71,
  500: 0.62,
  600: 0.54,
  700: 0.46,
  800: 0.38,
  900: 0.3,
  950: 0.22,
};

export interface PaletteFill {
  /** `#rrggbb` */
  fill: string;
  foreground: string;
  /** WCAG contrast of `foreground` on `fill`. */
  ratio: number;
}

export interface BrandPalette {
  shades: Readonly<Record<PaletteStep, string>>;
  secondary: string;
  light: PaletteFill;
  dark: PaletteFill;
}

/** Chroma eases off towards the light and dark ends so the ramp stays inside sRGB. */
const shade = (c: Oklch, l: number): Oklch => ({
  l,
  c: c.c * clamp(1 - Math.abs(l - 0.6) * 1.3, 0.12, 1),
  h: c.h,
  alpha: 1,
});

/** Null when `primary` isn't a colour `parseColor` reads (hex or oklch). */
export function brandPalette(primary: string): BrandPalette | null {
  const p = parseColor(primary);
  if (!p) return null;
  const base: Oklch = { ...p, alpha: 1 };
  const shades = Object.fromEntries(
    PALETTE_STEPS.map((s) => [s, toHex(shade(base, STEP_L[s]))]),
  ) as Record<PaletteStep, string>;
  const fill = (mode: "light" | "dark"): PaletteFill => {
    const f = accentFamily(base, mode);
    return {
      fill: toHex(f.base),
      foreground: toHex(f.foreground),
      ratio: Math.round(contrastRatio(f.foreground, f.base) * 100) / 100,
    };
  };
  return {
    shades,
    secondary: toHex(deriveAccent(base)),
    light: fill("light"),
    dark: fill("dark"),
  };
}
