#!/usr/bin/env node
// `pnpm --filter @academorix/sites smoke:cf` (after build:cf): the built sites Worker must
// render an academy site under local workerd before it is deployed, with the edge rules in
// force (ADR-0021 §4): nothing of the visitor's Cookie / Authorization reaches the API, every
// answer carries the CSP and sets no cookie, and a missing page is a 404 with the
// server-rendered view. (That the entry strips the credentials before the app runs is the build
// gate's check, scripts/check-worker-entry.mjs: the app never forwards them anyway.) A stand-in API on
// localhost answers `GET /sites/resolve` for one made-up academy. See
// tools/scripts/worker-smoke.mjs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { answers, runWorkerSmoke } from "../../../tools/scripts/worker-smoke.mjs";
import { normalizeDocument } from "./classic-snapshot.mjs";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/**
 * The classic document must stay exactly as it was (plan §11): `CLASSIC_SNAPSHOT=capture` writes
 * the normalised document (run once, on the build before the redesign); otherwise it must match.
 */
const sameAsClassic = (name) => (res) => {
  const file = join(FIXTURES, `classic-${name}.html`);
  const doc = normalizeDocument(res.body);
  if (process.env.CLASSIC_SNAPSHOT === "capture") {
    writeFileSync(file, doc);
    return null;
  }
  if (!existsSync(file)) return `no classic snapshot ${file}`;
  if (readFileSync(file, "utf8") === doc) return null;
  const actual = join(process.env.TMPDIR ?? "/tmp", `classic-${name}.actual.html`);
  writeFileSync(actual, doc);
  return `the classic ${name} document changed (compare ${file} with ${actual})`;
};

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

// --- the redesigned site (plan sites-builder §11): a second academy whose resolve answers v2 ------

const V2_HOST = "eagles.sites.academorix.test";
const V2_DOC = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: { text: { en: "Free trial week" }, link: null },
  header: { links: [{ label: { en: "Programmes" }, href: "/#programmes" }], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home", ar: "الرئيسية" },
      sections: [
        {
          id: "hero",
          kind: "hero",
          title: { en: "Train like an eagle", ar: "تدرّب كالنسر" },
          background: "pattern",
        },
        { id: "progs", kind: "programmes", anchor: "programmes", showFee: true },
      ],
    },
  ],
  seo: { title: { en: "Eagles" } },
};
const V2_DATA = {
  timeZone: "Asia/Dubai",
  sections: [
    {
      sectionId: "progs",
      kind: "programmes",
      items: [
        {
          key: "k1",
          label: { en: "Mini Eagles", ar: "النسور الصغار" },
          description: null,
          place: null,
          address: null,
          minAge: 5,
          maxAge: 7,
          slots: [{ weekday: 0, start: "16:00", end: "17:00" }],
          fee: { amountMinor: 65000, currency: "AED", cadence: "monthly" },
          availability: "open",
        },
      ],
    },
  ],
};

function fakeV2Api() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      if (req.headers.cookie || req.headers.authorization) leaked.push(req.url);
      const u = new URL(req.url, "http://x");
      const ok = u.searchParams.get("host") === V2_HOST;
      const body =
        ok && u.pathname === "/sites/resolve" && u.searchParams.get("accept") === "v2"
          ? {
              ...SITE,
              primaryHost: V2_HOST,
              academy: { ...SITE.academy, name: "Eagles" },
              site: V2_DOC,
              renderer: "v2",
            }
          : ok && u.pathname === "/sites/data"
            ? V2_DATA
            : null;
      res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify(body ?? { code: "not_found" }));
    });
    server.listen(0, "127.0.0.1", () =>
      done({
        vars: { ACADEMORIX_API_URL: `http://127.0.0.1:${server.address().port}` },
        close: () => server.close(),
      }),
    );
  });
}

/** Scripts that are neither JSON-LD, a same-origin /_next/ file, nor Next's own inline boot. */
/**
 * The inline scripts Next itself writes, by signature (an `id`, or the first characters of the
 * body), learnt from the CLASSIC pages this same run renders: a redesigned page may carry only
 * those, JSON-LD and same-origin /_next/ files — nothing of ours, nothing third-party.
 */
const nextScripts = new Set();
const signature = (attrs, body) =>
  /\bid="([^"]+)"/.exec(attrs)?.[1]
    ? `id:${/\bid="([^"]+)"/.exec(attrs)[1]}`
    : `body:${body.trim().slice(0, 14)}`;
const scriptsOf = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const learnNextScripts = (res) => {
  for (const [, attrs, body] of scriptsOf(res.body))
    if (!/\bsrc=|application\/ld\+json/.test(attrs)) nextScripts.add(signature(attrs, body));
  return null;
};
const foreign = (html) =>
  scriptsOf(html).filter(([, attrs, body]) => {
    if (/type="application\/ld\+json"/.test(attrs)) return false;
    const src = /\bsrc="([^"]+)"/.exec(attrs)?.[1];
    if (src) return !src.startsWith("/_next/");
    return !nextScripts.has(signature(attrs, body));
  });

const onlyOurScripts = (res) => {
  if (nextScripts.size === 0)
    return "no classic page was rendered to learn Next's own scripts from";
  const bad = foreign(res.body);
  return bad.length ? `a script that isn't Next's or ours: ${bad[0][0].slice(0, 80)}` : null;
};

/** At most two font families per page (plan §11): the v2 stylesheet names exactly these. */
const fontBudget = () => {
  const css = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "public", "v2", "site.css"),
    "utf8",
  );
  const files = [...css.matchAll(/url\("\.\/fonts\/([^"]+)"\)/g)].map((m) => m[1]);
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "v2", "fonts");
  const bytes = (latin) =>
    files
      .filter((f) => (latin ? !f.startsWith("changa") : f.startsWith("changa")))
      .reduce((n, f) => n + readFileSync(join(dir, f)).length, 0);
  if (css.length > 30_000) return `v2 stylesheet is ${css.length} bytes (budget 30000)`;
  if (bytes(true) > 150_000) return `Latin page fonts are ${bytes(true)} bytes (budget 150000)`;
  return null;
};

const classicOptions = {
  appDir: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  upstream: HOST,
  vars: { ACADEMORIX_APP_ENV: "staging" },
  before: fakeApi,
  checks: [
    {
      path: "/",
      headers: VISITOR,
      expect: (res) =>
        page(200, '<html dir="ltr" lang="en"', "<h1>Falcons FC</h1>")(res) ??
        sameAsClassic("home-en")(res) ??
        learnNextScripts(res),
    },
    {
      path: "/ar",
      headers: VISITOR,
      expect: (res) =>
        page(200, '<html dir="rtl" lang="ar"', "<h1>نادي الصقور</h1>")(res) ??
        sameAsClassic("home-ar")(res) ??
        learnNextScripts(res),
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
};

// Classic first (its pages teach the script rule), then the redesigned site.
if (process.env.SKIP_WORKER_SMOKE === "1") {
  console.log("sites: Worker smoke run skipped (SKIP_WORKER_SMOKE=1)");
  process.exit(0);
}
const classicProblems = await runWorkerSmoke(classicOptions);
if (classicProblems.length) {
  console.error(
    `sites: the built Worker does not serve under workerd:\n  ${classicProblems.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(
  `sites: the built Worker serves ${classicOptions.checks.length} checked paths under workerd`,
);

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = await runWorkerSmoke({
  appDir,
  upstream: V2_HOST,
  vars: { ACADEMORIX_APP_ENV: "staging" },
  before: fakeV2Api,
  checks: [
    {
      path: "/",
      headers: VISITOR,
      expect: (res) =>
        page(
          200,
          'data-site="v2"',
          "Train like an eagle",
          "Mini Eagles",
          "/v2/site.css?v=3",
        )(res) ??
        onlyOurScripts(res) ??
        fontBudget(),
    },
    {
      path: "/ar",
      headers: VISITOR,
      expect: (res) =>
        page(200, "<html", 'dir="rtl"', "تدرّب كالنسر", "النسور الصغار")(res) ?? onlyOurScripts(res),
    },
    { path: "/v2/site.css?v=3", expect: answers(200, 'html[data-site="v2"]') },
    { path: "/nope", headers: VISITOR, expect: page(404) },
  ],
});
if (problems.length) {
  console.error(
    `sites (v2): the built Worker does not serve the redesigned site:\n  ${problems.join("\n  ")}`,
  );
  process.exit(1);
}
console.log("sites (v2): the built Worker serves the redesigned site");

process.exit(0);
