import { hostOf } from "./config.function";
import { config } from "./mode.function";

/*
 * The one place for the map's tile styles. They come from the environment (`VITE_OVERSIGHT_MAP_STYLE_LIGHT` and
 * `_DARK`, lib/config.ts: https, never a key in the URL) and default to CARTO's public Positron / Dark Matter
 * vector styles (no key), the same placeholder the console uses. Later: self-hosted PMTiles in the authority's
 * data region. Changing provider changes the two variables and the Worker's `MAP_TILE_ORIGINS` (the origins the
 * style points at, for the Content-Security-Policy), and nothing else.
 */
export const MAP_STYLES: { readonly light: string; readonly dark: string } = config.mapStyles;

/** The attribution the tiles ask for, shown on every map. */
export const MAP_ATTRIBUTION = "© OpenStreetMap contributors © CARTO";

/**
 * The host the tiles come from today, for the rules page that says where they are served. It is
 * read from the style URL above, so a change of provider changes this file and nothing else.
 */
export const MAP_TILE_HOST = hostOf(MAP_STYLES.light);

/**
 * Past this zoom the areas of one office can be told apart: the office rings split into area
 * rings and the branch pins show. A press on an office's ring flies a little past it, so the ring
 * splits.
 */
export const AREA_ZOOM = 8.2;
