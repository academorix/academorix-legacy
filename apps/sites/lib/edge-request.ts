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
