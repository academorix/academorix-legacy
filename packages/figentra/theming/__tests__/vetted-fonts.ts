import {
  ACADEMORIX_CONSOLE_FONT_STACKS,
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";

import { defineFonts } from "../src/core/fonts";

/** The vetted fonts scripts/build.ts writes into assets/css/roles.css (the brand's list). */
export const VETTED_FONTS = defineFonts({
  baseline: ACADEMORIX_FONT_BASELINE,
  fonts: ACADEMORIX_VETTED_FONTS,
});

/** The console's font stacks scripts/build.ts writes into assets/css/roles.css (the brand's). */
export const CONSOLE_FONT_STACKS = ACADEMORIX_CONSOLE_FONT_STACKS;
