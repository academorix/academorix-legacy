#!/usr/bin/env node
// `pnpm --filter @academorix/help smoke:cf` (after build:cf): the built help centre Worker must
// serve under local workerd before it is deployed: English, Arabic right-to-left, Russian, a path
// without a language sent to English, the static search index, robots, the sitemap and a 404.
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
      path: "/getting-started/owners",
      expect: withEdge(redirectsTo("/en/getting-started/owners")),
    },
    { path: "/en", expect: withEdge(answers(200, '<html dir="ltr" lang="en"', "<h1")) },
    {
      path: "/en/getting-started/owners",
      headers: { cookie: "__Secure-better-auth.session_token=secret" },
      expect: withEdge(answers(200, '<html dir="ltr" lang="en"', "<h1")),
    },
    { path: "/ar", expect: withEdge(answers(200, '<html dir="rtl" lang="ar"', "<h1")) },
    { path: "/ru/troubleshooting/signing-in", expect: withEdge(answers(200, 'lang="ru"')) },
    { path: "/api/search", expect: withEdge(answers(200, '"i18n":true')) },
    { path: "/robots.txt", expect: withEdge(answers(200, "User-Agent")) },
    // A console service worker installed here before ACA-2032 is replaced by one that removes itself.
    { path: "/sw.js", expect: answers(200, "registration.unregister") },
    { path: "/sitemap.xml", expect: withEdge(answers(200, "<urlset")) },
    {
      path: "/en/articles/two-factor",
      expect: withEdge(redirectsTo("/en/getting-started/sign-in-and-security")),
    },
    { path: "/en/this-page-does-not-exist", expect: withEdge(answers(404)) },
  ],
});
