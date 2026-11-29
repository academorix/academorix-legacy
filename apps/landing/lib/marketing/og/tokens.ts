/**
 * Brand colours for OG images. Satori cannot resolve CSS variables or oklch, so these are
 * the sRGB conversions of the `@academorix/brand/tokens.css` oklch values (not new colours).
 */
export const OG_COLORS = {
  night: "#090b08", // --night oklch(0.145 0.006 125)
  surface: "#131411", // .dark --surface oklch(0.19 0.006 125)
  chalk: "#f5f5f4", // --chalk
  muted: "#abada9", // .dark --muted
  volt: "#b5ff56", // --volt oklch(0.92 0.209 130), gamut-clamped
  ink: "#080906", // --ink
  team: "#019f68",
  aquatic: "#2e97ca",
  individual: "#e6803a",
  combat: "#b6303e",
  community: "#916cb9",
  youth: "#d863a0",
  academic: "#4d57b7",
  elite: "#2d2f29",
} as const;

export type OgTint = keyof typeof OG_COLORS;

/** Open Graph's large-card size (also X's `summary_large_image`). */
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/**
 * The Paper product frame on a share picture (PAGE-TYPES 7: light on the Night ground). sRGB
 * conversions of the brand's paper surface, hairline and soft tints, as above: not new colours.
 */
export const OG_PAPER = {
  paper: "#f6f7f2",
  line: "#dcddd4",
  ink: "#080906",
  muted: "#5f625a",
  limeSoft: "#e5f7c4",
  limeInk: "#2c4a05",
  warmSoft: "#fde3cf",
  warmInk: "#9a420d",
  greySoft: "#e9eae3",
} as const;
