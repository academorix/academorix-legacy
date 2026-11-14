/*
 * The one place for the map's tile styles. Today: CARTO's public Positron / Dark Matter vector
 * styles (no key), the same placeholder the console uses. Later: self-hosted PMTiles in the
 * authority's data region. Changing provider changes this file and nothing else.
 */
export const MAP_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
} as const;

/** The attribution the tiles ask for, shown on every map. */
export const MAP_ATTRIBUTION = "© OpenStreetMap contributors © CARTO";
