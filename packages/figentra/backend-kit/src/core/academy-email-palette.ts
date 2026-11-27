import {
  baselineTokens,
  defineFonts,
  definePresets,
  previewTheme,
  readTenantTheme,
} from "@academorix/theming";
import { toEmailPalette, type EmailPalette } from "@academorix/theming/email";

/*
 * Spec 043, 4.3: the academy's email palette (header band + keyline) from its Tenant Theme
 * Input. Light only (emails are light-only); an unusable or absent theme gives null, so the
 * frame keeps the product's own band and rule. The "Powered by" footer never changes.
 *
 * Product-free: the product passes its font baseline and vetted fonts (its brand package).
 */

export type EmailPaletteFonts = Parameters<typeof defineFonts>[0];

/** The palette reader for one product's fonts: `(theme) => palette | null`. */
export function defineAcademyEmailPalette(
  fonts: EmailPaletteFonts,
): (theme: unknown) => EmailPalette | null {
  const defs = { fonts: defineFonts(fonts), presets: definePresets([]) };
  return (theme) => {
    const input = readTenantTheme(theme);
    if (!input) return null;
    return toEmailPalette(previewTheme(input, null, defs), baselineTokens("dark").background);
  };
}
