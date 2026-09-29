/** Site-wide constants for the marketing app. */

/** Public origin used for canonical URLs, the sitemap and JSON-LD. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://academorix.com").replace(
  /\/$/,
  "",
);

/** The academy console (a separate app). Sign in lives there. */
export const CONSOLE_URL = process.env.NEXT_PUBLIC_CONSOLE_URL ?? "http://localhost:3200";

export const SITE_NAME = "Academorix";
export const DEMO_HREF = "/demo";

/** Public status page (Better Stack), on its own subdomain. `/resources/status` redirects here. */
export const STATUS_URL = "https://status.academorix.com";
export const SIGN_IN_HREF = CONSOLE_URL;

/** Absolute URL for a site path. */
export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
