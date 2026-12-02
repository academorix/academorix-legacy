#!/usr/bin/env node
// `pnpm --filter @academorix/docs smoke:cf` (after build:cf): the built help centre Worker must
// serve under local workerd before it is deployed: English, Arabic right-to-left, Russian, a path
// without a language sent to English, the Developers tab and its OpenAPI file, the static search
// index, robots, the sitemap, a 404 and the feedback store's refusal of a GET.
// See packages/academorix/cli/src/core/scripts/deploy/worker-smoke.script.mjs.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  answers,
  smokeMain,
} from "../../../../packages/academorix/cli/src/core/scripts/deploy/worker-smoke.script.mjs";

/** A redirect (307 / 308) to `location`. */
const redirectsTo = (location) => (res) =>
  [307, 308].includes(res.status) &&
  new URL(res.headers.get("location") ?? "", "http://x").pathname === location
    ? null
    : `answered ${res.status} → ${res.headers.get("location")}, expected a redirect to ${location}`;

/** An answer that also carries the edge headers and sets no cookie. */
const withEdge = (check) => (res) =>
  check(res) ??
  (!res.headers.get("content-security-policy")
    ? "no Content-Security-Policy header"
    : res.headers.has("set-cookie")
      ? "sets a cookie"
      : null);

await smokeMain("help centre", {
  appDir: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  checks: [
    { path: "/", expect: withEdge(redirectsTo("/en")) },
    {
      path: "/start/choose-your-role/owner",
      expect: withEdge(redirectsTo("/en/start/choose-your-role/owner")),
    },
    // An article address from before the URL move (lib/url-map.mjs), with and without a language.
    {
      path: "/getting-started/owners",
      expect: withEdge(redirectsTo("/en/start/choose-your-role/owner")),
    },
    {
      path: "/ar/safety/raising-a-concern",
      expect: withEdge(redirectsTo("/ar/care/safeguarding/raising-a-concern")),
    },
    { path: "/ru/start", expect: withEdge(answers(200, 'lang="ru"')) },
    { path: "/en", expect: withEdge(answers(200, '<html dir="ltr" lang="en"', "<h1")) },
    {
      path: "/en/start/choose-your-role/owner",
      headers: { cookie: "__Secure-better-auth.session_token=secret" },
      expect: withEdge(answers(200, '<html dir="ltr" lang="en"', "<h1")),
    },
    { path: "/ar", expect: withEdge(answers(200, '<html dir="rtl" lang="ar"', "<h1")) },
    { path: "/ru/start/troubleshooting/signing-in", expect: withEdge(answers(200, 'lang="ru"')) },
    // The Developers tab (ACA-2680 item 4): its home, an API reference page in Arabic and the
    // OpenAPI file its "Download OpenAPI" buttons fetch.
    { path: "/en/developers", expect: withEdge(answers(200, "help-dev-home", 'data-tone="beta"')) },
    {
      path: "/ar/developers/webhooks/list-deliveries",
      expect: withEdge(answers(200, '<html dir="rtl" lang="ar"', "/webhooks/deliveries")),
    },
    { path: "/developers/openapi-v1.json", expect: answers(200, '"openapi": "3.1.0"') },
    { path: "/api/search", expect: withEdge(answers(200, '"i18n":true')) },
    { path: "/robots.txt", expect: withEdge(answers(200, "User-Agent")) },
    // A console service worker installed here before ACA-2032 is replaced by one that removes itself.
    { path: "/sw.js", expect: answers(200, "registration.unregister") },
    { path: "/sitemap.xml", expect: withEdge(answers(200, "<urlset")) },
    {
      path: "/en/articles/two-factor",
      expect: withEdge(redirectsTo("/en/start/sign-in/sign-in-and-security")),
    },
    { path: "/en/this-page-does-not-exist", expect: withEdge(answers(404)) },
    // The feedback store loads with the entry and answers (a GET is refused with 405 and Allow):
    // a store that throws at load (random values in the global scope) fails every path above.
    {
      path: "/api/feedback",
      expect: withEdge((res) =>
        res.status === 405 && res.headers.get("allow") === "POST"
          ? null
          : `answered ${res.status}, expected 405 with Allow: POST`,
      ),
    },
  ],
});
