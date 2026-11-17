import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";

import { defineFonts } from "../src/fonts";

/** The vetted fonts scripts/build.ts writes into css/roles.css (the brand's list). */
export const VETTED_FONTS = defineFonts({
  baseline: ACADEMORIX_FONT_BASELINE,
  fonts: ACADEMORIX_VETTED_FONTS,
});
