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

/**
 * The host the tiles come from today, for the rules page that says where they are served. It is
 * read from the style URL above, so a change of provider changes this file and nothing else.
 */
export const MAP_TILE_HOST = new URL(MAP_STYLES.light).host;
