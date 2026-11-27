/*
 * The edge of the academy-sites Worker (ADR-0021 §4, owner decision 2026-11-11). Pure and
 * dependency-free (but for the language list, lib/locales.ts), so scripts/site-edge.test.mjs loads this
 * file directly.
 *
 * Slug hosts are on domains of their own (`<slug>.academorix.site`, staging
 * `<slug>.academorix.online`; ACA-2095), but the hosts they used to have under `academorix.com`
 * (`<slug>.sites.academorix.com`, and staging's `<slug>-sites-staging.academorix.com`) still reach
 * this Worker, and a signed-in visitor's browser sends the console session cookie
 * (`Domain=academorix.com`) to those. A public site has no use for it in any case. So before the
 * app sees a request, the Worker drops
 * `Cookie` and `Authorization`: nothing downstream can read, forward, log or cache by them.
 *
 * One exception: `POST /api/revalidate` is the publish purge and authenticates with a bearer
 * token, so it keeps `Authorization` (never `Cookie`).
 */

import { LOCALE_PREFIX, exactLocale } from "./locales.ts";

/** Request headers an academy site never needs. */
export const CREDENTIAL_HEADERS: readonly string[] = ["cookie", "authorization"];

const PURGE_PATH = "/api/revalidate";

/** True for the one route that authenticates: the publish purge. */
export const keepsAuthorization = (method: string, pathname: string): boolean =>
  method.toUpperCase() === "POST" && pathname.replace(/\/+$/, "") === PURGE_PATH;

/** The names to delete from a request's headers before the app handles it. */
export function headersToDrop(method: string, pathname: string): string[] {
  return CREDENTIAL_HEADERS.filter(
    (h) => !(h === "authorization" && keepsAuthorization(method, pathname)),
  );
}

/** The request the app sees: the same request without the visitor's credentials. */
export function withoutCredentials(req: Request): Request {
  const drop = headersToDrop(req.method, new URL(req.url).pathname);
  if (!drop.some((h) => req.headers.has(h))) return req;
  const headers = new Headers(req.headers);
  for (const h of drop) headers.delete(h);
  return new Request(req, { headers });
}

// --- a password-mode site's access cookie (Website → Visibility; lib/site-access.ts) ----------------

/** The site's one cookie: `__Host-` binds it to this exact host (Secure, Path=/, no Domain). */
export const SITE_ACCESS_COOKIE = "__Host-amx-site-access";

/** The internal request header the Worker sets for the app from that cookie (never a visitor's). */
export const SITE_ACCESS_HEADER = "x-academorix-site-access";

/** What an access value looks like (= SITE_ACCESS_VALUE in marketing site-visibility-rule.ts). */
export const SITE_ACCESS_VALUE = /^\d{10}\.[A-Za-z0-9_-]{43}$/;

/** The access value in a Cookie header, or null (only a well-formed value is ever read). */
export function accessCookieOf(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== SITE_ACCESS_COOKIE) continue;
    const value = part.slice(at + 1).trim();
    if (SITE_ACCESS_VALUE.test(value)) return value;
  }
  return null;
}

/**
 * The request with the visitor's access value (from this site's one cookie) in the internal header,
 * and any copy of that header the visitor sent removed. Nothing else changes: the Cookie itself is
 * dropped afterwards with every other credential (`withoutCredentials`).
 */
export function withSiteAccess(request: Request): Request {
  const value = accessCookieOf(request.headers.get("cookie"));
  if (!value && !request.headers.has(SITE_ACCESS_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.delete(SITE_ACCESS_HEADER);
  if (value) headers.set(SITE_ACCESS_HEADER, value);
  return new Request(request, { headers });
}

/** The cookie that keeps a right password for `maxAgeSeconds` (at most 7 days) on this host only. */
export function accessSetCookie(token: string, maxAgeSeconds: number): string {
  const age = Math.max(0, Math.min(Math.floor(maxAgeSeconds), 7 * 24 * 3600));
  return `${SITE_ACCESS_COOKIE}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
}

/** `res` keeping a right password: the one answer of an academy site that sets a cookie. */
export function withAccessCookie(res: Response, token: string, maxAgeSeconds: number): Response {
  const out = new Response(res.body, res);
  out.headers.set("set-cookie", accessSetCookie(token, maxAgeSeconds));
  return out;
}

/** A public site sets no cookie: one could be scoped to the parent domain. */
export function withoutSetCookie(res: Response): Response {
  // A WebSocket upgrade or a response without the header passes through untouched.
  if (res.status === 101 || !res.headers.has("set-cookie")) return res;
  const out = new Response(res.body, res);
  out.headers.delete("set-cookie");
  return out;
}

/** = NOT_FOUND_VIEW_PATH in lib/site-url.ts (this file stays import-free for the build gate). */
const NOT_FOUND_VIEW = "/~not-found";

/** True when `pathname` is the not-found view itself, in any language. */
export const isNotFoundViewPath = (pathname: string): boolean =>
  pathname.replace(LOCALE_PREFIX, "").replace(/\/+$/, "") === NOT_FOUND_VIEW;

/**
 * The request for the server-rendered not-found view that fills a 404 page answer, or null when
 * the 404 is not a page a person asked for (an asset, an API route, a non-GET, the view itself).
 * Same host and language prefix as the visit, plus the visited path without its language as
 * `?from=` (so a page the site still explains, such as a programme taken off the website, keeps
 * its own body under the 404). Nothing else of the visit is carried over: no query, no header.
 */
export function notFoundViewRequest(req: Request): Request | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const url = new URL(req.url);
  const path = url.pathname;
  if (/\.[a-z0-9]+$/i.test(path) || path.startsWith("/api/") || path.startsWith("/_next/"))
    return null;
  if (isNotFoundViewPath(path)) return null;
  const prefix = LOCALE_PREFIX.exec(path)?.[0] ?? "";
  const from = path.slice(prefix.length).replace(/\/+$/, "");
  const query =
    from && from.length <= 200 ? `?${new URLSearchParams({ from: from }).toString()}` : "";
  return new Request(`${url.origin}${prefix}${NOT_FOUND_VIEW}${query}`, {
    method: "GET",
    headers: { host: url.host, accept: "text/html" },
  });
}

/**
 * A 404 page answer with the not-found view as its body. `view` is the app's answer to
 * `notFoundViewRequest`; anything but a 200 HTML page (an unknown host has no site) keeps the
 * original answer. A direct visit to the view's own path is a 404 too.
 */
export function asNotFound(original: Response, view: Response | null): Response {
  if (!view || view.status !== 200 || !view.headers.get("content-type")?.includes("text/html"))
    return original;
  const headers = new Headers(view.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(view.body, { status: 404, headers });
}

/*
 * Soft navigation (16 Nov 2026). The App Router's client asks for a page's data instead of its
 * document: the same address with `RSC: 1` (and `?_rsc=<hash>`), and, for a link in view, with
 * `Next-Router-Prefetch: 1`. These answers are the page itself in another format, so they follow
 * the page's rules and no others:
 *
 *   - Which academy: the `Host` header only, as for a document (the app never reads another); the
 *     language is in the path (`/ar/…`) or is the host's default. A shared cache keys on host +
 *     path + query, and `_rsc` keeps a data answer apart from the document at the same address.
 *   - `Vary` names every request header that changes the answer, so a cache that honours it (the
 *     browser's) never serves a document where data was asked for or the reverse.
 *   - Never shared: a data answer is `private`, `no-store` unless the app said it was private
 *     already (a page is drawn per request and per host; nothing here makes one cacheable across
 *     academies). The visitor's Cookie / Authorization are dropped before the app runs, a prefetch
 *     included (`withoutCredentials` does not look at the kind of request).
 *   - A miss is a document, not data: the client then loads the address itself (a hard navigation),
 *     which draws the not-found view with its 404 status. An outage, a redirect and a 5xx do the same.
 */

/** The request headers that change a page's answer between its document and the client's data. */
export const RSC_VARY: readonly string[] = [
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
];

/** True for a request made by the App Router's client (a soft navigation or a prefetch). */
export function isRscRequest(req: Request): boolean {
  return req.headers.get("rsc") === "1" || new URL(req.url).searchParams.has("_rsc");
}

/** True for a prefetch (a link in view): `Next-Router-Prefetch` or `Next-Router-Segment-Prefetch`. */
export const isPrefetchRequest = (req: Request): boolean =>
  req.headers.has("next-router-prefetch") || req.headers.has("next-router-segment-prefetch");

/** `Vary` with `names` added (case-insensitive, once each), keeping what the app already said. */
export function addVary(existing: string | null, names: readonly string[]): string {
  const have = (existing ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (have.includes("*")) return "*";
  const lower = new Set(have.map((v) => v.toLowerCase()));
  for (const n of names) if (!lower.has(n)) have.push(n);
  return have.join(", ");
}

/**
 * The answer to a soft navigation request: a page answer gets the full `Vary` and is never
 * shared (see above); anything that is not page data (a miss, a redirect, a 5xx) becomes an empty
 * HTML answer with the same status, which makes the client load the address itself.
 */
export function asRscAnswer(res: Response): Response {
  const flight = res.headers.get("content-type")?.includes("text/x-component");
  if (res.status !== 200 || !flight) {
    // A redirect keeps its Location (the client follows it); the rest has no body to read as data.
    const headers = new Headers({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      vary: addVary(null, RSC_VARY),
    });
    const location = res.headers.get("location");
    if (location && res.status >= 300 && res.status < 400) headers.set("location", location);
    return new Response(null, { status: res.status, headers });
  }
  const out = new Response(res.body, res);
  out.headers.set("vary", addVary(res.headers.get("vary"), RSC_VARY));
  const cc = (res.headers.get("cache-control") ?? "").toLowerCase();
  if (!/\b(private|no-store)\b/.test(cc)) out.headers.set("cache-control", "private, no-store");
  return out;
}

/**
 * The address a path in the wrong case of a language code moves to (`/zh-hans/programmes` →
 * `/zh-Hans/programmes`, `/PT-BR` → `/pt-BR`), or null when the path needs no move. The fifteen codes
 * are served by their exact spelling only; every other case would be a second address for the same
 * page, so it is a permanent redirect (the Worker entry answers 308, with the query kept).
 */
export function canonicalLocalePath(pathname: string): string | null {
  const segment = /^\/([^/]+)(?=\/|$)/.exec(pathname)?.[1];
  const exact = segment ? exactLocale(segment) : null;
  return segment && exact ? `/${exact}${pathname.slice(segment.length + 1)}` : null;
}

/**
 * The permanent redirect to the exact language code for a GET or HEAD request in another case of
 * it, else null. Same host, query kept; nothing else of the request is read.
 */
export function canonicalLocaleRedirect(req: Request): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const url = new URL(req.url);
  const to = canonicalLocalePath(url.pathname);
  if (!to) return null;
  return new Response(null, {
    status: 308,
    headers: { location: `${to}${url.search}`, "cache-control": "public, max-age=3600" },
  });
}
