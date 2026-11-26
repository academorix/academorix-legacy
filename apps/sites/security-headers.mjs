// Response headers of every academy-site answer (ADR-0021 §4, review S1c / C4). Plain JS, so
// next.config.mjs, the Worker entry (custom-worker.mjs) and the tests share one copy; static
// assets get the same values from public/_headers (the assets binding answers before the Worker).

/**
 * The page may load only its own files. `connect-src 'self'` is the one that matters while the
 * sites live under academorix.com: a script on a site host cannot call the API (same-site, so
 * the browser would attach the session cookie). Why each source is there:
 *   script-src 'unsafe-inline'  Next writes the page's data as inline scripts; JSON-LD is inline
 *   style-src 'unsafe-inline'   the brand colour is a style attribute on <html>
 *   img-src https: data:        the academy's logo, favicon and share image are https URLs
 *   font-src 'self'             no web font is loaded (system fonts)
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Sent on every response: pages, robots.txt, the sitemap, redirects and 404s. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Strict-Transport-Security": "max-age=31536000",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

/** Outside production nothing may be listed, even a URL a crawler never fetched the HTML of. */
export const NOINDEX_HEADER = { "X-Robots-Tag": "noindex, nofollow" };

/** Only the production deployment may be indexed (= indexableEnv in lib/seo.ts). */
export const isProduction = (appEnv) =>
  ["production", "prod"].includes(
    String(appEnv ?? "")
      .trim()
      .toLowerCase(),
  );

/** The headers to set on a response for this deployment. */
export function responseHeaders(appEnv) {
  return { ...SECURITY_HEADERS, ...(isProduction(appEnv) ? {} : NOINDEX_HEADER) };
}

/** `res` with the headers set (a WebSocket upgrade passes through untouched). */
export function withResponseHeaders(res, appEnv) {
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(responseHeaders(appEnv))) out.headers.set(k, v);
  return out;
}

/** Cloudflare Turnstile's one origin (ACA-1059). */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * The policy of a page that draws a form, for the academy's `sites.forms.botCheck` (ACA-1059, ADR
 * 0021 amendment 2026-11-26). `first-party` (the default, and anything unknown) is the policy above
 * unchanged: the check is our own script and no third party sees the visitor. `turnstile` (an opt-in
 * residency exception) adds Cloudflare's challenge origin to `script-src` and a `frame-src` for it,
 * on form pages only; `connect-src` stays `'self'`, so the widget still cannot read the API.
 */
export function formPageContentSecurityPolicy(botCheck) {
  if (botCheck !== "turnstile") return CONTENT_SECURITY_POLICY;
  return [
    ...CONTENT_SECURITY_POLICY.split("; ").map((d) =>
      d.startsWith("script-src ") ? `${d} ${TURNSTILE_ORIGIN}` : d,
    ),
    `frame-src ${TURNSTILE_ORIGIN}`,
  ].join("; ");
}
