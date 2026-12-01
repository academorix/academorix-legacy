/**
 * The fifteen languages (owner, 16 Nov 2026): the locale table, the URL helpers for the new
 * prefixes, `next.config.mjs` keeping the same list, hreflang listing all fifteen, and the build
 * guard: only English, Arabic and Russian are generated; the other twelve render on demand.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(WEB, p), "utf8");

const L = await import("../../src/functions/i18n/locale.function.ts");
const { defineShareMeta, languageAlternates } =
  await import("../../src/functions/marketing/share-meta.function.ts");

const ALL = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-hans",
  "fr",
  "es",
  "pt-br",
  "de",
  "tr",
];
const NEW_TWELVE = ALL.filter((l) => !["en", "ar", "ru"].includes(l));

test("fifteen languages, in the picker's order, English the default", () => {
  assert.deepEqual([...L.LOCALES], ALL);
  assert.equal(L.DEFAULT_LOCALE, "en");
  assert.deepEqual(Object.keys(L.LOCALE_META).sort(), [...ALL].sort());
  for (const l of ALL) assert.ok(L.isLocale(l), l);
  for (const bad of ["EN", "zh-Hans", "pt-BR", "zh", "pt", "xx", "", undefined, "hi/"])
    assert.equal(L.isLocale(bad), false, String(bad));
});

test("direction: ar, ur and fa are right to left, every other language left to right", () => {
  assert.deepEqual([...L.RTL_LOCALES].sort(), ["ar", "fa", "ur"]);
  for (const l of ALL)
    assert.equal(L.LOCALE_META[l].dir, ["ar", "ur", "fa"].includes(l) ? "rtl" : "ltr", l);
});

test("labels are each language's own name, canonical tags, no flags", () => {
  const m = L.LOCALE_META;
  assert.equal(m.hi.label, "हिन्दी");
  assert.equal(m.ur.label, "اردو");
  assert.equal(m["zh-hans"].label, "简体中文");
  assert.equal(m["zh-hans"].htmlLang, "zh-Hans");
  assert.equal(m["pt-br"].htmlLang, "pt-BR");
  assert.equal(m["pt-br"].ogLocale, "pt_BR");
  assert.equal(m.fil.htmlLang, "fil");
  const tags = ALL.map((l) => m[l].htmlLang);
  assert.equal(new Set(tags).size, 15, "every canonical tag is unique");
  for (const l of ALL) {
    assert.ok(m[l].label.trim() && m[l].ogLocale.includes("_"), l);
    assert.equal(/[\u{1F1E6}-\u{1F1FF}]/u.test(m[l].label), false, `${l}: a flag in the label`);
  }
});

test("Beta: Russian and the twelve new languages, not English or Arabic", () => {
  assert.deepEqual(
    ALL.filter((l) => L.LOCALE_META[l].beta),
    ALL.filter((l) => l !== "en" && l !== "ar"),
  );
  assert.equal(L.LOCALE_META.en.beta, false);
  assert.equal(L.LOCALE_META.ar.beta, false);
});

test("font group per language", () => {
  const groups = Object.fromEntries(ALL.map((l) => [l, L.LOCALE_META[l].script]));
  assert.deepEqual(groups, {
    en: "latin",
    ar: "arabic-ar",
    hi: "devanagari",
    ur: "arabic-ur",
    bn: "bengali",
    ml: "malayalam",
    fil: "latin",
    fa: "arabic-fa",
    ru: "cyrillic",
    "zh-hans": "han",
    fr: "latin",
    es: "latin",
    "pt-br": "latin",
    de: "latin",
    tr: "latin",
  });
});

test("prerendered: only en, ar, ru; the other twelve are on demand", () => {
  assert.deepEqual([...L.PRERENDERED_LOCALES], ["en", "ar", "ru"]);
  assert.deepEqual([...L.ASSET_LOCALES], NEW_TWELVE);
  for (const l of NEW_TWELVE) assert.ok(L.isAssetLocale(l));
  for (const l of ["en", "ar", "ru"]) assert.equal(L.isAssetLocale(l), false);
  assert.equal(L.copyLocale("hi"), "en");
  assert.equal(L.copyLocale("ar"), "ar");
  assert.equal(L.copyLocale(undefined), "en");
});

test("a generateStaticParams never lists the on-demand languages", () => {
  // The only file that names LOCALES beside a generateStaticParams filters the indexed ones.
  const allowed = new Set(["src/components/land/routes/facts-route.tsx"]);
  const offenders = [];
  const walk = (dir) => {
    for (const e of readdirSync(join(WEB, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.(tsx?|mjs)$/.test(e.name)) {
        const code = read(rel).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
        if (/generateStaticParams/.test(code) && /\bLOCALES\b/.test(code) && !allowed.has(rel))
          offenders.push(rel);
      }
    }
  };
  for (const d of ["src"]) walk(d);
  assert.deepEqual(offenders, []);
  const layout = read("src/app/[locale]/layout.tsx");
  assert.match(layout, /PRERENDERED_LOCALES\.map\(\(locale\) => \(\{ locale \}\)\)/);
  assert.match(layout, /export const dynamicParams = true;/);
  // The facts page's params are the prerendered three too.
  assert.match(read("src/components/land/routes/facts-route.tsx"), /PRERENDERED_LOCALES\.map/);
});

test("localePath: the new prefixes", () => {
  assert.equal(L.localePath("/pricing", "hi"), "/hi/pricing");
  assert.equal(L.localePath("/", "zh-hans"), "/zh-hans");
  assert.equal(L.localePath("/product/schedule", "pt-br"), "/pt-br/product/schedule");
  assert.equal(L.localePath("/?x=1", "de"), "/de?x=1");
  assert.equal(L.localePath("/#plans", "tr"), "/tr#plans");
  assert.equal(L.localePath("/pricing", "en"), "/pricing");
  // Static files, API routes, absolute URLs and already-prefixed paths pass through.
  assert.equal(L.localePath("/brand/logo.svg", "fr"), "/brand/logo.svg");
  assert.equal(L.localePath("/api/help", "fa"), "/api/help");
  assert.equal(L.localePath("https://x.test/a", "es"), "https://x.test/a");
  assert.equal(L.localePath("/hi/pricing", "hi"), "/hi/pricing");
});

test("stripLocale / localeOfPath / switchLocalePath across the new prefixes", () => {
  for (const l of ALL.filter((x) => x !== "en")) {
    assert.equal(L.stripLocale(`/${l}/pricing`), "/pricing", l);
    assert.equal(L.stripLocale(`/${l}`), "/", l);
    assert.equal(L.localeOfPath(`/${l}/pricing`), l, l);
    assert.equal(L.switchLocalePath(`/${l}/pricing`, "en"), "/pricing", l);
    assert.equal(L.switchLocalePath(`/${l}/pricing`, "zh-hans"), "/zh-hans/pricing", l);
  }
  assert.equal(L.localeOfPath("/pricing"), "en");
  assert.equal(L.localeOfPath("/en/pricing"), "en");
  // The server's internal /en form is stripped too.
  assert.equal(L.switchLocalePath("/en/pricing", "pt-br"), "/pt-br/pricing");
  assert.equal(L.switchLocalePath("/zh-hans/product/schedule", "de"), "/de/product/schedule");
  // An unknown first segment is a page, not a language.
  assert.equal(L.stripLocale("/pricing/add-ons"), "/pricing/add-ons");
  assert.equal(L.localeOfPath("/product/schedule"), "en");
});

test("intlTag: Latin digits in every language", () => {
  assert.equal(L.intlTag("bn"), "bn-u-nu-latn");
  assert.equal(L.intlTag("zh-hans"), "zh-Hans-u-nu-latn");
  assert.equal(new Intl.NumberFormat(L.intlTag("fa")).format(1234), "1,234");
  assert.equal(new Intl.NumberFormat(L.intlTag("ur")).format(2026), "2,026");
});

test("hreflang lists all fifteen languages by canonical tag, x-default is English", () => {
  const langs = languageAlternates("/pricing");
  assert.equal(Object.keys(langs).length, 16);
  for (const l of ALL)
    assert.equal(
      langs[L.LOCALE_META[l].htmlLang],
      `https://academorix.com${l === "en" ? "" : `/${l}`}/pricing`,
      l,
    );
  assert.equal(langs["x-default"], "https://academorix.com/pricing");
  const m = defineShareMeta({
    path: "/pricing",
    locale: "hi",
    title: "T",
    description: "D",
    alternates: true,
  });
  assert.equal(Object.keys(m.alternates.languages).length, 16);
  assert.match(m.alternates.canonical, /\/hi\/pricing$/);
  assert.equal(m.openGraph.locale, "hi_IN");
  assert.equal(m.openGraph.alternateLocale.length, 14);
  // A page's home has /hi as its own root.
  assert.equal(languageAlternates("/")["zh-Hans"], "https://academorix.com/zh-hans");
});

test("the sitemap lists the on-demand languages from the English entry, not one fetch each", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /for \(const locale of PRERENDERED_LOCALES\)/);
  assert.match(sitemap, /for \(const locale of ASSET_LOCALES\) entry\.docs\[locale\] = en;/);
  assert.match(sitemap, /indexableLocales\(e\.docs, LOCALES\)/);
});

test("next.config.mjs carries the same fifteen prefixes: rewrite, redirects, card redirects", async () => {
  const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
  const { beforeFiles } = await config.rewrites();
  const rewrite = beforeFiles.find((r) => r.source.startsWith("/:path("));
  for (const l of ALL) assert.ok(rewrite.source.includes(`${l}(?:/|$)`), `rewrite skips /${l}`);
  // The English-only rewrite really leaves a language's paths alone, and takes the others.
  const re = new RegExp(`^/${rewrite.source.slice("/:path".length)}$`);
  assert.ok(!re.test("/hi/pricing"), "/hi/pricing must not be rewritten to /en");
  assert.ok(!re.test("/zh-hans"), "/zh-hans must not be rewritten to /en");
  assert.ok(re.test("/pricing"));
  assert.ok(re.test("/design"), "a page that merely starts like a prefix is English");
  const redirects = await config.redirects();
  const has = (source, destination) =>
    redirects.some((r) => r.source === source && r.destination === destination);
  for (const l of NEW_TWELVE) {
    assert.ok(
      has(`/${l}/solutions/parents`, `/${l}/solutions/families`),
      `parents → families /${l}`,
    );
    assert.ok(has(`/${l}/product/money`, `/${l}/product/payments`), `product/money /${l}`);
    assert.ok(has(`/${l}/solutions/academy-groups`, `/${l}/enterprise`), `academy-groups /${l}`);
  }
  // The English /en prefix removal is untouched.
  assert.ok(has("/en", "/"));
  // The on-demand languages share the English Open Graph and Twitter cards.
  const card = redirects.filter((r) => r.source.startsWith("/:locale("));
  assert.ok(card.length >= 4);
  for (const r of card) {
    for (const l of NEW_TWELVE) assert.ok(r.source.includes(l), `${r.source} names ${l}`);
    assert.equal(
      /\bar\b|\bru\b/.test(r.source.match(/\(([^)]*)\)/)[1]),
      false,
      "ar and ru have their own cards",
    );
  }
});

test("scripts.css: a font stack and upright display type for every non-Latin language", () => {
  const css = read("src/styles/land/scripts.css");
  for (const l of ["hi", "bn", "ml", "zh-Hans", "ur", "fa"])
    assert.match(css, new RegExp(`:root:lang\\(${l}\\) \\{[^}]*--font-script:`), l);
  for (const family of [
    "Noto Sans Devanagari",
    "Noto Sans Bengali",
    "Noto Sans Malayalam",
    "Noto Sans SC",
    "Noto Sans Arabic",
    "Vazirmatn",
  ])
    assert.ok(css.includes(`"${family}"`), family);
  assert.match(css, /--ld-body-size: 17px/);
  assert.match(css, /--ld-body-size: 16px/);
  assert.match(css, /line-height: 1\.8/);
  assert.match(css, /line-height: 1\.7/);
  assert.match(css, /text-transform: none/);
  assert.match(read("src/styles/globals.css"), /@import "\.\/land\/scripts\.css";/);
});
