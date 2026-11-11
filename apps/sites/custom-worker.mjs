// The Worker entry of the academy sites (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (ADR-0021 §4).
//   in   the visitor's Cookie / Authorization are dropped before the app runs (lib/edge-request.ts)
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (security-headers.mjs)
// `.open-next/worker.js` is written by `opennextjs-cloudflare build`; scripts/check-worker-entry.mjs
// fails the build when this file is not the entry.
import openNext from "./.open-next/worker.js";
import { withoutCredentials, withoutSetCookie } from "./lib/edge-request.ts";
import { withResponseHeaders } from "./security-headers.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "./.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
    const res = await openNext.fetch(withoutCredentials(request), env, ctx);
    return withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV);
  },
};
