import { CREDENTIAL_PAGE } from "./credential-links.ts";
// Host map (ADR 0014 §1, row 20.37), applied by the console Worker before assets, under the
// environment's base domain (`APEX` var in wrangler.jsonc — `academorix.com` in production, the
// staging domain once it exists, "" = no host map):
//   console.<apex>   the console (owner 25 Nov: the only production console address)
//   app.<apex>       retired: every request → 301 console.<apex>, path + query kept, nothing else
//                    (old links, bookmarks, older desktop and phone builds)
//   auth.<apex>      serves the sign-in screens only; anything else → console.
//   console. / <slug>. sign-in screens → auth., carrying `?workspace=<slug>` so the page stays
//                    branded and sign-in returns to the academy host (a hint, checked by the SPA)
//   go.<apex>/app    → the landing's `/app` smart link (App Store / Google Play / download page)
//   go.<apex>/<code> → the API's short-link resolver (`GET /go/:code`, notifications)
//   docs. help. hub. … a reserved host this Worker does not serve answers "Nothing here"
//                    (404, a link to the website), never the sign-in (reservedHost below)
// workers.dev, localhost and custom domains are left alone (custom domains sign in by PKCE
// redirect, §4 — custom-host.ts).

/** Production's base domain; the Worker reads its own from `env.APEX`. */
export const APEX = "academorix.com";
export const authHost = (apex: string = APEX) => `auth.${apex}`;
/** The console's own host: the only production console address (owner 25 Nov). */
export const consoleHost = (apex: string = APEX) => `console.${apex}`;
/** The retired console host: kept as a Custom Domain only to 301 to `console.` (appHostRedirect). */
export const appHost = (apex: string = APEX) => `app.${apex}`;

/**
 * The retired `app.<apex>` answers every request (pages, files, API-looking paths alike) with a
 * permanent move to the same path and query on `console.<apex>`, and does nothing else. The Worker
 * checks it first; `console.` itself is never redirected, so the two can't loop.
 */
export function appHostRedirect(url: URL, apex: string = APEX): Redirect | null {
  if (!apex || url.hostname.toLowerCase() !== appHost(apex)) return null;
  return { status: 301, location: `https://${consoleHost(apex)}${url.pathname}${url.search}` };
}

/**
 * The share card's absolute address on the host that was asked (`og:image`, `twitter:image`).
 * `index.html` is one static file for every host (console., auth., an academy's `<slug>.` or its custom
 * domain), so it can only hold the relative `/og.png`; scrapers (X, WhatsApp, Slack) do not run
 * scripts and ignore a relative image, which showed a blank file icon in a pasted link (ACA-2093).
 */
export function shareImageUrl(url: URL): string {
  return `${url.origin}/og.png`;
}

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
  // A realm's single sign-on returns here: the hand-off becomes the session on this host (ADR 0056).
  "/sso/complete",
  // A chat linking to the Academorix Assistant (ACA-2718): the sign-in link in the chat lands here.
  "/link/chat",
  // The Oversight invitation (ACA-2998 F22): the emailed link and the Oversight Worker's hand-off land
  // on the sign-in host, where the invited person signs in and accepts.
  "/authority-invite",
  "/authority-invitation",
  // The person's own account (ACA-2852): linked sign-ins and account deletion, outside any academy.
  "/account",
]);

export interface Redirect {
  status: 301 | 302;
  location: string;
}

// Files (`/assets/x.js`, `/favicon.svg`) are served on every host; only page routes move.
const isFile = (path: string) => path.startsWith("/assets/") || /\.[a-z0-9]+$/i.test(path);

/**
 * Cache policy for what the console serves. Hashed `/assets/*` never change, so browsers keep
 * them for a year; a missing one (an old tab after a deploy) is a plain 404, never the SPA's
 * index.html, which would be cached as "JavaScript" and fail later. Everything else (index.html,
 * sw.js, registerSW.js, the manifest) is revalidated on every load so a deploy shows at once.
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

/**
 * Stripe Connect OAuth returns to one fixed URL per environment (`<console>/stripe/connect/return`;
 * Stripe takes no wildcards). Hand it to the API, which 302s to the academy's own page.
 */
export function stripeConnectReturn(url: URL, apiOrigin: string | undefined): Redirect | null {
  if (!apiOrigin || url.pathname.replace(/\/+$/, "") !== "/stripe/connect/return") return null;
  return {
    status: 302,
    location: `${apiOrigin.replace(/\/+$/, "")}/commerce/connect/oauth-return${url.search}`,
  };
}

export function hostRedirect(url: URL, apex: string = APEX): Redirect | null {
  if (!apex) return null;
  const host = url.hostname.toLowerCase();
  const route = url.pathname.replace(/\/+$/, "") || "/";
  const retired = appHostRedirect(url, apex);
  if (retired) return retired;
  const home = consoleHost(apex);
  const auth = authHost(apex);
  if (host === `go.${apex}`)
    return route === "/app"
      ? { status: 302, location: `https://${apex}/app${url.search}` }
      : { status: 302, location: `https://api.${apex}/go${route === "/" ? "" : route}` };
  if (isFile(url.pathname)) return null;
  if (host === auth)
    return AUTH_PATHS.has(route)
      ? null
      : { status: 302, location: `https://${home}${url.pathname}${url.search}` };
  if (!AUTH_PATHS.has(route) || !host.endsWith(`.${apex}`)) return null;
  const label = host.slice(0, -(apex.length + 1));
  if (label.includes(".")) return null;
  const q = new URLSearchParams(url.search);
  if (host !== home) q.set("workspace", label);
  const search = q.toString();
  return {
    status: 302,
    location: `https://${auth}${url.pathname}${search ? `?${search}` : ""}`,
  };
}

/** Our own hosts on the apex that are never a workspace. */
const OWN_LABELS: ReadonlySet<string> = new Set([
  "app",
  "auth",
  "console",
  "api",
  "www",
  "ops",
  "go",
  // The academy-website apexes (ADR-0021 §4): served by the sites Worker, never a workspace.
  "sites",
  "sites-staging",
]);

/**
 * The workspace label of a page request on `<slug>.academorix.com`, else null. The Worker asks
 * the API whether that slug moved (an address change keeps a 301 for 90 days, ADR 0014 §2).
 */
export function workspaceLabel(url: URL, apex: string = APEX): string | null {
  const host = url.hostname.toLowerCase();
  if (!apex || isFile(url.pathname) || !host.endsWith(`.${apex}`)) return null;
  const label = host.slice(0, -(apex.length + 1));
  return !OWN_LABELS.has(label) && !isReservedLabel(label) && /^[a-z][a-z0-9-]{2,62}$/.test(label)
    ? label
    : null;
}

/**
 * Label families no academy can have (= RESERVED_WORKSPACE_SLUG_PATTERNS in
 * packages/academorix/domain/src/core/platform/signup.ts; scripts/__tests__/hosts.test.mjs fails when they drift): every
 * `<name>-staging` host, among them the staging academy sites `<slug>-sites-staging.academorix.com`
 * (ACA-2171, served by the staging edge and the sites Worker, never the console), and the CI cache
 * hosts `turbo-…`.
 */
export const RESERVED_LABEL_PATTERNS: readonly RegExp[] = [/-staging$/, /^turbo-/];

const isReservedLabel = (label: string): boolean =>
  RESERVED_LABELS.has(label) || RESERVED_LABEL_PATTERNS.some((p) => p.test(label));

/**
 * Labels no academy can have, so `<label>.academorix.com` is never a workspace (ACA-2032). The
 * same words as RESERVED_WORKSPACE_SLUGS in packages/academorix/domain/src/core/platform/signup.ts, which
 * sign-up refuses; scripts/__tests__/hosts.test.mjs fails when the two lists drift. Kept here, not imported,
 * so the edge Worker stays free of the domain package (worker/ imports only its own files, and the
 * node test loads this file directly). Add a word there first, then the same word here.
 */
export const RESERVED_LABELS: ReadonlySet<string> = new Set([
  "academorix",
  "figentra",
  "email",
  "files",
  "go",
  "oauth",
  "ops",
  "360",
  "pitch",
  "design",
  "brand",
  "hub",
  "crm",
  "errors",
  "sandbox",
  // Email DNS (`send.`, the bounce return path) and the pull-request preview host.
  "send",
  "bounce",
  "preview",
  "sites",
  "sites-staging",
  "sso",
  // The build cache (ACA-952, PL-2).
  "turbo",
  "tenants",
  "webhooks",
  "ws",
  "admin",
  "administrator",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "billing",
  "blog",
  "bounce",
  "cdn",
  "console",
  "dashboard",
  "demo",
  "dev",
  "developer",
  "developers",
  "docs",
  "download",
  "downloads",
  "help",
  "id",
  "investors",
  "login",
  "logout",
  "mail",
  "media",
  "new",
  "official",
  "oversight",
  "oversight-demo",
  "owner",
  "pay",
  "payments",
  "preview",
  "pricing",
  "root",
  "security",
  "send",
  "settings",
  "signin",
  "sign-in",
  "signup",
  "sign-up",
  "staff",
  "staging",
  "staging-app",
  "static",
  "status",
  "studio",
  "support",
  "system",
  "test",
  "turbo",
  "www",
]);

/** Hosts on the apex this Worker serves itself (the rest of RESERVED_LABELS belong to other apps). */
const SERVED_LABELS: ReadonlySet<string> = new Set(["app", "auth", "console", "go"]);

/**
 * True for a reserved host this Worker does not serve, such as help. or oversight-demo. before
 * their own app is attached: the catch-all zone routes still bring them here, and they must not
 * open the console's sign-in as if they were an academy (ACA-2032).
 */
export function reservedHost(url: URL, apex: string = APEX): boolean {
  const host = url.hostname.toLowerCase();
  if (!apex || !host.endsWith(`.${apex}`)) return false;
  const label = host.slice(0, -(apex.length + 1));
  return !label.includes(".") && isReservedLabel(label) && !SERVED_LABELS.has(label);
}

/**
 * The page a reserved host this Worker does not serve answers (ACA-1603): a plain 404 with no
 * app, no sign-in and no script, and a way to the website. docs. reaches it only when the Help
 * Centre's own Custom Domain (which forwards docs. to help.) is missing.
 */
export function nothingHerePage(apex: string = APEX): { status: 404; html: string } {
  const home = `https://${apex}`;
  return {
    status: 404,
    html:
      '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta name="robots" content="noindex, nofollow"><title>Nothing here | Academorix</title>' +
      "<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:4rem 1.5rem;" +
      "max-width:32rem;margin-inline:auto}a{color:inherit}</style></head><body>" +
      "<h1>Nothing here</h1><p>There is no page at this address.</p>" +
      `<p><a href="${home}">Go to ${apex}</a></p></body></html>`,
  };
}

/** Where the slug-move lookup lives (tenancy `GET /public/tenancy/slug-moves/:slug`). */
export const slugMoveUrl = (label: string, apex: string = APEX) =>
  `https://api.${apex}/public/tenancy/slug-moves/${encodeURIComponent(label)}`;

/** The permanent move from an old workspace host to the academy's new one, path + query kept. */
export function slugMoveRedirect(url: URL, slug: string, apex: string = APEX): Redirect | null {
  if (!/^[a-z][a-z0-9-]{2,62}$/.test(slug) || slug === workspaceLabel(url, apex)) return null;
  return { status: 301, location: `https://${slug}.${apex}${url.pathname}${url.search}` };
}

/** Where a sign-in on the auth host continues: the academy host it came from, else `console.`. */
export function afterSignInOrigin(workspace: string | null, apex: string = APEX): string {
  return `https://${workspace ? `${workspace}.${apex}` : consoleHost(apex)}`;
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
  // No console page belongs in search, on any host or environment (SEO audit C2, review C4):
  // the header says so even for a URL whose HTML a crawler never reads.
  "X-Robots-Tag": "noindex, nofollow",
  // camera / geolocation stay `self`: the front-desk pickup scan uses them.
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self), payment=(self)",
};

/**
 * ACA-2144: the pages an invite or a sign-in passes through send no `Referer` at all, so a link,
 * a font or an analytics host never learns the address (the invite link `/i/<code>`, the invite
 * page, sign-in, sign-up and onboarding). Every other page keeps `SECURITY_HEADERS`' policy.
 */
const NO_REFERRER = /^\/(?:i\/[^/]+|invite\/accept|sign-in|sign-up|onboarding(?:\/.*)?)\/?$/i;

export function referrerPolicyFor(pathname: string): string {
  // ACA-2952: every page that receives a credential (credential-links.ts) sends none either.
  return NO_REFERRER.test(pathname) || CREDENTIAL_PAGE.test(pathname)
    ? "no-referrer"
    : SECURITY_HEADERS["Referrer-Policy"]!;
}
