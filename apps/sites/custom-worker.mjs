// The Worker entry of the academy sites (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (ADR-0021 §4).
//   in   the visitor's Cookie / Authorization are dropped before the app runs (lib/edge-request.ts)
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (security-headers.mjs)
//   404  a page that isn't there is answered with the not-found view rendered on the server
//        (Next alone sends an empty document for `notFound()` and draws it in the browser)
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
import { withResponseHeaders } from "./security-headers.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "./.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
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
