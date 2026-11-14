// The Worker entry of the academy sites (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (ADR-0021 §4).
//   in   the visitor's Cookie / Authorization are dropped before the app runs (lib/edge-request.ts)
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (security-headers.mjs)
//   404  a page that isn't there is answered with the not-found view rendered on the server
//        (Next alone sends an empty document for `notFound()` and draws it in the browser)
//   preview  `/~preview/<token>/…` (the Website editor's draft, plan sites-builder §10) takes its
//        own branch: the same edge rules and headers, then the R1 exception on a 200 only
//        (lib/preview.ts); a miss is a plain 404.
//   embed  `/~embed/<widget>` (the embeddable widgets, study 03) takes its own branch the same way:
//        the edge rules and headers, then the embed exception on a 200 only (lib/embed.ts).
//        Every other path is answered as before.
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
import { isEmbedPath, withEmbedHeaders } from "./lib/embed.ts";
import { isPreviewPath, withPreviewHeaders } from "./lib/preview.ts";
import { withResponseHeaders } from "./security-headers.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "./.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
    // One fetch for every path, always through the credential-stripping wrapper.
    let res = await openNext.fetch(withoutCredentials(request), env, ctx);
    const path = new URL(request.url).pathname;
    // The editor's preview (R1): no not-found view (that would draw the published site; an unknown
    // or ended token is a plain 404), then the exception headers on a 200 only (lib/preview.ts).
    // The token is in the path only; nothing here logs it.
    if (isPreviewPath(path))
      return withPreviewHeaders(
        withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV),
        env.ACADEMORIX_APP_ENV,
      );
    // A widget frame (lib/embed.ts): the same edge rules and headers, no not-found view (a widget
    // that is off or unknown is a plain 404), then the embed exception on a 200 only: framable by
    // the one parent origin SITES_EMBED_FRAMING allows, else `frame-ancestors 'none'` as today.
    if (isEmbedPath(path))
      return withEmbedHeaders(
        withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV),
        env.SITES_EMBED_FRAMING,
      );
    if (res.status === 404) {
      const view = notFoundViewRequest(request);
      if (view) res = asNotFound(res, await openNext.fetch(view, env, ctx).catch(() => null));
    } else if (res.status === 200 && isNotFoundViewPath(path)) {
      // The view's own address is not a page: a direct visit is a 404 as well.
      res = new Response(res.body, { status: 404, headers: res.headers });
    }
    return withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV);
  },
};
