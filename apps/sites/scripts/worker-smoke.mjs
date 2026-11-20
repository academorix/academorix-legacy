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
import { CONTENT_SECURITY_POLICY, responseHeaders } from "../security-headers.mjs";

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
        { id: "where", kind: "branches", title: { en: "Where we train", ar: "أين نتدرب" } },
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
    {
      sectionId: "where",
      kind: "branches",
      items: [
        {
          key: "k2",
          label: { en: "Barsha pitch", ar: "ملعب البرشاء" },
          description: null,
          place: null,
          address: { en: "Street 12, Al Barsha" },
          // Registry names in the visited language; a key the registry doesn't know is left out.
          sports: ["football", "curling"],
          location: null,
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
          "/v2/site.css?v=4",
          ">Football</li>",
        )(res) ??
        (res.body.includes("curling") ? "a raw sport key on the page" : null) ??
        onlyOurScripts(res) ??
        fontBudget(),
    },
    {
      path: "/ar",
      headers: VISITOR,
      expect: (res) =>
        page(200, "<html", 'dir="rtl"', "تدرّب كالنسر", "النسور الصغار", ">كرة القدم</li>")(res) ??
        onlyOurScripts(res),
    },
    { path: "/v2/site.css?v=4", expect: answers(200, 'html[data-site="v2"]') },
    // A missing page keeps the academy's own v2 frame (approved 2026-11-12): still a 404, with no
    // JSON-LD and no live data asked for.
    {
      path: "/nope",
      headers: VISITOR,
      expect: (res) =>
        page(404, 'data-site="v2"', 'class="v2-header"', "Page not found", "Eagles")(res) ??
        (res.body.includes("application/ld+json") ? "JSON-LD on a not-found page" : null) ??
        onlyOurScripts(res),
    },
  ],
});
if (problems.length) {
  console.error(
    `sites (v2): the built Worker does not serve the redesigned site:\n  ${problems.join("\n  ")}`,
  );
  process.exit(1);
}
console.log("sites (v2): the built Worker serves the redesigned site");

// --- the Website editor's preview (plan sites-builder §10, R1): a third academy with a draft ------
// The stand-in answers `GET /sites/preview` only for the one made-up token, sent in the
// X-Preview-Token header. A valid token gets the draft, framable by the token's console origin
// alone; anything else is a plain 404 with the site's usual headers, and every other path of the
// same host keeps exactly today's headers. With `sites.builder` off no token is ever minted, so
// every preview path answers like the "wrong token" cases below.

const PREVIEW_HOST = "hawks.sites.academorix.test";
/** Made up, never a real handle: 32 URL-safe characters, as marketing mints view handles. */
const PREVIEW_TOKEN = "smoke-preview-handle-0123456789a";
const WRONG_TOKEN = "smoke-preview-handle-0123456789z";
const PREVIEW_CONSOLE = "https://staging.console.academorix.com";
const PREVIEW_DOC = {
  ...V2_DOC,
  pages: [
    {
      ...V2_DOC.pages[0],
      sections: [
        {
          id: "hero",
          kind: "hero",
          title: { en: "Draft headline", ar: "عنوان المسودة" },
          background: "pattern",
        },
      ],
    },
  ],
};

/** Every X-Preview-Token the stand-in was sent, and any request that carried a token elsewhere. */
const previewTokensSeen = [];
const previewTokenLeaks = [];

function fakePreviewApi() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      if (req.headers.cookie || req.headers.authorization) leaked.push(req.url);
      const u = new URL(req.url, "http://x");
      if (req.url.includes("smoke-preview-handle")) previewTokenLeaks.push(u.pathname);
      const ok = u.searchParams.get("host") === PREVIEW_HOST;
      const token = req.headers["x-preview-token"];
      if (u.pathname === "/sites/preview") previewTokensSeen.push(String(token ?? ""));
      const academy = { ...SITE.academy, name: "Hawks" };
      const body =
        ok && u.pathname === "/sites/preview" && token === PREVIEW_TOKEN
          ? {
              academy,
              site: PREVIEW_DOC,
              renderer: "v2",
              primaryHost: PREVIEW_HOST,
              live: { timeZone: "Asia/Dubai", sections: [] },
              consoleOrigin: PREVIEW_CONSOLE,
            }
          : ok && u.pathname === "/sites/resolve" && u.searchParams.get("accept") === "v2"
            ? { ...SITE, academy, primaryHost: PREVIEW_HOST, site: V2_DOC, renderer: "v2" }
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

/** Today's headers, exactly (staging): the CSP with frame-ancestors 'none', X-Frame-Options DENY. */
const usualHeaders = (res) => {
  for (const [name, value] of Object.entries(responseHeaders("staging")))
    if (res.headers.get(name) !== value)
      return `${name} is ${JSON.stringify(res.headers.get(name))}, expected ${JSON.stringify(value)}`;
  return null;
};

/** The R1 exception on a 200 preview: framable by the token's console origin only, never kept. */
const previewHeaders = (res) => {
  const csp = CONTENT_SECURITY_POLICY.replace(
    "frame-ancestors 'none'",
    `frame-ancestors ${PREVIEW_CONSOLE}`,
  );
  if (res.headers.get("content-security-policy") !== csp)
    return `Content-Security-Policy is ${JSON.stringify(res.headers.get("content-security-policy"))}`;
  if (res.headers.has("x-frame-options")) return "a preview answer keeps X-Frame-Options";
  if (res.headers.get("cache-control") !== "no-store") return "a preview answer is not no-store";
  if (res.headers.get("x-robots-tag") !== "noindex, nofollow")
    return "a preview answer has no X-Robots-Tag: noindex, nofollow";
  if (res.headers.get("referrer-policy") !== "no-referrer")
    return "a preview answer sends a Referer (Referrer-Policy is not no-referrer)";
  return null;
};

/** The published v2 stylesheet, as app/[locale]/layout.tsx links it (the preview must match). */
const publishedStylesheet = () =>
  /const V2_STYLESHEET = "([^"]+)"/.exec(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "app", "[locale]", "layout.tsx"),
      "utf8",
    ),
  )?.[1] ?? "(no V2_STYLESHEET in app/[locale]/layout.tsx)";

/** Preview pages may carry the same-origin bridge as well, and nothing else of ours (plan §11). */
const onlyOurScriptsOnPreview = (res) => {
  if (nextScripts.size === 0)
    return "no classic page was rendered to learn Next's own scripts from";
  const bridges = scriptsOf(res.body).filter(([, attrs]) =>
    /\bsrc="\/preview-bridge\.js"/.test(attrs),
  );
  if (bridges.length !== 1) return `the preview page loads the bridge ${bridges.length} times`;
  const bad = foreign(res.body).filter(([, attrs]) => !/\bsrc="\/preview-bridge\.js"/.test(attrs));
  return bad.length ? `a script that isn't Next's or ours: ${bad[0][0].slice(0, 80)}` : null;
};

/** Nothing of the draft outside a valid preview page. */
const noDraft = (res) => (res.body.includes("Draft headline") ? "the draft is shown" : null);

/** Pages that are not the preview never name the console or load the bridge. */
const noConsole = (res) =>
  res.body.includes("data-console-origin") || res.body.includes("preview-bridge.js")
    ? "a page outside the preview names the console or loads the bridge"
    : null;

const tokenOnlyInHeader = () =>
  previewTokenLeaks.length
    ? `a preview token reached the API outside X-Preview-Token (${previewTokenLeaks[0]})`
    : null;

const previewProblems = await runWorkerSmoke({
  appDir,
  upstream: PREVIEW_HOST,
  vars: { ACADEMORIX_APP_ENV: "staging" },
  before: fakePreviewApi,
  checks: [
    {
      path: `/~preview/${PREVIEW_TOKEN}`,
      headers: VISITOR,
      expect: (res) =>
        page(
          200,
          'data-site="v2"',
          `data-console-origin="${PREVIEW_CONSOLE}"`,
          'data-section="hero"',
          "Draft headline",
          publishedStylesheet(),
        )(res) ??
        (res.body.includes("Train like an eagle")
          ? "the published page is shown, not the draft"
          : null) ??
        previewHeaders(res) ??
        onlyOurScriptsOnPreview(res) ??
        tokenOnlyInHeader(),
    },
    {
      path: `/ar/~preview/${PREVIEW_TOKEN}`,
      headers: VISITOR,
      expect: (res) =>
        page(200, 'dir="rtl"', "عنوان المسودة")(res) ??
        previewHeaders(res) ??
        onlyOurScriptsOnPreview(res),
    },
    // A page the draft doesn't have: the exception is for a 200 only (the preview frame may still
    // be drawn around Next's not-found text; unframable all the same).
    {
      path: `/~preview/${PREVIEW_TOKEN}/nope`,
      headers: VISITOR,
      expect: (res) => page(404)(res) ?? usualHeaders(res) ?? noDraft(res),
    },
    // An unknown (or expired, or ended) token: a plain 404, not the published site's not-found view.
    {
      path: `/~preview/${WRONG_TOKEN}`,
      headers: VISITOR,
      expect: (res) =>
        page(404)(res) ??
        usualHeaders(res) ??
        noDraft(res) ??
        noConsole(res) ??
        (res.body.includes("Train like an eagle") || res.body.includes("v2-header")
          ? "a wrong token draws the published site"
          : null),
    },
    // A malformed token never reaches the API.
    {
      path: "/~preview/short",
      headers: VISITOR,
      expect: (res) =>
        page(404)(res) ??
        usualHeaders(res) ??
        (previewTokensSeen.includes("short") ? "a malformed token was sent to the API" : null),
    },
    // The same host's published pages: today's headers, no bridge, no console origin.
    {
      path: "/",
      headers: VISITOR,
      expect: (res) =>
        page(200, "Train like an eagle")(res) ??
        usualHeaders(res) ??
        noDraft(res) ??
        noConsole(res) ??
        onlyOurScripts(res),
    },
    {
      path: "/nope",
      headers: VISITOR,
      expect: (res) => page(404)(res) ?? usualHeaders(res) ?? noConsole(res),
    },
    { path: "/preview-bridge.js", expect: answers(200, "data-console-origin", "event.origin") },
  ],
});
if (previewProblems.length) {
  console.error(
    `sites (preview): the built Worker does not serve the editor's preview:\n  ${previewProblems.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(
  "sites (preview): the built Worker serves the editor's preview (R1 headers on a 200 only)",
);

process.exit(0);
