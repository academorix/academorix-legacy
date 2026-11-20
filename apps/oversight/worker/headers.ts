// Headers every response of an authority host carries. The equivalent of `public/_headers` (which the
// static demo address uses) with one difference: the page's own calls all go through the same-origin
// `/api` proxy, so `connect-src` names this origin and the map's tile host only, never the API.

/** The map's tile host and style host (src/lib/map-config.ts): the only address outside the app's own. */
export const TILE_HOSTS = ["https://basemaps.cartocdn.com", "https://tiles.basemaps.cartocdn.com"];

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${TILE_HOSTS.join(" ")}`,
  "font-src 'self' data:",
  `connect-src 'self' ${TILE_HOSTS.join(" ")}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  // An authority's command centre is never listed in search, on any host.
  "X-Robots-Tag": "noindex, nofollow",
};

export function secured(res: Response): Response {
  if (res.status === 101) return res; // a WebSocket upgrade cannot be re-wrapped
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

/**
 * Cache policy for the static files. Hashed `/assets/*` never change; a missing one (an old tab after a
 * deploy) is a plain 404, never `index.html`, which would be cached as "JavaScript" and fail later.
 * Everything else is revalidated on every load, so a deploy shows at once.
 */
export function assetCachePolicy(
  pathname: string,
  contentType: string | null,
): { cacheControl: string; notFound: boolean } {
  if (pathname.startsWith("/assets/")) {
    if (!contentType || contentType.includes("text/html"))
      return { cacheControl: "no-store", notFound: true };
    return { cacheControl: "public, max-age=31536000, immutable", notFound: false };
  }
  return { cacheControl: "public, max-age=0, must-revalidate", notFound: false };
}
