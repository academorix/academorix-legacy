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

/**
 * The first value in a request's own fields (a sign-in body or query: `callbackURL`,
 * `redirectTo`, `errorCallbackURL` …) that points at an academy website, else null. Any string
 * field is checked, so a new redirect parameter is covered without naming it here.
 */
export function siteUrlIn(fields: unknown, apexes: readonly string[]): string | null {
  if (!fields || typeof fields !== "object") return null;
  for (const v of Object.values(fields as Record<string, unknown>))
    if (typeof v === "string" && /^https?:\/\//i.test(v.trim()) && isSiteUrl(v.trim(), apexes))
      return v;
  return null;
}
