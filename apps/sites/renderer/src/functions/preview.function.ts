/*
 * The Website editor's preview on the sites Worker (plan sites-builder-2026-11-12 §10, R1). Pure,
 * importing only the language list (src/functions/locales.function.ts): the Worker entry (custom-worker.mjs), the preview route and
 * scripts/__tests__/site-preview.test.mjs load this one file, so the path rule, the console-origin check and
 * the header exception are the same on both sides of the Worker boundary.
 *
 *   /~preview/<token>/<path>      the draft, in the site's default language
 *   /ar/~preview/<token>/<path>   the draft in a chosen language
 *
 * The URL carries a 60 s view handle, never the editor's 10-minute token; it travels to the API in
 * a header (`X-Preview-Token`), never in a query, and nothing here logs a path or a handle. Only a 200 preview answer is framable, and only by the one console
 * origin the token was minted for; every other path and status keeps the site's own headers.
 */

import { LOCALE_ALT } from "./locales.function.ts";

/** The preview's public address (R1): `~preview/` right after the host or a language prefix. */
export const PREVIEW_PATH = new RegExp(`^/(?:(?:${LOCALE_ALT})/)?~preview/`);

/** True for a request the preview route answers (and the only paths the R1 exception may touch). */
export const isPreviewPath = (pathname: string): boolean => PREVIEW_PATH.test(pathname);

/**
 * A view handle as marketing mints it (24 random bytes, base64url: 32 characters; it lives 60 s
 * and is the only thing the URL carries, never the editor's 10-minute token). Anything else,
 * the 43-character token included, is a 404 without a call to the API, so a malformed path never
 * costs a lookup.
 */
export const isPreviewToken = (raw: string | null | undefined): raw is string =>
  typeof raw === "string" && /^[A-Za-z0-9_-]{32}$/.test(raw);

/** The same-origin bridge script preview pages load (and the only script of ours they carry). */
export const PREVIEW_BRIDGE = "/preview-bridge.js";

type PreviewEnv = "production" | "staging" | "development";

/** = resolveAppEnv in @academorix/api (this file stays import-free for the Worker entry). */
function envOf(raw: string | null | undefined): PreviewEnv {
  const v = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "stage") return "staging";
  return "development";
}

/** One workspace slug label (ADR 0014 §2), as `<slug>.academorix.com` names a console. */
const WORKSPACE_SLUG = /^[a-z][a-z0-9-]{2,30}[a-z0-9]$/;

/**
 * Labels under academorix.com that are never a console: the academy-site apexes (a site must never
 * frame another site) and our own service hosts. The API's mint check is the authority; this is
 * the Worker's own second look, so a wrong answer can't open a frame to anything but a console.
 */
const NOT_CONSOLE = new Set([
  "sites",
  "sites-staging",
  "api",
  "auth",
  "staging",
  "files",
  "email",
  // Retired 25 Nov: it 301s to console., never a workspace.
  "app",
]);

/**
 * True when `origin` is exactly one of this environment's console origins (plan §10): production
 * `https://console.academorix.com` or a workspace host `https://<slug>.academorix.com` (the
 * retired `app.` only 301s to `console.`, so it frames nothing); staging
 * `https://staging.console.academorix.com`; development
 * `http://localhost:<port>` (= previewConsoleOrigin in services/academorix/comms/marketing/src/modules/site/actions/site-preview.action.ts,
 * which is the authority). Never a wildcard, a path or a site host.
 */
export function isConsoleOrigin(
  origin: string | null | undefined,
  appEnv: string | null | undefined,
): origin is string {
  if (typeof origin !== "string" || !origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  // Exactly an origin, as the browser serialises it: no path, query, user, upper case or default port.
  if (url.origin !== origin) return false;
  const env = envOf(appEnv);
  if (env === "development")
    return url.protocol === "http:" && url.hostname === "localhost" && url.port !== "";
  if (url.protocol !== "https:" || url.port !== "") return false;
  // Staging has one console host. academorix.online holds the retiring staging academy sites (they
  // redirect to `<slug>-sites-staging.academorix.com`, ACA-2171), so nothing under it may frame a
  // preview (staging-aws is retired).
  if (env === "staging") return url.hostname === "staging.console.academorix.com";
  const apex = "academorix.com";
  if (url.hostname === `console.${apex}`) return true;
  if (!url.hostname.endsWith(`.${apex}`)) return false;
  const label = url.hostname.slice(0, -(apex.length + 1));
  // `<slug>-staging` is never a workspace (the domain reserves the whole family), and
  // `<slug>-sites-staging` is a staging academy site (ACA-2171): neither frames a preview.
  if (label.endsWith("-staging")) return false;
  return /^[a-z0-9-]+$/.test(label) && WORKSPACE_SLUG.test(label) && !NOT_CONSOLE.has(label);
}

/**
 * The console origin a preview page was rendered for: the `data-console-origin` attribute of its
 * `<html>` start tag (the bridge reads the same attribute). React escapes `"`, `<` and `>` in
 * attribute values and text, so academy content can't end that tag or forge the attribute.
 */
export function renderedConsoleOrigin(html: string): string | null {
  const tag = /<html\b[^>]*>/i.exec(html)?.[0];
  return (tag && /\sdata-console-origin="([^"]*)"/.exec(tag)?.[1]) || null;
}

/** The policy's `frame-ancestors 'none'` opened to `origin`; null when the policy has no such part. */
export function framedPolicy(policy: string | null | undefined, origin: string): string | null {
  const parts = (policy ?? "").split("; ");
  const at = parts.indexOf("frame-ancestors 'none'");
  if (at < 0) return null;
  parts[at] = `frame-ancestors ${origin}`;
  return parts.join("; ");
}

/**
 * The R1 exception, applied by the Worker after the site's own headers (`withResponseHeaders`) on a
 * preview path. Anything but a 200 is returned untouched: an unknown, expired or ended token is a
 * plain 404 with today's headers. A 200 is never cached or indexed; it is framable only when the
 * page names a console origin of this environment, and then by that origin alone (no
 * X-Frame-Options, `frame-ancestors <origin>`).
 */
export async function withPreviewHeaders(
  res: Response,
  appEnv: string | null | undefined,
): Promise<Response> {
  if (res.status !== 200) return res;
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  // The URL carries the view handle: no Referer on the page's own same-origin requests.
  headers.set("Referrer-Policy", "no-referrer");
  // The body is re-sent from the text read above.
  headers.delete("Content-Length");
  const origin = renderedConsoleOrigin(html);
  const policy = isConsoleOrigin(origin, appEnv)
    ? framedPolicy(headers.get("Content-Security-Policy"), origin)
    : null;
  // No valid origin (or a policy we don't recognise): the page stays unframable.
  if (policy) {
    headers.set("Content-Security-Policy", policy);
    headers.delete("X-Frame-Options");
  }
  return new Response(html, { status: 200, headers });
}
