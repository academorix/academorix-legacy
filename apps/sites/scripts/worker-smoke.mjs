#!/usr/bin/env node
// `pnpm --filter @academorix/sites smoke:cf` (after build:cf): the built sites Worker must
// render an academy site under local workerd before it is deployed, with the edge rules in
// force (ADR-0021 §4): nothing of the visitor's Cookie / Authorization reaches the API, every
// answer carries the CSP and sets no cookie, and a missing page is a 404 with the
// server-rendered view. (That the entry strips the credentials before the app runs is the build
// gate's check, scripts/check-worker-entry.mjs: the app never forwards them anyway.) A stand-in API on
// localhost answers `GET /sites/resolve` for one made-up academy. See
// tools/scripts/worker-smoke.mjs.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { answers, runWorkerSmoke } from "../../../tools/scripts/worker-smoke.mjs";
import { normalizeDocument } from "./classic-snapshot.mjs";
import { CONTENT_SECURITY_POLICY, responseHeaders } from "../security-headers.mjs";
import { LOCALE_CODES } from "../locale-codes.mjs";
import { firstPaintFonts, isRtl, scriptSheetHref } from "../lib/locales.ts";
import { payload } from "./fixtures/words.mjs";
import { sampleText } from "./fixtures/sample-text.mjs";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/**
 * The classic document must stay exactly as it was (plan §11): `CLASSIC_SNAPSHOT=capture` writes
 * the normalised document (run once, on the build before the redesign); otherwise it must match.
 *
 * Two things a rebuild changes on its own are taken out before the comparison, so only the
 * document's own markup and text are pinned: how many `async` chunk tags Next writes (it follows
 * how the bundle is split, and grows with the app), and the layout of the file (the stored
 * snapshots are kept formatted by oxfmt, as the repository's format check wants, so the served
 * document is formatted the same way before it is compared).
 */
const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const oneChunkTag = (doc) =>
  doc.replace(
    /(<script src="\/_next\/static\/~" async=""><\/script>)(?:\s*<script src="\/_next\/static\/~" async=""><\/script>)+/g,
    "$1",
  );
function formatted(doc) {
  const dir = mkdtempSync(join(tmpdir(), "classic-"));
  const file = join(dir, "doc.html");
  try {
    writeFileSync(file, doc);
    const run = spawnSync("pnpm", ["exec", "oxfmt", "-c", "../../.oxfmtrc.json", file], {
      cwd: APP_DIR,
      encoding: "utf8",
    });
    if (run.status !== 0) throw new Error(`oxfmt failed: ${run.stderr || run.stdout}`);
    return readFileSync(file, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const sameAsClassic = (name) => (res) => {
  const file = join(FIXTURES, `classic-${name}.html`);
  const doc = formatted(oneChunkTag(normalizeDocument(res.body)));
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

/**
 * Every word a visitor reads rides with the site (`words` of /sites/resolve, content control of
 * 15 Nov): an answer without the catalogue is an outage. The stand-ins serve the platform's own seed.
 */
const WORDS = payload();

const HOST = "falcons.sites.academorix.test";
const SITE = {
  words: WORDS,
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
/** A text in all fifteen languages: English, the given Arabic, and sample text in each other script. */
const inEvery = (en, ar) => ({
  en,
  ar,
  ...Object.fromEntries(
    LOCALE_CODES.filter((l) => l !== "en" && l !== "ar").map((l) => [l, sampleText(l, en)]),
  ),
});
const V2_DOC = {
  schema: 2,
  defaultLocale: "en",
  locales: [...LOCALE_CODES],
  design: { preset: "bold", mode: "system" },
  announcement: { text: { en: "Free trial week" }, link: null },
  header: { links: [{ label: { en: "Programmes" }, href: "/#programmes" }], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: inEvery("Home", "الرئيسية"),
      sections: [
        {
          id: "hero",
          kind: "hero",
          title: inEvery("Train like an eagle", "تدرّب كالنسر"),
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

/** A few bytes standing for a picture (the route checks the type and the size, not the image). */
const PICTURE = Buffer.from("RIFF0000WEBPVP8 ");

function fakeV2Api() {
  return new Promise((done) => {
    const server = createServer((req, res) => {
      if (req.headers.cookie || req.headers.authorization) leaked.push(req.url);
      const u = new URL(req.url, "http://x");
      const ok = u.searchParams.get("host") === V2_HOST;
      // A picture: the API answers a 302 to the bucket (here its own origin), the bucket the bytes.
      if (ok && u.pathname === "/sites/image") {
        res.writeHead(302, {
          location: `http://${req.headers.host}/bucket/picture`,
          "x-site-image-audience": "public",
        });
        return res.end();
      }
      if (u.pathname === "/bucket/picture") {
        res.writeHead(200, { "content-type": "image/webp" });
        return res.end(PICTURE);
      }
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
/**
 * The one inline script the revamp adds: the visitor's light / dark choice, applied before first
 * paint (lib/site-theme.ts THEME_SCRIPT). It reads one localStorage key and sets a class on <html>:
 * no network, no cookie. Allowed by its exact text, once per page; `themeScriptIsLocal` pins that
 * it stays that small.
 */
const THEME_SCRIPT = /THEME_SCRIPT = `([^`]*)`/
  .exec(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "site-theme.ts"),
      "utf8",
    ),
  )[1]
  .replace("${THEME_KEY}", "st-theme");
/**
 * The app banner's pre-paint script (components/site/app/banner-script.ts): it reads one localStorage
 * key and hides the banner just before it (so a phone never sees it move). Allowed by its exact text,
 * once per page, pinned local the same way.
 */
const APPBAR_SCRIPT = /APPBAR_SCRIPT = `([^`]*)`/
  .exec(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "components",
        "site",
        "app",
        "banner-script.ts",
      ),
      "utf8",
    ),
  )[1]
  .replace("${APPBAR_KEY}", "academorix.appbar.closed");
const LOCAL_ONLY =
  /fetch|XMLHttpRequest|sendBeacon|WebSocket|document\.cookie|import\(|eval\(|https?:/;
const themeScriptIsLocal = () =>
  LOCAL_ONLY.test(THEME_SCRIPT) || LOCAL_ONLY.test(APPBAR_SCRIPT)
    ? "the theme or app banner script reaches the network, a cookie or another script"
    : null;
const foreign = (html) =>
  scriptsOf(html).filter(([, attrs, body]) => {
    if (/type="application\/ld\+json"/.test(attrs)) return false;
    const src = /\bsrc="([^"]+)"/.exec(attrs)?.[1];
    if (src) return !src.startsWith("/_next/");
    if (!/\S/.test(attrs) && (body === THEME_SCRIPT || body === APPBAR_SCRIPT)) return false;
    return !nextScripts.has(signature(attrs, body));
  });
/** The theme script appears at most once per page. */
const themeScriptOnce = (html) =>
  [THEME_SCRIPT, APPBAR_SCRIPT].some(
    (one) =>
      scriptsOf(html).filter(([, attrs, body]) => !/\S/.test(attrs) && body === one).length > 1,
  )
    ? "the theme or app banner script is on the page twice"
    : null;

const onlyOurScripts = (res) => {
  if (nextScripts.size === 0)
    return "no classic page was rendered to learn Next's own scripts from";
  const bad = foreign(res.body);
  return bad.length
    ? `a script that isn't Next's or ours: ${bad[0][0].slice(0, 80)}`
    : (themeScriptOnce(res.body) ?? themeScriptIsLocal());
};

/**
 * The revamp's stylesheet and fonts (public/v3, built by scripts/build-css.mjs from styles/v3), in
 * the budgets scripts/site-v2.test.mjs holds the stylesheet to (100 KB raw, 17 KB gzipped): every
 * font file a sheet names exists beside it, and the declared files stay within a budget per
 * script (a page loads only the files its glyphs need: unicode-range, and only its own script's sheet).
 *
 * Fifteen languages (16 Nov 2026): site.css keeps Latin (Barlow, Barlow Condensed, Geist Display, Geist
 * Mono), Arabic (Tajawal, Changa) and Cyrillic (Roboto, Roboto Condensed) at the budgets they had; each
 * other script has its own sheet in public/v3/generated (`script-*`), linked by a page in that language
 * only, so a Hindi page never pays for Urdu. The new budgets are the files each script ships at three
 * weights (400, 600, 800: static, because a variable font of these scripts is larger than the three
 * together: Devanagari 121 KB, Bengali 108 KB, Malayalam 89 KB, Arabic 166 KB, Vazirmatn 46 KB) with a
 * little room; Turkish adds seven files of about 1.3 KB (the letters Barlow's Latin files lack) and
 * Chinese ships none (the system's CJK face: a full Noto Sans SC is far over any budget).
 */
const SCRIPT_BUDGETS = {
  // sheet name: [the family its files belong to, budget in bytes]
  "script-deva": [["noto-sans-devanagari"], 165_000],
  "script-beng": [["noto-sans-bengali"], 145_000],
  "script-mlym": [["noto-sans-malayalam"], 80_000],
  // Urdu and Persian share a sheet; a page uses one of the two families only.
  "script-arab": [["noto-sans-arabic", "vazirmatn"], 160_000],
  "script-latx": [["barlow"], 10_000],
  "script-hans": [[], 0],
};
const fontBudget = () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const pub = join(here, "..", "public", "v3");
  const css = readFileSync(join(pub, "site.css"), "utf8");
  const dir = join(pub, "fonts");
  const facesOf = (text) =>
    [...text.matchAll(/font-family:"([^"]+)";[^}]*?url\("\.{1,2}\/fonts\/([^"]+)"\)/g)].map(
      (m) => ({
        family: m[1],
        file: m[2],
      }),
    );
  const faces = facesOf(css);
  if (faces.length === 0) return "the stylesheet declares no font files";
  const bytesOf = (list) => list.reduce((n, f) => n + readFileSync(join(dir, f.file)).length, 0);
  const sheets = Object.fromEntries(
    Object.keys(SCRIPT_BUDGETS).map((name) => [
      name,
      facesOf(readFileSync(join(pub, "generated", `${name}.css`), "utf8")),
    ]),
  );
  const missing = [...faces, ...Object.values(sheets).flat()].find(
    (f) => !existsSync(join(dir, f.file)),
  );
  if (missing) return `a stylesheet names ${missing.file}, which is not in public/v3/fonts`;
  const bytes = (script) =>
    bytesOf(
      faces.filter((f) =>
        script === "latin" ? !/arabic|cyrillic/.test(f.file) : f.file.includes(script),
      ),
    );
  const families = new Set(faces.map((f) => f.family));
  if (css.length > 100_000) return `the stylesheet is ${css.length} bytes (budget 100000)`;
  if (gzipSync(css).length > 17_000)
    return `the stylesheet is ${gzipSync(css).length} bytes gzipped (budget 17000)`;
  if (families.size > 8) return `${families.size} font families declared (budget 8)`;
  if (bytes("latin") > 190_000) return `Latin fonts are ${bytes("latin")} bytes (budget 190000)`;
  if (bytes("arabic") > 40_000) return `Arabic fonts are ${bytes("arabic")} bytes (budget 40000)`;
  if (bytes("cyrillic") > 65_000)
    return `Cyrillic fonts are ${bytes("cyrillic")} bytes (budget 65000)`;
  // One page loads one script's files: the sheet's families, by the family a language uses.
  for (const [name, [prefix, budget]] of Object.entries(SCRIPT_BUDGETS)) {
    const own = sheets[name];
    if (prefix.length && own.length === 0) return `${name} declares no font files`;
    if (!prefix.length && own.length !== 0)
      return `${name} declares font files (Chinese uses the system's)`;
    const stray = own.find((f) => !prefix.some((p) => f.file.startsWith(p)));
    if (stray) return `${name} names a file outside ${prefix.join(" or ")}: ${stray.file}`;
    // Urdu and Persian are two families in one sheet: a page loads one, so the budget is the larger.
    const byFamily = Map.groupBy(own, (f) => f.family);
    const worst = Math.max(0, ...[...byFamily.values()].map(bytesOf));
    const total = name === "script-arab" ? worst : bytesOf(own);
    if (total > budget) return `${name} fonts are ${total} bytes (budget ${budget})`;
  }
  const arab = Map.groupBy(sheets["script-arab"], (f) => f.family);
  if (!arab.has("Noto Sans Arabic") || !arab.has("Vazirmatn"))
    return "script-arab must declare Noto Sans Arabic (Urdu) and Vazirmatn (Persian)";
  return null;
};

/**
 * Soft navigation (16 Nov 2026): the App Router's client asks for a page's data (`RSC: 1`, the
 * `_rsc` cache-busting key) instead of its document. `connect-src 'self'` is what lets those
 * same-origin requests through (the CSP above is unchanged); the answer must be page data, never
 * shared by a cache (`private` / `no-store`), name every header it varies on, carry no cookie, and
 * never reach the API with the visitor's credentials (`page` checks the last two). `name` is
 * what that academy's data must say, `other` what another academy's must not.
 */
const RSC = { rsc: "1" };
const FLIGHT_VARY = ["rsc", "next-router-state-tree", "next-router-prefetch", "next-url"];
const pageData =
  (...contains) =>
  (res) =>
    page(200, ...contains)(res) ??
    (res.headers.get("content-type")?.includes("text/x-component")
      ? null
      : `a soft navigation answer is ${res.headers.get("content-type")}, not page data`) ??
    (/\b(private|no-store)\b/.test(res.headers.get("cache-control") ?? "")
      ? null
      : "a soft navigation answer can be shared by a cache") ??
    FLIGHT_VARY.map((h) =>
      new RegExp(`\\b${h}\\b`, "i").test(res.headers.get("vary") ?? "")
        ? null
        : `a soft navigation answer does not vary on ${h}`,
    ).find(Boolean) ??
    null;
/** A prefetch (a link in view): the same answer, or Next's redirect to the key it computes for it. */
const prefetchAnswer = (res) =>
  res.status === 307 && (res.headers.get("location") ?? "").startsWith("/?_rsc")
    ? res.headers.get("cache-control") === "no-store"
      ? null
      : "a prefetch redirect can be cached"
    : pageData()(res);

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
          "/v3/site.css?v=1",
          '<header class="st-head">',
          "Football</span>",
        )(res) ??
        (res.body.includes("/v2/site.css") ? "the page links the old v2 stylesheet" : null) ??
        (res.body.includes("curling") ? "a raw sport key on the page" : null) ??
        onlyOurScripts(res) ??
        fontBudget(),
    },
    {
      path: "/ar",
      headers: VISITOR,
      expect: (res) =>
        page(200, "<html", 'dir="rtl"', "تدرّب كالنسر", "النسور الصغار", "كرة القدم</span>")(res) ??
        onlyOurScripts(res),
    },
    { path: "/v3/site.css?v=1", expect: answers(200, ".st-head", ".st-phone") },
    // The language matrix (16 Nov 2026): every other language of the fifteen renders the home page under
    // its own prefix with its own `lang` and `dir`, its own script's sheet and first-paint fonts (and no
    // other script's sheet), the document's text in its script, the visited language marked in the menu,
    // Latin digits in the times, and hreflang for every language with its BCP-47 code and x-default.
    ...LOCALE_CODES.filter((l) => l !== "en" && l !== "ar").map((l) => ({
      path: `/${l}`,
      headers: VISITOR,
      expect: (res) => {
        const sheet = scriptSheetHref(l);
        const others = [...res.body.matchAll(/\/v3\/generated\/(script-[a-z]+)\.css/g)]
          .map((m) => m[1])
          .filter((n) => !sheet?.includes(n));
        return (
          page(
            200,
            `dir="${isRtl(l) ? "rtl" : "ltr"}"`,
            `lang="${l}"`,
            sampleText(l, "Train like an eagle").replace(/'/g, "&#x27;"),
            ...(sheet ? [sheet] : []),
            ...firstPaintFonts(l).map((f) => `/v3/fonts/${f}.woff2`),
            'class="pop menu st-langmenu"',
            'aria-current="true"',
            "16:00",
            ...LOCALE_CODES.map((c) => `<link rel="alternate" hrefLang="${c}"`),
            '<link rel="alternate" hrefLang="x-default"',
          )(res) ??
          (others.length ? `a ${l} page links ${others[0]}, another script's sheet` : null) ??
          (/[٠-٩۰-۹०-९০-৯൦-൯]/.test(res.body) ? `a ${l} page prints non-Latin digits` : null) ??
          onlyOurScripts(res)
        );
      },
    })),
    // Another case of a language code is a permanent redirect to the exact code, query kept, answered
    // before the app runs (lib/edge-request.ts `canonicalLocaleRedirect`), with the edge headers and no cookie.
    ...[
      ["/zh-hans", "/zh-Hans"],
      ["/pt-br/trial?step=2", "/pt-BR/trial?step=2"],
      ["/HI/timetable", "/hi/timetable"],
    ].map(([path, to]) => ({
      path,
      headers: VISITOR,
      expect: (res) =>
        res.status !== 308
          ? `${path} answered ${res.status}, expected 308`
          : res.headers.get("location") !== to
            ? `${path} moved to ${res.headers.get("location")}, expected ${to}`
            : res.headers.has("set-cookie")
              ? `${path}'s redirect sets a cookie`
              : !res.headers.get("content-security-policy")
                ? `${path}'s redirect has no CSP`
                : null,
    })),
    // Soft navigation: the page's data, in the page's language, never another academy's, with the
    // visitor's cookie sent (it must be dropped before the app runs: `page` fails if the API saw it).
    {
      path: "/?_rsc",
      headers: { ...VISITOR, ...RSC },
      expect: (res) =>
        pageData("Train like an eagle", "Mini Eagles")(res) ??
        (res.body.includes("Hawks") ? "another academy's name is in this academy's data" : null),
    },
    { path: "/ar?_rsc", headers: { ...VISITOR, ...RSC }, expect: pageData("تدرّب كالنسر") },
    {
      path: "/?_rsc",
      headers: { ...VISITOR, ...RSC, "next-router-prefetch": "1" },
      expect: prefetchAnswer,
    },
    // a page the document answers with its 404 view: the data request never gets the view's markup
    {
      path: "/nope?_rsc",
      headers: { ...VISITOR, ...RSC },
      expect: (res) =>
        res.body.includes("<html") ? "a soft navigation answer is a whole document" : null,
    },
    // A website picture streams through the Worker (workerd refuses `redirect: "error"`, which once
    // made every picture answer the not-found view behind the Worker and nowhere else).
    {
      path: "/~img/img_AAAAAAAAAAAAAAAA?w=750",
      expect: (res) =>
        res.status !== 200
          ? `a picture answered ${res.status}, expected 200`
          : res.headers.get("content-type") !== "image/webp"
            ? `a picture answered ${res.headers.get("content-type")}`
            : res.headers.get("cache-control") !== "public, max-age=300"
              ? "a public picture is not cached at the edge"
              : null,
    },
    // A missing page keeps the academy's own v2 frame (approved 2026-11-12): still a 404, with no
    // JSON-LD and no live data asked for.
    {
      path: "/nope",
      headers: VISITOR,
      expect: (res) =>
        page(404, 'data-site="v2"', '<header class="st-head">', "Page not found", "Eagles")(res) ??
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
        (res.body.includes("Train like an eagle") || res.body.includes("st-head")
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
    // Soft navigation on this academy's host: its own name, and a draft is never in the data.
    {
      path: "/?_rsc",
      headers: { ...VISITOR, ...RSC },
      expect: (res) => pageData("Hawks")(res) ?? noDraft(res),
    },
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
