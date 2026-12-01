// Headers every response of an authority host carries. The page's own calls all go through the same-origin `/api`
// proxy, so `connect-src` names this origin, the map's tile origins, the object store's origin and the error reporter's
// origin only, never the API. This file is the one source of the policy: `public/_headers` is the static-only fallback and says so.
//
// What the Content-Security-Policy allows, source by source (reviewed against what the app loads):
//   script-src   'self'                       the app's own chunks and `boot.js`; no inline script, no eval
//   style-src    'self' 'unsafe-inline'       the theme engine and the component libraries write inline styles
//   img-src      'self' data: blob: <tiles> <store>
//                                             `data:` for small SVGs inside the stylesheet, `blob:` for a file
//                                             preview drawn from fetched bytes, the tile origins for the map's sprite,
//                                             the object store for an authority's published crest (a public address)
//   font-src     'self'                       fonts are files of the app (`assetsInlineLimit` is off for them), never `data:`
//   connect-src  'self' <tiles> <store> <reporter>
//                                             the proxy; the style, tiles and glyphs of the map; a signed file link;
//                                             the error reporter's DSN host (ADR 0008), only when one is configured
//   worker-src   'self' blob:                 MapLibre starts its worker from the app's own chunk, `blob:` is its fallback
//   child-src    'self' blob:                 the same, for browsers that read this older directive
//   frame-ancestors 'none', object-src 'none', base-uri 'self', form-action 'self'

/** The tile origins when `MAP_TILE_ORIGINS` is not set: CARTO's public styles (src/functions/config.function.ts DEFAULT_MAP_STYLES). */
export const DEFAULT_TILE_ORIGINS: readonly string[] = [
  "https://basemaps.cartocdn.com",
  "https://tiles.basemaps.cartocdn.com",
];

/** An https origin, or `null`. `http:` is not allowed in a policy; a wildcard is never one. */
export function httpsOrigin(value: string): string | null {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.hostname.includes("*") ? u.origin : null;
  } catch {
    return null;
  }
}

/** A list of origins (spaces or commas) from a binding; anything that is not an https origin is dropped. */
export function originList(value: string | undefined): string[] {
  const out = new Set<string>();
  for (const part of (value ?? "").split(/[\s,]+/)) {
    const origin = part ? httpsOrigin(part) : null;
    if (origin) out.add(origin);
  }
  return [...out];
}

export interface CspSources {
  /** Where the map's style, tiles, glyphs and sprite come from. */
  tileOrigins: readonly string[];
  /** The object store signed file links point to, or `null` while none is configured. */
  objectStoreOrigin: string | null;
  /** The error reporter's DSN host (`ERROR_REPORTER_ORIGIN`), or `null`/absent while none is configured. */
  reporterOrigin?: string | null;
}

export function buildCsp({ tileOrigins, objectStoreOrigin, reporterOrigin }: CspSources): string {
  const tiles = tileOrigins.join(" ");
  const connect = [
    "'self'",
    ...tileOrigins,
    ...(objectStoreOrigin ? [objectStoreOrigin] : []),
    ...(reporterOrigin ? [reporterOrigin] : []),
  ];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${["'self'", "data:", "blob:", ...(tiles ? [tiles] : []), ...(objectStoreOrigin ? [objectStoreOrigin] : [])].join(" ")}`,
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * The policy from the Worker's bindings (`MAP_TILE_ORIGINS`, `OBJECT_STORE_ORIGIN`, `ERROR_REPORTER_ORIGIN`), the
 * defaults when unset.
 */
export function cspFor(env: {
  MAP_TILE_ORIGINS?: string;
  OBJECT_STORE_ORIGIN?: string;
  ERROR_REPORTER_ORIGIN?: string;
}): string {
  const tiles = originList(env.MAP_TILE_ORIGINS);
  return buildCsp({
    tileOrigins: tiles.length ? tiles : DEFAULT_TILE_ORIGINS,
    objectStoreOrigin: env.OBJECT_STORE_ORIGIN ? httpsOrigin(env.OBJECT_STORE_ORIGIN) : null,
    reporterOrigin: env.ERROR_REPORTER_ORIGIN ? httpsOrigin(env.ERROR_REPORTER_ORIGIN) : null,
  });
}

/** The policy with no binding set. */
export const CSP = cspFor({});

/** On every response. `X-Robots-Tag` is separate: it is decided per host and page (`robotsFor`). */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=()",
};

export const NOINDEX = "noindex, nofollow";

/** What the sign-in context says about a host (`GET /public/sign-in/context?host=`), reduced to what headers need. */
export interface HostPolicy {
  /** `officials`, `register` or `portal`: which of an authority's hosts this is. */
  surface: "officials" | "register" | "portal" | null;
  /** The authority's choice to let search engines list its public register (default: no). */
  indexing: boolean;
}

/** The public register's pages: the list and an academy. Nothing else of this app is ever indexable. */
export const isRegisterPage = (pathname: string): boolean =>
  pathname === "/register" || pathname.startsWith("/register/");

/**
 * Whether a response may be listed by a search engine. The rule, by surface:
 *   - the officials' host, the portal, the demo, an unknown host, every `/api`, `/auth`, asset and other page:
 *     never (`noindex, nofollow`);
 *   - the register host's own `/register` pages: yes, when the authority chose it (`indexing`); otherwise never.
 * A page is never indexable when the host could not be resolved, so a failure of the API only ever hides pages.
 */
export function robotsFor(input: {
  environment: string | undefined;
  pathname: string;
  host: HostPolicy | null;
}): "index" | "noindex" {
  const { environment, pathname, host } = input;
  if (environment === "demo" || !host) return "noindex";
  if (host.surface !== "register" || !host.indexing) return "noindex";
  return isRegisterPage(pathname) ? "index" : "noindex";
}

/** `robots.txt` for the same decision: the register's pages allowed where indexable, everything else refused. */
export function robotsTxt(allowRegister: boolean): string {
  if (!allowRegister) return "User-agent: *\nDisallow: /\n";
  return [
    "User-agent: *",
    "Disallow: /",
    "Allow: /register",
    // The register is drawn by script: the crawler needs the app's own files to read it.
    "Allow: /assets/",
    "Allow: /fonts/",
    "",
  ].join("\n");
}

/** The page an academy off Academorix opens with a token in its address: it leaves with no referrer at all. */
export const NO_REFERRER_PAGES: readonly string[] = ["/confirm-visit", "/invitation"];

/**
 * The referrer policy of a page. The token of `/confirm-visit` sits in the fragment, which a browser never sends
 * in a Referer, so nothing leaks today; the page still sends no referrer, so a later change that moves a token
 * into the path or the query cannot leak it either.
 */
export function referrerPolicyFor(pathname: string): string {
  const route = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  // ACA-2952 u5: the invitation page (`/invitation#token=…`) and an older `/invitation/<token>`,
  // in any letter case (v2: the app's router matches any case).
  return NO_REFERRER_PAGES.includes(route) || route.startsWith("/invitation/")
    ? "no-referrer"
    : (SECURITY_HEADERS["Referrer-Policy"] as string);
}

export interface SecuredOptions {
  /** The path of the request: a page that carries a token sends no referrer (`referrerPolicyFor`). */
  pathname?: string;
  csp?: string;
  robots?: "index" | "noindex";
  /** The build's id (`BUILD_ID`), for support: sent as `X-Oversight-Build`. */
  buildId?: string;
}

export function secured(res: Response, options: SecuredOptions = {}): Response {
  if (res.status === 101) return res; // a WebSocket upgrade cannot be re-wrapped
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (options.csp) out.headers.set("Content-Security-Policy", options.csp);
  if (options.pathname !== undefined)
    out.headers.set("Referrer-Policy", referrerPolicyFor(options.pathname));
  // `public/_headers` may have put a noindex on the file: an indexable page takes it off.
  if (options.robots === "index") out.headers.delete("X-Robots-Tag");
  else out.headers.set("X-Robots-Tag", NOINDEX);
  if (options.buildId && /^[A-Za-z0-9._-]{1,40}$/.test(options.buildId))
    out.headers.set("X-Oversight-Build", options.buildId);
  return out;
}

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "public, max-age=0, must-revalidate";
/** Files that are not content-hashed but change rarely (fonts, the drawn characters): a day. */
const DAY = "public, max-age=86400";
const NO_STORE = "no-store";

/**
 * Cache policy for the static files.
 *   - hashed `/assets/*` never change (immutable); a missing one (an old tab after a deploy) is a plain 404,
 *     never `index.html`, which would be cached as "JavaScript" and fail later;
 *   - a missing file of another folder the app owns (`/fonts`, `/people`, `/crests`) is a 404 as well;
 *   - the HTML (every page address) and `build.json` are never stored: a deploy shows at once, and the page
 *     says which build it is;
 *   - the fonts and drawn characters are kept for a day; everything else (boot.js, the icon) is revalidated.
 * API answers are `no-store` in the proxy (src/worker/proxy.ts).
 */
export function assetCachePolicy(
  pathname: string,
  contentType: string | null,
): { cacheControl: string; notFound: boolean } {
  const html = !contentType || contentType.includes("text/html");
  if ((/^\/(assets|fonts|people|crests)\//.test(pathname) || pathname === "/build.json") && html)
    return { cacheControl: NO_STORE, notFound: true };
  if (pathname.startsWith("/assets/")) return { cacheControl: IMMUTABLE, notFound: false };
  if (pathname === "/build.json") return { cacheControl: NO_STORE, notFound: false };
  if (html) return { cacheControl: NO_STORE, notFound: false };
  if (/^\/(fonts|people|crests)\//.test(pathname)) return { cacheControl: DAY, notFound: false };
  return { cacheControl: REVALIDATE, notFound: false };
}
