// Response headers of every academy-site answer (ADR-0021 §4, review S1c / C4). Plain JS, so
// next.config.mjs, the Worker entry (custom-worker.mjs) and the tests share one copy; static
// assets get the same values from public/_headers (the assets binding answers before the Worker).

import { LOCALE_ALT } from "../constants/locale-codes.constant.mjs";

/**
 * The page may load only its own files. `connect-src 'self'` is the one that matters while the
 * sites live under academorix.com: a script on a site host cannot call the API (same-site, so
 * the browser would attach the session cookie). Why each source is there:
 *   script-src 'unsafe-inline'  Next writes the page's data as inline scripts; JSON-LD is inline
 *   style-src 'unsafe-inline'   the brand colour is a style attribute on <html>
 *   img-src https: data:        the academy's logo, favicon and share image are https URLs (the page's
 *                               own pictures are same-origin, `/~img`; the logo's host is the academy's
 *                               own, which a static policy can not name: kept wide, listed in the audit)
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

/** Cloudflare Turnstile, the forms' security check (booking-forms/challenge.tsx, plan R6). */
export const CHALLENGE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * The paths that draw a form with the security check: the trial and registration steps and the
 * contact page (its question form, placed as a section: canvas SiteContact), in any language, and
 * the form widgets (the visited `/~embed/<widget>` and the rewritten `/embed/<locale>/<widget>`).
 * Only these load the check's script and frame; a form section on any other page leads to its
 * page instead (src/components/site/sections/form.tsx).
 *
 * Decision (15 Nov night, recommended option): this stays so. The board EditorSectionForm draws the
 * register and question forms in place on Home, which would put a third party's script on every
 * page of every academy site; Home shows the section's words and a button to the form's page
 * instead. The trial form needs no check on its first step, so it is still in place anywhere. To
 * change it, widen `FORM_PAGE` here, the `headers()` entries in next.config.mjs and the tests that
 * pin Home (scripts/__tests__/site-forms.test.mjs, scripts/__tests__/site-w3j.test.mjs) together.
 */
const FORM_PAGE = new RegExp(
  `^(?:/(?:${LOCALE_ALT}))?/(?:(?:trial|register)(?:/(?:when|details|confirm|done))?|contact)/?$`,
);
const FORM_EMBED = new RegExp(`^(?:/(?:${LOCALE_ALT}))?/~embed/(?:trial|register|enquiry)/?$`);
const FORM_FRAME = new RegExp(`^/embed/(?:${LOCALE_ALT})/(?:trial|register|enquiry)/?$`);

/** True for a path that draws a form with the security check. */
export const isFormPath = (pathname) =>
  typeof pathname === "string" &&
  (FORM_PAGE.test(pathname) || FORM_EMBED.test(pathname) || FORM_FRAME.test(pathname));

/**
 * The policy for one path: today's policy everywhere, plus the challenge's script and frame on
 * the form paths (nothing else is widened: connect-src stays 'self').
 */
export function contentSecurityPolicy(pathname) {
  if (!isFormPath(pathname)) return CONTENT_SECURITY_POLICY;
  return CONTENT_SECURITY_POLICY.replace(
    "script-src 'self' 'unsafe-inline'",
    `script-src 'self' 'unsafe-inline' ${CHALLENGE_ORIGIN}`,
  ).replace("object-src 'none'", `frame-src ${CHALLENGE_ORIGIN}; object-src 'none'`);
}

/** Sent on every response: pages, robots.txt, the sitemap, redirects and 404s. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Strict-Transport-Security": "max-age=31536000",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // No page of a site uses the camera, microphone, location or a payment sheet: off for the page and
  // every frame it holds (audit w12). A page that is opened by another window can not reach it back.
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Outside production nothing may be listed, even a URL a crawler never fetched the HTML of. */
export const NOINDEX_HEADER = { "X-Robots-Tag": "noindex, nofollow" };

/** Only the production deployment may be indexed (= indexableEnv in src/functions/seo.function.ts). */
export const isProduction = (appEnv) =>
  ["production", "prod"].includes(
    String(appEnv ?? "")
      .trim()
      .toLowerCase(),
  );

/** The headers to set on a response for this deployment (and path: the forms' CSP). */
export function responseHeaders(appEnv, pathname) {
  return {
    ...SECURITY_HEADERS,
    "Content-Security-Policy": contentSecurityPolicy(pathname),
    ...(isProduction(appEnv) ? {} : NOINDEX_HEADER),
  };
}

/** `res` with the headers set (a WebSocket upgrade passes through untouched). */
export function withResponseHeaders(res, appEnv, pathname) {
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(responseHeaders(appEnv, pathname))) out.headers.set(k, v);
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
