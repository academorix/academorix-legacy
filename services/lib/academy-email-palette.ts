import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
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
 * frame keeps the Academorix night band and volt rule. The "Powered by" footer never changes.
 *
 * Product code (it names the brand's fonts), so it lives beside the services, not in the shared
 * backend kit.
 */
const DEFS = {
  fonts: defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS }),
  presets: definePresets([]),
};

export function academyEmailPalette(theme: unknown): EmailPalette | null {
  const input = readTenantTheme(theme);
  if (!input) return null;
  return toEmailPalette(previewTheme(input, null, DEFS), baselineTokens("dark").background);
}
