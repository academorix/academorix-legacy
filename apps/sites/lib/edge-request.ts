/*
 * The edge of the academy-sites Worker (ADR-0021 §4, owner decision 2026-11-11). Pure and
 * dependency-free, so scripts/site-edge.test.mjs loads this file directly.
 *
 * While slug hosts live under `academorix.com` (`<slug>.sites.academorix.com`), a signed-in
 * visitor's browser sends the console session cookie (`Domain=academorix.com`) to every academy
 * site. A public site has no use for it. So before the app sees a request, the Worker drops
 * `Cookie` and `Authorization`: nothing downstream can read, forward, log or cache by them.
 *
 * One exception: `POST /api/revalidate` is the publish purge and authenticates with a bearer
 * token, so it keeps `Authorization` (never `Cookie`).
 */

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
const LOCALE_PREFIX = /^\/(en|ar|ru)(?=\/|$)/;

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
