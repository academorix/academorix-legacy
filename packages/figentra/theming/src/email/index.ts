/*
 * @academorix/theming/email — the academy palette for email, as hex (email clients don't
 * understand oklch). Light only: emails are light-only (docs/EMAILS.md). Colour roles (CTO 28 Nov):
 * the header band is the theme's `band`, the academy's MAIN colour at ≤ 0.35 L (the dark band rule)
 * with white text when that passes AA, else the baseline night; the button, the line under the band
 * and the links are the ACCENT. The "Powered by" footer keeps the platform's own colours and is not
 * part of this palette (4.3, 4.4).
 */

import { BASELINE_DECLARED } from "../core/baseline";
import { toHex, toOklch } from "../core/color";
import type { ThemeOutput } from "../core/compute";

export { BAND_MAX_L } from "../core/derive";

export interface EmailPalette {
  band: string;
  bandForeground: string;
  keyline: string;
  accent: string;
  accentForeground: string;
  link: string;
}

const hex = (v: string) => toHex(toOklch(v));

/**
 * null for the baseline: the email frame keeps its own night band and volt rule. `baselineBand` is
 * the band an academy with no main colour gets (the frame's night).
 */
export function toEmailPalette(output: ThemeOutput, baselineBand: string): EmailPalette | null {
  if (output.isBaseline) return null;
  const t = output.light;
  // No main colour (or one that cannot carry white text): the frame's own night band.
  const own = t.band !== BASELINE_DECLARED.light.band;
  return {
    band: hex(own ? t.band : baselineBand),
    bandForeground: hex(t["band-foreground"]),
    keyline: hex(t.accent),
    accent: hex(t.accent),
    accentForeground: hex(t["accent-foreground"]),
    link: hex(t.link),
  };
}
