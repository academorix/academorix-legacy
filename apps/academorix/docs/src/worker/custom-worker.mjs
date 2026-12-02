// The Worker entry of the help centre (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (src/functions/edge.function.mjs).
//   docs. docs.academorix.com answers a 301 to the same path on help.academorix.com (docsRedirect)
//   in   the visitor's Cookie / Authorization are dropped before the app runs: the console's
//        session cookie (Domain=academorix.com) also reaches help.academorix.com
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (ACADEMORIX_APP_ENV, a wrangler.jsonc var per environment)
//   fb   POST /api/feedback, the "Was this page helpful?" store (lib/feedback.mjs, ACA-2690), is
//        answered here, without the visitor's credentials, before OpenNext runs
// `.open-next/worker.js` is written by `opennextjs-cloudflare build`; scripts/check-worker-entry.mjs
// (run first by `build:cf`) fails the build when this file is not the entry or skips a step.
import openNext from "../../.open-next/worker.js";
import {
  docsRedirect,
  withoutCredentials,
  withoutSetCookie,
  withResponseHeaders,
} from "../functions/edge.function.mjs";
import { handleFeedback, isFeedbackRequest } from "../functions/feedback.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "../../.open-next/worker.js";

export default {
  async fetch(request, env, ctx) {
    // docs.academorix.com forwards to the help centre until an API reference exists.
    const forwarded = docsRedirect(request);
    if (forwarded) return withResponseHeaders(forwarded, env.ACADEMORIX_APP_ENV);
    // The feedback store: no cookie in, none out, nothing about the visitor kept.
    if (isFeedbackRequest(request)) {
      const fb = await handleFeedback(withoutCredentials(request), env);
      return withResponseHeaders(withoutSetCookie(fb), env.ACADEMORIX_APP_ENV);
    }
    const res = await openNext.fetch(withoutCredentials(request), env, ctx);
    return withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV);
  },
};
