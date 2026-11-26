/*
 * Satellite imagery on the venue maps (owner item E2, 20 Nov): the academy's console draws Esri's World Imagery base map and the
 * managers trace on it. The Esri key is a PUBLIC ArcGIS Location Platform API key limited to the Basemaps privilege and to the
 * referrers https://*.academorix.com, https://*.academorix.online and http://localhost:*; it is not a secret in the strict sense
 * (it ends up in the browser), but it is still kept out of the code and the bundle: this service hands it to a signed-in manager's
 * browser only when the request comes from one of those hosts. Any other host (an academy's own custom domain, another site) gets
 * "not available" and the map keeps its own base style (a server-side tile route for custom domains is a separate piece).
 * Pure: the host rule and the style address, tested alone. The key itself is never logged, audited or put in an error.
 */

/** The Esri Basemap Styles API: the imagery style; the key travels as `token`, which MapLibre appends to the style address. */
export const ESRI_IMAGERY_STYLE = "arcgis/imagery";
const STYLE_BASE = "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles";

/** The hostname of an Origin or Referer value, lower-cased, with its scheme; null for anything that is not an http(s) address. */
function parse(value: string | null | undefined): { scheme: string; host: string } | null {
  if (!value || value.length > 2048) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { scheme: u.protocol, host: u.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

/** Whether the key may go to a page on this Origin / Referer: https on academorix.com or .online (and their subdomains), http on localhost. */
export function imageryAllowedFor(origin: string | null | undefined): boolean {
  const o = parse(origin);
  if (!o) return false;
  if (o.scheme === "http:") return o.host === "localhost";
  return ["academorix.com", "academorix.online"].some(
    (d) => o.host === d || o.host.endsWith(`.${d}`),
  );
}

/** The style address a map loads, key included: only ever built for an allowed caller, and never stored. */
export function imageryStyleUrl(key: string): string {
  return `${STYLE_BASE}/${ESRI_IMAGERY_STYLE}?token=${encodeURIComponent(key)}`;
}
