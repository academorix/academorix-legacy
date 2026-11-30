/*
 * The map's style URLs (V10). Until our own OpenStreetMap tiles are served from our UAE storage (the 17 Nov 2026 decision), the
 * console falls back to CARTO's public styles, which means CARTO sees which venue a person opens. `VITE_MAP_STYLE_LIGHT` and
 * `VITE_MAP_STYLE_DARK` name our own style files (build-time, https only); a value that is missing, empty, not a string or not
 * an https URL is ignored and the CARTO style stays, so a typo can never leave a map blank or point it at a plain-http host.
 */
export const CARTO_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
} as const;

/** An https URL without credentials, or null. */
export function httpsStyleUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Our own styles where given and valid, CARTO's otherwise (each theme on its own). */
export function resolveMapStyles(light: unknown, dark: unknown): { light: string; dark: string } {
  return {
    light: httpsStyleUrl(light) ?? CARTO_STYLES.light,
    dark: httpsStyleUrl(dark) ?? CARTO_STYLES.dark,
  };
}
