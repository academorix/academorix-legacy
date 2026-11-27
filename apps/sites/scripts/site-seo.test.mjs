/**
 * Search and share rules of an academy site (SEO / GEO audit 2026-11-11): nothing outside
 * production is indexable (C2), one canonical host (C1), sitemap with lastmod and per-language
 * alternates (L5), x-default (L6), share image and card (L7), icon (L8), og:locale (L9), AI
 * crawlers follow the "don't index" switch (L12).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AI_CRAWLERS,
  DEFAULT_ICON,
  DEFAULT_SHARE_IMAGE,
  indexableEnv,
  languageAlternates,
  movedTo,
  ogLocale,
  pageLocales,
  pageUrl,
  robotsFile,
  SHARE_CARD_PATH,
  clipText,
  shareCardColors,
  shareCardText,
  shareCardUrl,
  shareImage,
  siteIcon,
  siteOrigin,
  sitemapEntries,
} from "../lib/seo.ts";
import { render as renderShareFonts } from "./gen-share-fonts.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

const PRIMARY = "www.falcons.example";
const ORIGIN = `https://${PRIMARY}`;
const HOME = { path: "/", title: { en: "Falcons", ar: "الصقور" }, sections: [] };
const PROGRAMS = { path: "/programs", title: { en: "Programs" }, sections: [] };
const HIDDEN = { path: "/draft", title: { en: "Draft" }, sections: [], seo: { noIndex: true } };
const site = (seo = {}) => ({
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [HOME, PROGRAMS, HIDDEN],
  seo,
});

test("only production is indexable (C2)", () => {
  assert.equal(indexableEnv("production"), true);
  assert.equal(indexableEnv(" Prod "), true);
  for (const env of ["staging", "development", "preview", "", undefined])
    assert.equal(indexableEnv(env), false, String(env));
});

test("robots.txt is closed outside production, for an unknown host and a noindex site", () => {
  const closed = [
    robotsFile({ primaryHost: PRIMARY, noIndex: false, indexable: false }),
    robotsFile({ primaryHost: null, noIndex: false, indexable: true }),
    robotsFile({ primaryHost: PRIMARY, noIndex: true, indexable: true }),
  ];
  for (const r of closed) {
    assert.equal(r.sitemap, undefined);
    assert.deepEqual(r.rules[0], { userAgent: "*", disallow: "/" });
    // AI crawlers follow the same switch: named, and blocked.
    assert.deepEqual(r.rules[1], { userAgent: [...AI_CRAWLERS], disallow: "/" });
    assert.equal(
      r.rules.some((rule) => rule.allow),
      false,
    );
  }
});

test("an open production site allows search and AI crawlers and lists the primary sitemap", () => {
  const r = robotsFile({ primaryHost: PRIMARY, noIndex: false, indexable: true });
  assert.deepEqual(r.rules, [
    { userAgent: "*", allow: "/" },
    { userAgent: [...AI_CRAWLERS], allow: "/" },
  ]);
  assert.equal(r.sitemap, `${ORIGIN}/sitemap.xml`);
  for (const bot of [
    "GPTBot",
    "OAI-SearchBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Claude-User",
    "Claude-SearchBot",
    "PerplexityBot",
    "Perplexity-User",
    "Google-Extended",
    "Applebot-Extended",
    "Bingbot",
    "CCBot",
  ])
    assert.ok(AI_CRAWLERS.includes(bot), bot);
});

test("every URL is on the primary host (C1), the home page without a slash", () => {
  assert.equal(siteOrigin(PRIMARY), ORIGIN);
  assert.equal(pageUrl(ORIGIN, "/", "en", "en"), ORIGIN);
  assert.equal(pageUrl(ORIGIN, "/", "ar", "en"), `${ORIGIN}/ar`);
  assert.equal(pageUrl(ORIGIN, "/programs", "ar", "en"), `${ORIGIN}/ar/programs`);
  assert.equal(pageUrl(ORIGIN, "/programs", "ar", "ar"), `${ORIGIN}/programs`);
});

test("hreflang lists the languages a page exists in, plus x-default (L6)", () => {
  assert.deepEqual(pageLocales(HOME, "en"), ["en", "ar"]);
  assert.deepEqual(pageLocales(PROGRAMS, "en"), ["en"]);
  assert.deepEqual(languageAlternates(ORIGIN, HOME, "en"), {
    en: ORIGIN,
    ar: `${ORIGIN}/ar`,
    "x-default": ORIGIN,
  });
  // An Arabic-first site: x-default is the unprefixed (Arabic) URL.
  assert.deepEqual(languageAlternates(ORIGIN, HOME, "ar"), {
    en: `${ORIGIN}/en`,
    ar: ORIGIN,
    "x-default": ORIGIN,
  });
});

test("sitemap: one entry per language, lastmod, alternates incl. itself and x-default (L5)", () => {
  const publishedAt = "2026-11-01T09:00:00.000Z";
  const entries = sitemapEntries({
    site: site(),
    primaryHost: PRIMARY,
    publishedAt,
    indexable: true,
  });
  assert.deepEqual(
    entries.map((e) => e.url),
    [ORIGIN, `${ORIGIN}/ar`, `${ORIGIN}/programs`],
  );
  for (const e of entries) {
    assert.equal(e.lastModified, publishedAt);
    assert.ok(e.url.startsWith(ORIGIN), "primary host only");
    assert.ok(Object.values(e.alternates.languages).includes(e.url), "lists itself");
    assert.ok(e.alternates.languages["x-default"]);
  }
  // A page marked "don't index" is never listed.
  assert.equal(
    entries.some((e) => e.url.includes("/draft")),
    false,
  );
  // No publish time known: no lastmod rather than "now".
  const undated = sitemapEntries({
    site: site(),
    primaryHost: PRIMARY,
    publishedAt: null,
    indexable: true,
  });
  assert.equal("lastModified" in undated[0], false);
});

test("sitemap is empty outside production and for a noindex site", () => {
  const base = { primaryHost: PRIMARY, publishedAt: null };
  assert.deepEqual(sitemapEntries({ ...base, site: site(), indexable: false }), []);
  assert.deepEqual(sitemapEntries({ ...base, site: site({ noIndex: true }), indexable: true }), []);
});

test("og:locale is language_COUNTRY from the academy's country (L9)", () => {
  assert.equal(ogLocale("en", "AE"), "en_AE");
  assert.equal(ogLocale("ar", "sa"), "ar_SA");
  assert.equal(ogLocale("ru", null), "ru_RU");
  assert.equal(ogLocale("en", "not a country"), "en_AE");
});

test("share image: the academy's image, else the page's generated card (L7, SEO-T09)", () => {
  const generated = shareCardUrl({
    origin: ORIGIN,
    path: "/programs",
    locale: "ar",
    publishedAt: "2026-11-20T10:00:00.000Z",
  });
  assert.deepEqual(shareImage({ ogImage: "https://cdn.example/og.png", generated }), {
    url: "https://cdn.example/og.png",
    card: "summary_large_image",
    width: 1200,
    height: 630,
  });
  assert.deepEqual(shareImage({ ogImage: null, generated }), {
    url: generated,
    card: "summary_large_image",
    width: 1200,
    height: 630,
  });
});

test("generated card: on the primary host, per page and language, new address per publish", () => {
  const at = (publishedAt) =>
    new URL(shareCardUrl({ origin: ORIGIN, path: "/programs", locale: "ar", publishedAt }));
  const u = at("2026-11-20T10:00:00.000Z");
  assert.equal(u.origin, ORIGIN);
  assert.equal(u.pathname, SHARE_CARD_PATH);
  assert.equal(u.searchParams.get("p"), "/programs");
  assert.equal(u.searchParams.get("l"), "ar");
  assert.notEqual(u.searchParams.get("v"), at("2026-11-21T10:00:00.000Z").searchParams.get("v"));
  assert.equal(at(null).searchParams.has("v"), false);
  assert.equal(at("not a date").searchParams.has("v"), false);
  // The dot keeps the card out of the page rewrite (next.config takes dotless paths only).
  assert.ok(SHARE_CARD_PATH.includes("."));
  assert.ok(existsSync(join(SITES, "app", SHARE_CARD_PATH.slice(1), "route.tsx")));
});

test("generated card text: name, the page title off the home page, nothing undrawable", () => {
  assert.deepEqual(shareCardText({ name: "Falcons FC", pageTitle: "Falcons FC", home: true }), {
    name: "Falcons FC",
    title: null,
  });
  assert.deepEqual(shareCardText({ name: "Falcons FC", pageTitle: "Programs", home: false }), {
    name: "Falcons FC",
    title: "Programs",
  });
  // The same words twice are said once.
  assert.equal(shareCardText({ name: "Falcons", pageTitle: "Falcons", home: false }).title, null);
  // Arabic and Cyrillic have faces; emoji are dropped; a script without a face is left out.
  assert.equal(shareCardText({ name: "الصقور", pageTitle: "", home: true }).name, "الصقور");
  assert.equal(shareCardText({ name: "Соколы ⚽", pageTitle: "", home: true }).name, "Соколы");
  assert.equal(shareCardText({ name: "猎鹰", pageTitle: "", home: true }).name, null);
  assert.equal(clipText("one two three four five", 12), "one two…");
  assert.ok(shareCardText({ name: "x ".repeat(80), pageTitle: "", home: true }).name.length <= 60);
});

test("generated card colours: the brand ground with readable text, a neutral ground otherwise", () => {
  assert.deepEqual(shareCardColors("#ffeb3b"), { ground: "#ffeb3b", ink: "#14161a" });
  assert.deepEqual(shareCardColors("#0b3d91"), { ground: "#0b3d91", ink: "#ffffff" });
  assert.deepEqual(shareCardColors(null), { ground: "#14161a", ink: "#ffffff" });
  assert.deepEqual(shareCardColors("not a colour"), shareCardColors(null));
});

test("generated card: text and the academy's logo only, fonts embedded and current", () => {
  const card = read("app", "share-image.png", "card.tsx");
  const route = read("app", "share-image.png", "route.tsx");
  // The logo is fetched by the route as a checked https address, redirects not followed.
  assert.match(route, /httpsUrl\(found\.academy\.logoUrl\)/);
  assert.match(route, /redirect: "manual"/);
  // The host decides the academy; the route never reads a cookie or a visitor.
  assert.equal(/cookies\(|requestHost/.test(route), false);
  // The only picture on the card is the logo.
  assert.equal((card.match(/<img/g) ?? []).length, 1);
  // The embedded fonts match the generator (rerun scripts/gen-share-fonts.mjs after a change).
  assert.equal(read("app", "share-image.png", "fonts.embedded.ts"), renderShareFonts());
});

test("icon: favicon, else logo, else the neutral default; both fallbacks ship (L8)", () => {
  assert.equal(
    siteIcon("https://cdn.example/f.ico", "https://cdn.example/l.png"),
    "https://cdn.example/f.ico",
  );
  assert.equal(siteIcon(null, "https://cdn.example/l.png"), "https://cdn.example/l.png");
  assert.equal(siteIcon(null, null), DEFAULT_ICON);
  assert.ok(existsSync(join(SITES, "public", DEFAULT_ICON)));
  assert.ok(existsSync(join(SITES, "public", DEFAULT_SHARE_IMAGE)));
});

test("routes use the primary host and the environment, never the request host", () => {
  const page = read("app", "[locale]", "[[...path]]", "page.tsx");
  const robots = read("app", "robots.ts");
  const sitemap = read("app", "sitemap.ts");
  for (const [name, src] of Object.entries({ page, robots, sitemap })) {
    // The page asks for the request host only to leave a moved host (movedTo); it builds no URL from it.
    if (name !== "page")
      assert.equal(/requestHost/.test(src), false, `${name} builds no URL from the request host`);
    assert.match(src, /siteIndexable\(\)/, `${name} honours the environment`);
    assert.match(src, /primaryHost/, `${name} uses the primary host`);
  }
  assert.match(page, /seo\.noIndex \|\| !siteIndexable\(\)/);
  assert.match(page, /twitter:/);
  // The academy's Search Console code reaches the head only through the domain's reader (SEO-T11).
  assert.match(page, /verification: verification\(found\)/);
  assert.match(page, /searchConsoleToken\(found\.site\.seo\.googleVerification\)/);
  assert.match(read("app", "[locale]", "layout.tsx"), /themeColor: brand/);
});

test("a host under an apex the sites left redirects to the same path on the primary host", () => {
  // The production move of ACA-2095: the interim host answers with the academorix.site host.
  const found = { moved: true, primaryHost: "falcons.academorix.site" };
  const old = "falcons.sites.academorix.com";
  assert.equal(movedTo(found, old, "/"), "https://falcons.academorix.site");
  assert.equal(movedTo(found, old, "/ar/programs"), "https://falcons.academorix.site/ar/programs");
  // Not moved, an unknown host, or already the primary host: no redirect (never a loop).
  assert.equal(movedTo({ ...found, moved: false }, old, "/"), null);
  assert.equal(movedTo(found, null, "/"), null);
  assert.equal(movedTo(found, found.primaryHost, "/"), null);
  const page = read("app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /if \(target\) permanentRedirect\(target\)/);
});

test("nothing personal reaches search: the SEO helpers read only the published document", () => {
  const src = read("lib", "seo.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.equal(/athlete|guardian|roster|child|token/i.test(src), false);
});
