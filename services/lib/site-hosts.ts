/**
 * True when `host` is a slug host under an apex the academy sites used to live under
 * (`envConfig().sites.formerApexes`, ADR-0021 §4). Such a host still finds its academy, and the
 * site answers a permanent redirect to its primary host. Pure.
 */
export function isFormerSiteHost(host: string, formerApexes: readonly string[]): boolean {
  const h = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return formerApexes.some((apex) => !!apex && h.endsWith(`.${apex}`));
}

/** A host as compared here: lowercase, no port, no trailing dot. */
const normal = (host: string): string =>
  host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/**
 * True when `host` is an academy-website apex or any host under one (`sites.academorix.com`,
 * `falcons.sites.academorix.com`, deeper labels too). Such a host serves public, academy-written
 * content: it is never a trusted origin of sign-in or of the API (ADR-0021 §4). Pure.
 */
export function isSiteHost(host: string, apexes: readonly string[]): boolean {
  const h = normal(host);
  return apexes.some((apex) => !!apex && (h === apex || h.endsWith(`.${apex}`)));
}

/** `isSiteHost` for a URL or an `Origin` header value; false for anything that isn't a URL. */
export function isSiteUrl(url: string | null | undefined, apexes: readonly string[]): boolean {
  if (!url) return false;
  try {
    return isSiteHost(new URL(url).hostname, apexes);
  } catch {
    return false;
  }
}

/** A base that is never a site host: lets a relative or protocol-relative value parse. */
const NO_BASE = "https://relative.invalid";

/**
 * True when a redirect-style value would take a browser to an academy website. Parsed the way a
 * browser parses it, never pre-filtered by its spelling: tabs and newlines inside the scheme,
 * leading whitespace, upper case, backslashes and a protocol-relative `//host/…` all resolve to
 * the same host (review R1). A plain path (`/dashboard`) or word resolves to the base: false.
 */
export function pointsAtSite(value: string, apexes: readonly string[]): boolean {
  // Alone (as a server parses an absolute URL: `https:host/p` names a host) and against a base
  // (as a browser follows it: `//host/p` names a host). Either reading is enough to refuse.
  if (isSiteUrl(value, apexes)) return true;
  try {
    return isSiteHost(new URL(value, NO_BASE).hostname, apexes);
  } catch {
    return false;
  }
}

/**
 * The first value in a request's own fields (a sign-in body or query: `callbackURL`,
 * `redirectTo`, `errorCallbackURL` …) that points at an academy website, else null. Every string
 * field is checked, so a new redirect parameter is covered without naming it here.
 */
export function siteUrlIn(fields: unknown, apexes: readonly string[]): string | null {
  if (!fields || typeof fields !== "object") return null;
  for (const v of Object.values(fields as Record<string, unknown>))
    if (typeof v === "string" && pointsAtSite(v, apexes)) return v;
  return null;
}

/** Better Auth's session cookie, with or without the `__Secure-` / `__Host-` prefix. */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-|__Host-)?[\w.-]*session_token=/;

/**
 * True for a request that carries the session cookie with `Origin: null` (review R5). A page can
 * make a browser send that pair (a no-referrer, no-cors request; a sandboxed frame), hiding which
 * origin it came from. The console, the mobile app and server callers never send `Origin: null`
 * with a cookie session, so it is refused.
 */
export function isOpaqueOriginWithSession(
  origin: string | null | undefined,
  cookie: string | null | undefined,
): boolean {
  return origin?.trim().toLowerCase() === "null" && !!cookie && SESSION_COOKIE.test(cookie);
}
