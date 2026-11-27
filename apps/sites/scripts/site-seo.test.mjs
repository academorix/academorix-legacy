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
  shareImage,
  siteIcon,
  siteOrigin,
  sitemapEntries,
} from "../lib/seo.ts";
import { withResponseHeaders } from "../security-headers.mjs";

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

test("staging sites <slug>-sites-staging.academorix.com are never indexed; production unchanged (ACA-2171)", () => {
  const host = "falcons-sites-staging.academorix.com";
  // The staging Worker (reached through the staging edge) runs as staging.
  const wrangler = read("wrangler.jsonc");
  const staging = wrangler.slice(
    wrangler.indexOf('"staging": {'),
    wrangler.indexOf('"staging-aws"'),
  );
  assert.match(staging, /"ACADEMORIX_APP_ENV":\s*"staging"/);
  assert.equal(indexableEnv("staging"), false);
  // robots.txt: `User-agent: *` / `Disallow: /`, no sitemap, even for a site that asks to be listed.
  const r = robotsFile({ primaryHost: host, noIndex: false, indexable: indexableEnv("staging") });
  assert.deepEqual(r.rules[0], { userAgent: "*", disallow: "/" });
  assert.equal(r.sitemap, undefined);
  assert.equal(
    r.rules.some((rule) => rule.allow),
    false,
  );
  // The route closes it without asking the API outside production.
  assert.match(
    read("app", "robots.ts"),
    /const found = indexable \? await currentSite\(\) : null;/,
  );
  // X-Robots-Tag: noindex on every answer: a page, robots.txt, a redirect from a retiring host, a 404.
  for (const res of [
    new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    new Response("User-Agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } }),
    new Response(null, { status: 308, headers: { location: `https://${host}/` } }),
    new Response("not found", { status: 404 }),
  ])
    assert.match(
      withResponseHeaders(res, "staging").headers.get("x-robots-tag") ?? "",
      /\bnoindex\b/,
    );
  // Production is unchanged: no header, and an open site is open.
  assert.equal(
    withResponseHeaders(new Response("ok"), "production").headers.get("x-robots-tag"),
    null,
  );
  const open = robotsFile({
    primaryHost: "falcons.academorix.site",
    noIndex: false,
    indexable: indexableEnv("production"),
  });
  assert.deepEqual(open.rules[0], { userAgent: "*", allow: "/" });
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

test("share image: the academy's image, else its logo, else the frame fallback (L7)", () => {
  const logo = "https://cdn.example/logo.png";
  assert.deepEqual(shareImage({ ogImage: "https://cdn.example/og.png", logo, origin: ORIGIN }), {
    url: "https://cdn.example/og.png",
    card: "summary_large_image",
    width: 1200,
    height: 630,
  });
  assert.deepEqual(shareImage({ ogImage: null, logo, origin: ORIGIN }), {
    url: logo,
    card: "summary",
  });
  assert.equal(
    shareImage({ ogImage: null, logo: null, origin: ORIGIN }).url,
    `${ORIGIN}${DEFAULT_SHARE_IMAGE}`,
  );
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
  assert.match(read("app", "[locale]", "layout.tsx"), /themeColor: brand/);
});

test("a host under an apex the sites left redirects to the same path on the primary host", () => {
  const found = { moved: true, primaryHost: "falcons.academorix.example" };
  const old = "falcons.sites.academorix.com";
  assert.equal(movedTo(found, old, "/"), "https://falcons.academorix.example");
  assert.equal(
    movedTo(found, old, "/ar/programs"),
    "https://falcons.academorix.example/ar/programs",
  );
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
