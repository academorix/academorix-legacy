#!/usr/bin/env node
// `pnpm --filter @academorix/sites smoke:cf` (after build:cf): the built sites Worker must
// render an academy site under local workerd before it is deployed, with the edge rules in
// force (ADR-0021 §4): nothing of the visitor's Cookie / Authorization reaches the API, every
// answer carries the CSP and sets no cookie, and a missing page is a 404 with the
// server-rendered view. (That the entry strips the credentials before the app runs is the build
// gate's check, scripts/check-worker-entry.mjs: the app never forwards them anyway.) A stand-in API on
// localhost answers `GET /sites/resolve` for one made-up academy. See
// tools/scripts/worker-smoke.mjs.
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { answers, smokeMain } from "../../../tools/scripts/worker-smoke.mjs";

const HOST = "falcons.sites.academorix.test";
const SITE = {
  academy: {
    slug: "falcons",
    name: "Falcons FC",
    logoUrl: null,
    brandColor: "#B4232A",
    defaultLocale: "en",
    country: "AE",
    theme: null,
  },
  primaryHost: HOST,
  publishedAt: "2026-11-01T09:00:00.000Z",
  moved: false,
  site: {
    defaultLocale: "en",
    menus: { header: [], footer: [] },
    seo: { title: { en: "Falcons FC" } },
    pages: [
      {
        path: "/",
        title: { en: "Falcons", ar: "الصقور" },
        sections: [{ kind: "hero", title: { en: "Falcons FC", ar: "نادي الصقور" } }],
      },
    ],
  },
};

/** What the stand-in API saw: no request may carry the visitor's credentials. */
const leaked = [];

function fakeApi() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      if (req.headers.cookie || req.headers.authorization) leaked.push(req.url);
      const host = new URL(req.url, "http://x").searchParams.get("host");
      const found = req.url.startsWith("/sites/resolve") && host === HOST;
      res.writeHead(found ? 200 : 404, { "content-type": "application/json" });
      res.end(found ? JSON.stringify(SITE) : '{"code":"not_found"}');
    });
    server.listen(0, "127.0.0.1", () =>
      done({
        vars: { ACADEMORIX_API_URL: `http://127.0.0.1:${server.address().port}` },
        close: () => server.close(),
      }),
    );
  });
}

const VISITOR = {
  cookie: "__Secure-better-auth.session_token=smoke",
  authorization: "Bearer smoke",
};

/** A page answer: the status and text, plus the edge rules every answer must show. */
const page =
  (status, ...contains) =>
  (res) =>
    answers(status, ...contains)(res) ??
    (res.headers.get("content-security-policy")?.includes("connect-src 'self'")
      ? null
      : "no Content-Security-Policy with connect-src 'self'") ??
    (res.headers.has("set-cookie") ? "the answer sets a cookie" : null) ??
    (res.headers.get("x-robots-tag")?.includes("noindex")
      ? null
      : "no X-Robots-Tag outside production") ??
    (leaked.length ? `the visitor's credentials reached the API (${leaked[0]})` : null);

await smokeMain("sites", {
  appDir: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  upstream: HOST,
  vars: { ACADEMORIX_APP_ENV: "staging" },
  before: fakeApi,
  checks: [
    {
      path: "/",
      headers: VISITOR,
      expect: page(200, '<html dir="ltr" lang="en"', "<h1>Falcons FC</h1>"),
    },
    {
      path: "/ar",
      headers: VISITOR,
      expect: page(200, '<html dir="rtl" lang="ar"', "<h1>نادي الصقور</h1>"),
    },
    // A missing page: 404, with the not-found view rendered on the server (the markup itself,
    // not Next's empty error document that only names it in its script payload).
    {
      path: "/nope",
      headers: VISITOR,
      expect: page(404, '<html dir="ltr" lang="en"', "<h1>Page not found</h1>", "Falcons FC"),
    },
    {
      path: "/ar/nope",
      headers: VISITOR,
      expect: page(404, '<html dir="rtl" lang="ar"', "<h1>الصفحة غير موجودة</h1>"),
    },
    { path: "/robots.txt", headers: VISITOR, expect: page(200, "Disallow: /") },
    { path: "/sitemap.xml", headers: VISITOR, expect: page(200, "<urlset") },
  ],
});
