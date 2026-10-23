// Production host map (ADR 0014 §1, row 20.37), applied by the console Worker before assets:
//   console.academorix.com → 301 app.academorix.com (path + query kept: old links, desktop)
//   auth.academorix.com    serves the sign-in screens only; anything else → app.
//   app. / <slug>.         sign-in screens → auth., carrying `?workspace=<slug>` so the page stays
//                          branded and sign-in returns to the academy host (a hint, checked by the SPA)
// Staging, workers.dev, localhost and custom domains are left alone (staging keeps today's hosts
// until it has its own domain, §3; custom domains sign in by PKCE redirect, §4 — custom-host.ts).

export const APEX = "academorix.com";
export const AUTH_HOST = `auth.${APEX}`;
export const APP_HOST = `app.${APEX}`;

/** SPA routes that belong on the sign-in host. */
export const AUTH_PATHS: ReadonlySet<string> = new Set([
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/session-expired",
  "/signed-out",
  // Mints the one-time code a custom domain exchanges for its own session (custom-host.ts).
  "/custom-host",
]);

export interface Redirect {
  status: 301 | 302;
  location: string;
}

// Files (`/assets/x.js`, `/favicon.svg`) are served on every host; only page routes move.
const isFile = (path: string) => path.startsWith("/assets/") || /\.[a-z0-9]+$/i.test(path);

export function hostRedirect(url: URL): Redirect | null {
  const host = url.hostname.toLowerCase();
  const route = url.pathname.replace(/\/+$/, "") || "/";
  if (host === `console.${APEX}`)
    return { status: 301, location: `https://${APP_HOST}${url.pathname}${url.search}` };
  if (isFile(url.pathname)) return null;
  if (host === AUTH_HOST)
    return AUTH_PATHS.has(route)
      ? null
      : { status: 302, location: `https://${APP_HOST}${url.pathname}${url.search}` };
  if (!AUTH_PATHS.has(route) || !host.endsWith(`.${APEX}`)) return null;
  const label = host.slice(0, -(APEX.length + 1));
  if (label.includes(".")) return null;
  const q = new URLSearchParams(url.search);
  if (host !== APP_HOST) q.set("workspace", label);
  const search = q.toString();
  return {
    status: 302,
    location: `https://${AUTH_HOST}${url.pathname}${search ? `?${search}` : ""}`,
  };
}

/** Our own hosts on the apex that are never a workspace. */
const OWN_LABELS: ReadonlySet<string> = new Set(["app", "auth", "console", "api", "www", "ops"]);

/**
 * The workspace label of a page request on `<slug>.academorix.com`, else null. The Worker asks
 * the API whether that slug moved (an address change keeps a 301 for 90 days, ADR 0014 §2).
 */
export function workspaceLabel(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (isFile(url.pathname) || !host.endsWith(`.${APEX}`)) return null;
  const label = host.slice(0, -(APEX.length + 1));
  return !OWN_LABELS.has(label) && /^[a-z][a-z0-9-]{2,62}$/.test(label) ? label : null;
}

/** Where the slug-move lookup lives (tenancy `GET /public/tenancy/slug-moves/:slug`). */
export const slugMoveUrl = (label: string) =>
  `https://api.${APEX}/public/tenancy/slug-moves/${encodeURIComponent(label)}`;

/** The permanent move from an old workspace host to the academy's new one, path + query kept. */
export function slugMoveRedirect(url: URL, slug: string): Redirect | null {
  if (!/^[a-z][a-z0-9-]{2,62}$/.test(slug) || slug === workspaceLabel(url)) return null;
  return { status: 301, location: `https://${slug}.${APEX}${url.pathname}${url.search}` };
}

/** Where a sign-in on the auth host continues: the academy host it came from, else `app.`. */
export function afterSignInOrigin(workspace: string | null): string {
  return `https://${workspace ? `${workspace}.${APEX}` : APP_HOST}`;
}

/**
 * Headers every console response carries (ADR 0014 §9). The full CSP with an explicit
 * `connect-src` and HSTS `preload` wait until every host is HTTPS and the analytics hosts are
 * final — shortcut: framing + referrer + MIME + permissions only; add `connect-src` with row 20.39.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // camera / geolocation stay `self`: the front-desk pickup scan uses them.
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self), payment=(self)",
};
