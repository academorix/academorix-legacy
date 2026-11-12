// The Worker entry of the academy sites (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (ADR-0021 §4).
//   in   the visitor's Cookie / Authorization are dropped before the app runs (lib/edge-request.ts)
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (security-headers.mjs)
//   404  a page that isn't there is answered with the not-found view rendered on the server
//        (Next alone sends an empty document for `notFound()` and draws it in the browser)
//   preview  `/~preview/<token>/…` (the Website editor's draft, plan sites-builder §10) takes its
//        own branch: the same edge rules and headers, then the R1 exception on a 200 only
//        (lib/preview.ts); a miss is a plain 404. Every other path is answered as before.
// `.open-next/worker.js` is written by `opennextjs-cloudflare build`; scripts/check-worker-entry.mjs
// fails the build when this file is not the entry.
import openNext from "./.open-next/worker.js";
import {
  asNotFound,
  isNotFoundViewPath,
  notFoundViewRequest,
  withoutCredentials,
  withoutSetCookie,
} from "./lib/edge-request.ts";
import { isPreviewPath, withPreviewHeaders } from "./lib/preview.ts";
import { withResponseHeaders } from "./security-headers.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "./.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
    if (isPreviewPath(new URL(request.url).pathname)) return previewFetch(request, env, ctx);
    let res = await openNext.fetch(withoutCredentials(request), env, ctx);
    if (res.status === 404) {
      const view = notFoundViewRequest(request);
      if (view) res = asNotFound(res, await openNext.fetch(view, env, ctx).catch(() => null));
    } else if (res.status === 200 && isNotFoundViewPath(new URL(request.url).pathname)) {
      // The view's own address is not a page: a direct visit is a 404 as well.
      res = new Response(res.body, { status: 404, headers: res.headers });
    }
    return withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV);
  },
};

/**
 * The editor's preview (R1). No not-found view: that would draw the published site, and an
 * unknown or ended token is a plain 404. The token is in the path only; nothing here logs it.
 */
async function previewFetch(request, env, ctx) {
  const res = await openNext.fetch(withoutCredentials(request), env, ctx);
  return withPreviewHeaders(
    withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV),
    env.ACADEMORIX_APP_ENV,
  );
}
