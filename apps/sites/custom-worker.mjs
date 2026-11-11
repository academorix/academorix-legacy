// The Worker entry of the academy sites (wrangler.jsonc `main`): OpenNext's generated worker
// behind one edge step that drops the visitor's Cookie / Authorization before the app runs and
// any Set-Cookie on the way out (lib/edge-request.ts, ADR-0021 §4). `.open-next/worker.js` is
// written by `opennextjs-cloudflare build`.
import openNext from "./.open-next/worker.js";
import { withoutCredentials, withoutSetCookie } from "./lib/edge-request.ts";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "./.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
    return withoutSetCookie(await openNext.fetch(withoutCredentials(request), env, ctx));
  },
};
