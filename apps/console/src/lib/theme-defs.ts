import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import {
  defineFonts,
  definePresets,
  VENDORED_PRESETS,
  type ThemeDefinitions,
} from "@academorix/theming";

/*
 * The console's theming definitions (spec 043): the Academorix vetted fonts and the vendored
 * colour presets, handed to @academorix/theming (which names neither).
 */
export const THEME_DEFS: ThemeDefinitions = {
  fonts: defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS }),
  presets: definePresets(VENDORED_PRESETS),
};

/** Storage prefix for the pre-paint theme (must match index.html's inline script). */
export const THEME_STORAGE_PREFIX = "academorix";
