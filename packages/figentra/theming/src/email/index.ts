/*
 * @academorix/theming/email — the academy palette for email, as hex (email clients don't
 * understand oklch). Light only: emails are light-only (apps/docs/src/internal/standards/EMAILS.md). The header band is the
 * academy primary at ≤ 0.35 L (the dark band rule) with white text when that passes AA; when it
 * can't, the band stays the baseline night. The "Powered by" footer keeps the platform's own
 * colours and is not part of this palette (4.3, 4.4).
 */

import { contrastRatio, toHex, toOklch, type Oklch } from "../core/color";
import type { ThemeOutput } from "../core/compute";
import { WHITE } from "../core/derive";

export interface EmailPalette {
  band: string;
  bandForeground: string;
  keyline: string;
  accent: string;
  accentForeground: string;
  link: string;
}

/** Below this lightness a band reads as "dark" (brand kit header-band rule). */
export const BAND_MAX_L = 0.35;

/** null for the baseline: the email frame keeps its own night band and volt rule. */
export function toEmailPalette(output: ThemeOutput, baselineBand: string): EmailPalette | null {
  if (output.isBaseline) return null;
  const t = output.light;
  const primary = toOklch(t.accent);
  const darkBand: Oklch = primary.l <= BAND_MAX_L ? primary : { ...primary, l: BAND_MAX_L };
  const night = toOklch(baselineBand);
  const band = contrastRatio(WHITE, darkBand) >= 4.5 ? darkBand : night;
  const keyline = toOklch(t["academy-accent"]);
  return {
    band: toHex(band),
    bandForeground: toHex(WHITE),
    keyline: toHex(keyline),
    accent: toHex(primary),
    accentForeground: toHex(toOklch(t["accent-foreground"])),
    link: toHex(toOklch(t.link)),
  };
}
