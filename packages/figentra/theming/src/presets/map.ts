/*
 * Upstream preset name → neutral Product Name (requirement 8.6). The ONLY place the upstream
 * names appear outside the vendored stylesheet; used by the build script, never by a UI.
 */
export const UPSTREAM_TO_PRODUCT: Readonly<Record<string, string>> = {
  sky: "sky",
  mint: "mint",
  lavender: "lavender",
  airbnb: "coral",
  coinbase: "cobalt",
  discord: "indigo",
  netflix: "crimson",
  rabbit: "tangerine",
  spotify: "emerald",
  uber: "ink",
};

/** Swatch images in the upstream docs (`assets/themes/<name>.png`) → Product Name. */
export const UPSTREAM_SWATCH_TO_PRODUCT: Readonly<Record<string, string>> = {
  ...UPSTREAM_TO_PRODUCT,
  // Upstream ships no swatch for the black-accent preset; its "black" image is the match.
  black: "ink",
};
