// Academorix file contract:
// Purpose: The help centre's edge rules, in plain JS so next.config.mjs, the Worker entry (custom-worker.mjs) and the tests share one copy.
// Boundary: what edge declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// The help centre's edge rules, in plain JS so next.config.mjs, the Worker entry
// (custom-worker.mjs) and the tests share one copy.
//
// The help centre is public and needs no session: it serves the same static pages to everyone.
// It lives under academorix.com, where the console's session cookie (`Domain=academorix.com`)
// also arrives, so the Worker drops Cookie and Authorization before the app runs and removes any
// Set-Cookie on the way out. Theme and language choices stay in the browser (localStorage, URL).

/**
 * The page may load only its own files:
 *   script-src 'unsafe-inline'  Next writes page data and the theme bootstrap as inline scripts
 *   style-src 'unsafe-inline'   Fumadocs sets layout variables in style attributes
 *   img-src data:               small inline images in the UI kit
 *   connect-src 'self'          the static search index (/api/search) only
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Sent on every answer: pages, the search index, robots.txt, the sitemap, redirects and 404s. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Strict-Transport-Security": "max-age=31536000",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
};

/** Outside production nothing may be listed, even a URL a crawler never fetched the HTML of. */
export const NOINDEX_HEADER = { "X-Robots-Tag": "noindex, nofollow" };

/** Only the production deployment may be indexed (= `indexable` in lib/site.ts). */
export const isProduction = (appEnv) =>
  ["production", "prod"].includes(
    String(appEnv ?? "")
      .trim()
      .toLowerCase(),
  );

/** The headers to set on an answer of this deployment. */
export function responseHeaders(appEnv) {
  return { ...SECURITY_HEADERS, ...(isProduction(appEnv) ? {} : NOINDEX_HEADER) };
}

/** `res` with the headers set. */
export function withResponseHeaders(res, appEnv) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(responseHeaders(appEnv))) out.headers.set(k, v);
  return out;
}

/** The request without the visitor's credentials (Cookie, Authorization). */
export function withoutCredentials(request) {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  return new Request(request, { headers });
}

/** The answer without Set-Cookie: the help centre never sets a cookie. */
export function withoutSetCookie(res) {
  if (!res.headers.has("set-cookie")) return res;
  const out = new Response(res.body, res);
  out.headers.delete("set-cookie");
  return out;
}
