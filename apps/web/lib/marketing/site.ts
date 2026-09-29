/** Site-wide constants for the marketing app. */

/** Public origin used for canonical URLs, the sitemap and JSON-LD. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://academorix.com").replace(
  /\/$/,
  "",
);

/**
 * The academy console (a separate app) when its URL is known: `NEXT_PUBLIC_CONSOLE_URL`, or the
 * console's dev server (`http://localhost:3200`) under `next dev`. `undefined` in a build that
 * was not given the variable — links into the console then fall back (see `resolveHref`).
 */
export const CONSOLE_ORIGIN: string | undefined =
  process.env.NEXT_PUBLIC_CONSOLE_URL?.replace(/\/$/, "") ||
  (process.env.NODE_ENV === "development" ? "http://localhost:3200" : undefined);

/** The academy console. Sign in lives there. */
export const CONSOLE_URL = CONSOLE_ORIGIN ?? "http://localhost:3200";

export const SITE_NAME = "Academorix";
export const DEMO_HREF = "/demo";

/** Public status page (Better Stack), on its own subdomain. `/resources/status` redirects here. */
export const STATUS_URL = "https://status.academorix.com";
export const SIGN_IN_HREF = CONSOLE_URL;

/**
 * Content links into the console are written `console:/<path>` (in Sanity and the snapshot), so
 * no environment's origin is ever stored in content. `START_FREE_HREF` is the self-serve
 * sign-up; `CONSOLE_HOME_HREF` is the console itself ("Open dashboard").
 */
export const START_FREE_HREF = "console:/sign-up?plan=free";
export const SIGN_IN_CONTENT_HREF = "console:/sign-in";
export const CONSOLE_HOME_HREF = "console:/";

/**
 * Where a `console:` path goes when the console's URL is unknown (a build without the
 * variable): sign-up becomes the demo request for the same plan.
 */
const CONSOLE_FALLBACK: Record<string, (query: string) => string> = {
  "/sign-up": (query) => `/demo${query || "?plan=free"}`,
};

/**
 * The browser href for a content href. `console:/sign-up?plan=free` becomes
 * `${NEXT_PUBLIC_CONSOLE_URL}/sign-up?plan=free`, or `/demo?plan=free` when the console URL is
 * unknown. Every other href is returned as it is.
 */
export function resolveHref(href: string): string {
  if (!href.startsWith("console:")) return href;
  const path = href.slice("console:".length) || "/";
  if (CONSOLE_ORIGIN) return `${CONSOLE_ORIGIN}${path === "/" ? "" : path}`;
  const [pathname = "/", query = ""] = path.split(/(?=\?)/);
  const fallback = CONSOLE_FALLBACK[pathname];
  return fallback ? fallback(query) : `${CONSOLE_URL}${path === "/" ? "" : path}`;
}

/** Absolute URL for a site path. */
export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
