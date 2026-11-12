import cobalt from "@academorix/theming/swatches/cobalt.png?no-inline";
import coral from "@academorix/theming/swatches/coral.png?no-inline";
import crimson from "@academorix/theming/swatches/crimson.png?no-inline";
import emerald from "@academorix/theming/swatches/emerald.png?no-inline";
import indigo from "@academorix/theming/swatches/indigo.png?no-inline";
import ink from "@academorix/theming/swatches/ink.png?no-inline";
import lavender from "@academorix/theming/swatches/lavender.png?no-inline";
import mint from "@academorix/theming/swatches/mint.png?no-inline";
import sky from "@academorix/theming/swatches/sky.png?no-inline";
import tangerine from "@academorix/theming/swatches/tangerine.png?no-inline";

/*
 * `?no-inline`: each swatch is its own image file, fetched when the Appearance editor shows it.
 * Vite inlines an asset under 4 KiB, so nine of them were ~31 KiB gzip of base64 in the entry
 * chunk that every first load paid for (console bundle budget, row 3.8).
 */

/** One swatch image per Colour Preset, under its Product Name (9.3; Apache-2.0, see the NOTICE). */
export const PRESET_SWATCHES: Readonly<Record<string, string>> = {
  sky,
  mint,
  lavender,
  coral,
  cobalt,
  indigo,
  crimson,
  tangerine,
  emerald,
  ink,
};
