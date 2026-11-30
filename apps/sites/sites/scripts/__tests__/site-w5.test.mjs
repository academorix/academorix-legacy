/**
 * Wave 5 on the public site (16 Nov 2026): the findings of the accessibility and performance pass and
 * of the sweeps. One list of enabled languages for the switcher, hreflang, sitemap and generated pages;
 * landmarks for the announcement bar and the phone's sticky bar; a widget frame with its own main and
 * h1; link names that contain their visible words; an app banner that never moves the page; metric
 * matched fallback fonts; the lightbox's modal claim; the sample's links.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Script, createContext } from "node:vm";

import { APPBAR_SCRIPT } from "../../src/components/site/app/banner-script.ts";
import { firstPaintFonts, LOCALES } from "../../src/functions/locales.function.ts";
import {
  languageAlternates,
  localeEnabled,
  pageLocales,
  sitemapEntries,
} from "../../src/functions/seo.function.ts";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

// --- one source of truth for the languages offered ----------------------------------------------------

const page = (title) => ({ id: "p", path: "/programmes", title, sections: [] });

test("a revamped site offers only the languages its document enables; the classic site is unchanged", () => {
  const p = page({ ar: "البرامج", en: "Programmes", ru: "Программы" });
  // classic: no list, the page's own titles decide
  assert.deepEqual(pageLocales(p, "ar"), ["en", "ar", "ru"]);
  // revamped, Dunes: Arabic and English only, so no Russian anywhere
  assert.deepEqual(pageLocales(p, "ar", ["ar", "en"]), ["en", "ar"]);
  assert.deepEqual(
    Object.keys(languageAlternates("https://d.example", p, "ar", ["ar", "en"])).sort(),
    ["ar", "en", "x-default"],
  );
  // a language enabled but without a title for this page is still not offered for it
  assert.deepEqual(pageLocales(page({ en: "Programmes" }), "en", ["en", "ar", "ru"]), ["en"]);
  // the default is always served
  assert.equal(localeEnabled(["ar", "en"], "ar", "ar"), true);
  assert.equal(localeEnabled(["ar", "en"], "ru", "ar"), false);
  assert.equal(localeEnabled(null, "ru", "ar"), true);
  assert.equal(localeEnabled(undefined, "ru", "ar"), true);
});

test("the sitemap lists a language only when the document enables it", () => {
  const site = {
    defaultLocale: "ar",
    pages: [page({ ar: "البرامج", en: "Programmes", ru: "Программы" })],
    seo: {},
  };
  const o = { site, primaryHost: "d.example", publishedAt: null, indexable: true };
  assert.equal(sitemapEntries(o).length, 3);
  const urls = sitemapEntries({ ...o, enabled: ["ar", "en"] }).map((e) => e.url);
  assert.deepEqual(urls.sort(), [
    "https://d.example/en/programmes",
    "https://d.example/programmes",
  ]);
});

test("every route that serves a language checks the document's list", () => {
  const route = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(route, /localeEnabled\(found\.v2\?\.locales, locale, fallback\)/);
  assert.match(route, /pageLocales\(page, fallback, found\.v2\.locales\)/);
  assert.match(route, /languageAlternates\(origin, page, fallback, found\.v2\?\.locales\)/);
  assert.match(
    read("src", "src", "app", "[locale]", "layout.tsx"),
    /localeEnabled\(found\.v2\?\.locales/,
  );
  assert.match(read("src", "src", "app", "sitemap.ts"), /enabled: found\.v2\?\.locales \?\? null/);
  assert.match(
    read("src", "src", "app", "site-preview", "[locale]", "[token]", "[[...path]]", "page.tsx"),
    /localeEnabled\(preview\.found\.v2\.locales/,
  );
});

// --- landmarks and names --------------------------------------------------------------------------------

test("the announcement bar and the phone's sticky bar are landmarks; the logo's name holds its visible words", () => {
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(
    frame,
    /<section aria-label=\{ctx\.frame\.announcementLabel\} className="st-announce dark">/,
  );
  assert.match(frame, /<span>\{text\}<\/span>/);
  assert.match(frame, /<aside\s+aria-label=\{ctx\.frame\.stickyLabel\}\s+className="st-stickybar"/);
  // the logo no longer carries an aria-label that differs from its words: its name is them, then "home"
  const logo = /function Logo[\s\S]*?\n}\n/.exec(frame)[0];
  assert.equal(/aria-label/.test(logo), false);
  assert.match(logo, /<span className="sr">/);
  assert.match(logo, /ctx\.labels\.home/);
});

test("the widget frame is its own document: one main, one h1", () => {
  const shell = read("src", "components", "site", "widget-shell.tsx");
  assert.match(shell, /<main\s+aria-label=\{fill\("\{title\} · \{name\}"/);
  assert.match(shell, /<h1 className="st-h4">\{title\}<\/h1>/);
  assert.equal(/role="region"|<h2/.test(shell), false);
});

test("a widget's headings follow its one h1 (h2, never h3 straight after it)", () => {
  for (const f of ["bodies", "forms-enquiry", "forms-register", "results-body"]) {
    const src = read("src", "components", "site", "widgets", `${f}.tsx`);
    assert.equal(/<h3\b/.test(src), false, f);
  }
});

test("a language the document switched off answers 404 in the site's own language and frame", () => {
  const layout = read("src", "src", "app", "[locale]", "layout.tsx");
  assert.match(
    layout,
    /const locale = localeEnabled\(found\.v2\?\.locales, asked, found\.site\.defaultLocale\)\s+\? asked\s+: found\.site\.defaultLocale;/,
  );
  assert.match(
    read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx"),
    /asked && localeEnabled\(found\.v2\?\.locales, asked, found\.site\.defaultLocale\)/,
  );
});

test("a store badge's name starts with the words it shows", () => {
  const parts = read("src", "components", "site", "app", "parts.tsx");
  assert.match(parts, /label=\{named\(w\.appStoreSmall, "App Store"\)\}/);
  assert.match(parts, /label=\{named\(w\.playSmall, "Google Play"\)\}/);
  assert.match(parts, /`\$\{lead\} \$\{store\}\$\{comma\}\$\{app\.name\}`/);
});

// --- the app banner never moves the page ------------------------------------------------------------------

function runBanner({
  stored,
  own = false,
  ua = "Mozilla/5.0 (Linux; Android 14)",
  throws = false,
}) {
  const bar = {
    hidden: false,
    hasAttribute: (a) => a === "data-st-appbar",
    getAttribute: (a) => (a === "data-own" && own ? "1" : null),
  };
  const ctx = createContext({
    document: { currentScript: { previousElementSibling: bar } },
    navigator: { userAgent: ua },
    localStorage: {
      getItem: () => {
        if (throws) throw new Error("blocked");
        return stored ?? null;
      },
    },
  });
  new Script(APPBAR_SCRIPT).runInContext(ctx);
  return bar.hidden;
}

test("the banner is drawn by the server and shown by CSS; a tiny script hides it before paint when it was closed", () => {
  const banner = read("src", "components", "site", "app", "banner.tsx");
  const bar = /<aside[\s\S]*?data-st-appbar=""\s*>/.exec(banner)[0];
  assert.equal(
    /\bhidden\b/.test(bar),
    false,
    "the server draws it visible; the phone media rule shows it",
  );
  assert.match(banner, /<script>\{APPBAR_SCRIPT\}<\/script>/);
  const enhance = read("src", "components", "site", "app", "banner-enhance.tsx");
  assert.equal(/hidden\s*=\s*false/.test(enhance), false, "script never un-hides it after paint");
  const css = read("src", "styles", "v3", "75-kinds.css");
  assert.match(css, /\.ax \.ap-bnr \{\s*display: none;/);
  assert.match(css, /\.ax \.st-phone \.ap-bnr:not\(\[hidden\]\) \{\s*display: flex;/);
  // behaviour
  assert.equal(runBanner({}), false);
  assert.equal(runBanner({ stored: "1" }), true);
  assert.equal(runBanner({ stored: "0" }), false);
  assert.equal(runBanner({ throws: true }), false);
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18 Safari/605";
  assert.equal(runBanner({ ua: iphone, own: true }), true, "Apple's own banner shows there");
  assert.equal(runBanner({ ua: iphone, own: false }), false);
  assert.equal(runBanner({ ua: iphone.replace("Safari", "CriOS"), own: true }), false);
  // local only: no network, no cookie
  assert.equal(
    /fetch|XMLHttpRequest|sendBeacon|WebSocket|document\.cookie|https?:/.test(APPBAR_SCRIPT),
    false,
  );
});

// --- fonts: metric-matched fallbacks, the first-paint weights fetched early ---------------------------------

test("each web family has a metric-matched local fallback and every font stack lists it", () => {
  const fonts = read("src", "styles", "v3", "00-fonts.css");
  const faces = [...fonts.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1]);
  const fallback = faces.filter((f) => /size-adjust/.test(f));
  assert.ok(fallback.length >= 9);
  for (const f of fallback) {
    assert.match(f, /src: local\("[^"]+"\)/);
    assert.equal(/url\(/.test(f), false, "a fallback loads no file");
    for (const k of ["size-adjust", "ascent-override", "descent-override", "line-gap-override"])
      assert.match(f, new RegExp(k));
  }
  const names = [...new Set(fallback.map((f) => /font-family: "([^"]+)"/.exec(f)[1]))];
  assert.deepEqual(names.sort(), [
    "Barlow Condensed Fallback",
    "Barlow Fallback",
    "Changa Fallback",
    "Roboto Condensed Fallback",
    "Roboto Fallback",
    "Tajawal Fallback",
  ]);
  const stacks =
    read("src", "styles", "v3", "10-brand.css") + read("src", "styles", "v3", "20-kit.css");
  for (const n of names) assert.ok(stacks.includes(`"${n}"`), `${n} is in a font stack`);
  // a script's fallback applies to that script only, so a Latin word keeps Barlow
  for (const f of fallback.filter((x) => /Tajawal|Changa/.test(x)))
    assert.match(f, /unicode-range: U\+0600/);
  for (const f of fallback.filter((x) => /Roboto/.test(x)))
    assert.match(f, /unicode-range: U\+0400/);
});

test("the first-paint weights of the visited language are preloaded, same origin", () => {
  const layout = read("src", "src", "app", "[locale]", "layout.tsx");
  assert.match(layout, /rel="preload"/);
  assert.match(layout, /crossOrigin="anonymous"/);
  assert.match(layout, /firstPaintFonts\(locale\)/);
  // The list lives in src/functions/locales.function.ts: the first three languages' files as before, and the other twelve
  // each preload their own script's files only (a Latin or Han page never fetches a script it lacks).
  const of = (l) => firstPaintFonts(l);
  assert.deepEqual(of("en"), [
    "barlow-latin-400-normal",
    "barlow-latin-500-normal",
    "barlow-latin-600-normal",
    "barlow-latin-700-normal",
  ]);
  assert.deepEqual(of("ar"), [
    "tajawal-arabic-400-normal",
    "tajawal-arabic-500-normal",
    "tajawal-arabic-700-normal",
  ]);
  assert.deepEqual(of("ru"), [
    "roboto-cyrillic-400-normal",
    "roboto-cyrillic-500-normal",
    "roboto-cyrillic-700-normal",
  ]);
  assert.ok(of("hi").every((f) => f.startsWith("noto-sans-devanagari-devanagari-")));
  assert.ok(of("ur").every((f) => f.startsWith("noto-sans-arabic-arabic-")));
  assert.ok(of("fa").every((f) => f.startsWith("vazirmatn-arabic-")));
  for (const l of LOCALES)
    for (const file of of(l))
      assert.ok(read("public", "v3", "fonts", `${file}.woff2`).length > 1000, `${l} ${file}`);
});

// --- the lightbox claims only what it does ---------------------------------------------------------------

test("the lightbox is a plain dialog without script; script adds aria-modal while the page behind is inert", () => {
  const gallery = read("src", "components", "site", "sections", "gallery.tsx");
  assert.equal(/aria-modal/.test(gallery.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")), false);
  const lb = read("src", "components", "site", "lightbox-enhance.tsx");
  assert.match(lb, /setAttribute\("aria-modal", "true"\)/);
  assert.match(lb, /inertOutside\(box\)/);
  assert.match(lb, /e\.key === "Escape"/);
  assert.equal(/fetch\(|localStorage|document\.cookie|sendBeacon|https?:/.test(lb), false);
});

// --- the sample's links ---------------------------------------------------------------------------------------

test("the sample sites link only to pages they have", () => {
  const api = read("scripts", "dev-api.mjs");
  assert.equal(/href: "\/fees"/.test(api), false, "the offers sit on Programmes");
  assert.match(api, /href: "\/programmes" \},\s+startsAt: null/);
  assert.match(api, /links: \[\.\.\.ELITE_DOC\.footer\.links\]/);
});
