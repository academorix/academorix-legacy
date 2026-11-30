/**
 * Search and share rules of an academy site (SEO / GEO audit 2026-11-11): nothing outside
 * production is indexable (C2), one canonical host (C1), sitemap with lastmod and per-language
 * alternates (L5), x-default (L6), share image and card (L7), icon (L8), og:locale (L9), AI
 * crawlers follow the "don't index" switch (L12).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AI_CRAWLERS,
  DEFAULT_ICON,
  DEFAULT_SHARE_IMAGE,
  SHARE_PICTURE_WIDTH,
  googleVerificationFor,
  indexableEnv,
  languageAlternates,
  llmsTxt,
  movedTo,
  ogLocale,
  pageLocales,
  pageUrl,
  robotsFile,
  SHARE_CARD_PATH,
  clipText,
  classicShareImage,
  shareCardColors,
  shareCardText,
  shareCardUrl,
  shareImage,
  siteIcon,
  siteOpen,
  siteOrigin,
  sitemapEntries,
} from "../../src/functions/seo.function.ts";
import { withResponseHeaders } from "../../src/functions/security-headers.function.mjs";
import { render as renderShareFonts } from "../gen-share-fonts.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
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
    read("src", "src", "app", "robots.ts"),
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

test("share image: the academy's image, else the page's generated card (L7, SEO-T09)", () => {
  const generated = shareCardUrl({
    origin: ORIGIN,
    path: "/programs",
    locale: "ar",
    publishedAt: "2026-11-20T10:00:00.000Z",
  });
  assert.deepEqual(
    shareImage({ ogImage: "https://cdn.example/og.png", generated, origin: ORIGIN }),
    {
      url: "https://cdn.example/og.png",
      card: "summary_large_image",
      width: 1200,
      height: 630,
    },
  );
  assert.deepEqual(shareImage({ ogImage: null, generated }), {
    url: generated,
    card: "summary_large_image",
    width: 1200,
    height: 630,
  });
});

test("share image: the academy's own website picture wins, same-origin at 1600 (SEO-T10)", () => {
  const generated = shareCardUrl({ origin: ORIGIN, path: "/", locale: "en", publishedAt: null });
  const key = "img_0000000009";
  assert.equal(SHARE_PICTURE_WIDTH, 1600);
  // The picture beats the pasted address and the generated card; the card is the large one.
  assert.deepEqual(
    shareImage({
      ogImageKey: key,
      ogImage: "https://cdn.example/og.png",
      generated,
      origin: ORIGIN,
    }),
    { url: `${ORIGIN}/~img/${key}?w=1600`, card: "summary_large_image", width: 1200, height: 630 },
  );
  // A trailing slash on the origin never doubles up.
  assert.equal(
    shareImage({ ogImageKey: key, ogImage: null, generated, origin: `${ORIGIN}/` }).url,
    `${ORIGIN}/~img/${key}?w=1600`,
  );
  // Fallbacks: no key (the public site dropped a removed picture) -> the address -> the card.
  assert.equal(
    shareImage({
      ogImageKey: null,
      ogImage: "https://cdn.example/og.png",
      generated,
      origin: ORIGIN,
    }).url,
    "https://cdn.example/og.png",
  );
  assert.equal(
    shareImage({ ogImageKey: undefined, ogImage: null, generated, origin: ORIGIN }).url,
    generated,
  );
  // Never a coach's photo key, a malformed key or an address passed as a key.
  for (const bad of ["stf_0000000001", "img_x", "https://evil.example/x.png", "../etc"])
    assert.equal(
      shareImage({ ogImageKey: bad, ogImage: null, generated, origin: ORIGIN }).url,
      generated,
    );
});

test("share image of a classic site: no generated card, its document stays as it was (plan §11)", () => {
  const key = "img_0000000009";
  // Nothing set: the frame's fallback mark, the large card (what the classic snapshots carry).
  assert.deepEqual(classicShareImage({ ogImage: null, logo: null, origin: ORIGIN }), {
    url: `${ORIGIN}${DEFAULT_SHARE_IMAGE}`,
    card: "summary_large_image",
    width: 1200,
    height: 630,
  });
  // A logo: the small card, no size.
  assert.deepEqual(
    classicShareImage({
      ogImage: null,
      logo: "https://cdn.example/logo.png",
      origin: `${ORIGIN}/`,
    }),
    { url: "https://cdn.example/logo.png", card: "summary" },
  );
  // The academy's own picture or address still wins, as on a revamped site.
  const logo = "https://cdn.example/logo.png";
  assert.equal(
    classicShareImage({ ogImageKey: key, ogImage: null, logo, origin: ORIGIN }).url,
    `${ORIGIN}/~img/${key}?w=1600`,
  );
  assert.equal(
    classicShareImage({ ogImage: "https://cdn.example/og.png", logo, origin: ORIGIN }).url,
    "https://cdn.example/og.png",
  );
  // Never the generated card.
  assert.doesNotMatch(
    classicShareImage({ ogImage: null, logo: null, origin: ORIGIN }).url,
    new RegExp(SHARE_CARD_PATH.replace(".", "\\.")),
  );
  // The page asks for the card (and the alt) only when the site has a revamp document.
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /const image = found\.v2\s*\?\s*shareImage\(/);
  assert.match(page, /\.\.\.\(found\.v2 \? \{ alt: found\.academy\.name \} : \{\}\)/);
});

test("one switch closes search engines, AI crawlers and llms.txt together", () => {
  assert.equal(siteOpen({ primaryHost: PRIMARY, noIndex: false, indexable: true }), true);
  assert.equal(siteOpen({ primaryHost: null, noIndex: false, indexable: true }), false);
  assert.equal(siteOpen({ primaryHost: PRIMARY, noIndex: true, indexable: true }), false);
  assert.equal(siteOpen({ primaryHost: PRIMARY, noIndex: false, indexable: false }), false);
  // robots.txt is open exactly when the switch is.
  for (const primaryHost of [PRIMARY, null])
    for (const noIndex of [false, true])
      for (const indexable of [false, true]) {
        const o = { primaryHost, noIndex, indexable };
        assert.equal(robotsFile(o).sitemap !== undefined, siteOpen(o), JSON.stringify(o));
      }
});

const CONTACT_PAGE = {
  path: "/contact",
  title: { en: "Contact us" },
  sections: [{ kind: "contact", email: "private@falcons.example", phone: "+971 4 000 0000" }],
};
const llmsSite = (seo = { description: { en: "Football for ages 5 to 16." } }) => ({
  ...site(seo),
  pages: [{ ...HOME, title: { en: "Falcons", ar: "الصقور" } }, PROGRAMS, CONTACT_PAGE, HIDDEN],
});
const V2 = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  seo: {},
  pages: [
    { path: "/", sections: [{ id: "b1", kind: "branches" }] },
    { path: "/programmes", sections: [{ id: "p1", kind: "programmes" }] },
  ],
};
const LIVE = {
  timeZone: "Asia/Dubai",
  sections: [
    {
      sectionId: "b1",
      kind: "branches",
      items: [
        {
          key: "brAAAA",
          label: { en: "Al Wasl [North]" },
          address: { en: "12 Al Wasl Road, Dubai" },
          description: null,
          place: null,
          sports: ["football"],
          location: { lat: 25.2, lng: 55.3 },
        },
      ],
    },
    {
      sectionId: "p1",
      kind: "programmes",
      items: [
        {
          key: "pgBBBB",
          label: { en: "Under 12s" },
          description: { en: "Weekly football training." },
          place: null,
          address: null,
          minAge: 10,
          maxAge: 12,
          sports: ["football", "track_and_field"],
          fee: { amountMinor: 150000, currency: "AED", cadence: "monthly" },
        },
      ],
    },
  ],
};
const llms = (over = {}) =>
  llmsTxt({
    name: "Falcons FC",
    site: llmsSite(),
    primaryHost: PRIMARY,
    indexable: true,
    v2: V2,
    live: LIVE,
    ...over,
  });

test("llms.txt leaves out a sport key the registry doesn't know, as the page and JSON-LD do", () => {
  const known = new Set(["football", "track_and_field"]);
  const withUnknown = {
    ...LIVE,
    sections: LIVE.sections.map((section) => ({
      ...section,
      items: section.items.map((item) =>
        item.sports ? { ...item, sports: [...item.sports, "curling"] } : item,
      ),
    })),
  };
  const out = llms({ live: withUnknown, knows: (k) => known.has(k) });
  assert.doesNotMatch(out, /curling/);
  assert.match(out, /## Sports\n- football\n- track and field\n/);
  assert.match(out, /; sports: football\n/);
  // Without the filter the key would show: the route must pass the registry's own check.
  assert.match(llms({ live: withUnknown }), /curling/);
  const route = read("src", "src", "app", "llms.txt", "route.ts");
  assert.match(
    route,
    /import \{ isRegistrySport \} from "@\/src\/functions\/registry-sport\.function";/,
  );
  assert.match(route, /knows: isRegistrySport,/);
});

test("llms.txt is closed by the same switch as robots.txt (A10)", () => {
  assert.equal(llms({ indexable: false }), null);
  assert.equal(llms({ primaryHost: null }), null);
  assert.equal(llms({ site: llmsSite({ noIndex: true }) }), null);
  assert.equal(typeof llms(), "string");
});

test("llms.txt carries the academy's public facts, on its primary host (A10)", () => {
  const out = llms();
  assert.match(out, /^# Falcons FC\n\n> Football for ages 5 to 16\.\n/);
  assert.match(out, new RegExp(`Official website: ${ORIGIN}\\n`));
  assert.match(
    out,
    /## Languages\n- en: https:\/\/www\.falcons\.example\n- ar: https:\/\/www\.falcons\.example\/ar\n/,
  );
  assert.match(out, /## Sports\n- football\n- track and field\n/);
  assert.match(
    out,
    /- \[Al Wasl North\]\(https:\/\/www\.falcons\.example\/branches\/brAAAA\): 12 Al Wasl Road, Dubai; sports: football\n/,
  );
  assert.match(
    out,
    /- \[Under 12s\]\(https:\/\/www\.falcons\.example\/programmes\/pgBBBB\): ages 10 to 12; Weekly football training\.\n/,
  );
  // Public pages and the contact page by link; a page marked "don't index" is left out.
  assert.match(out, /## Pages\n- \[Falcons\]\(https:\/\/www\.falcons\.example\)\n/);
  assert.match(out, /## Contact\n- \[Contact us\]\(https:\/\/www\.falcons\.example\/contact\)\n/);
  assert.equal(out.includes("/draft"), false);
  assert.ok(out.endsWith("\n"));
});

test("llms.txt names no person and publishes no phone, email or price (A10)", () => {
  const out = llms();
  for (const secret of ["private@falcons.example", "+971", "150000", "1500", "AED"])
    assert.equal(out.includes(secret), false, secret);
  // Generated pages switched off: the items stay, without a link to a page that doesn't exist.
  const off = llms({ v2: { ...V2, generated: { branch: false, programme: false } } });
  assert.match(off, /- Al Wasl North: 12 Al Wasl Road/);
  assert.equal(off.includes("/branches/"), false);
  // A classic site (no live data) still gets its name, pages and contact link.
  const classic = llms({ v2: null, live: null });
  assert.match(classic, /## Pages/);
  assert.equal(classic.includes("## Branches"), false);
});

test("the llms.txt route asks for the site by host, like robots.txt", () => {
  const src = read("src", "src", "app", "llms.txt", "route.ts");
  assert.match(src, /currentSite\(\)/);
  assert.equal(/requestHost|searchParams|cookies\(/.test(src), false);
  assert.match(src, /siteOpen\(/);
});

test("the generated card is the only user of next/og, so the wasm weight has one owner (A2)", () => {
  const users = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".next", ".open-next", ".git"].includes(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(tsx?|mjs|jsx?)$/.test(entry.name) && !path.endsWith(".test.mjs")) {
        if (/next\/og|ImageResponse/.test(readFileSync(path, "utf8"))) users.push(path);
      }
    }
  };
  for (const dir of ["src"]) walk(join(SITES, dir));
  const rel = users.map((p) => p.slice(SITES.length + 1));
  assert.ok(rel.length > 0);
  for (const p of rel) assert.ok(p.startsWith(join("src", "app", "share-image.png")), p);
  // A card that can't be drawn answers the frame's own PNG, never a 500 or an SVG.
  const route = read("src", "src", "app", "share-image.png", "route.tsx");
  assert.match(route, /catch \{[\s\S]*Response\.redirect\([\s\S]*DEFAULT_SHARE_IMAGE/);
  assert.equal(/image\/svg/.test(route), false, "crawlers do not read an SVG og:image");
  assert.ok(existsSync(join(SITES, "public", DEFAULT_SHARE_IMAGE)));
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
  assert.ok(existsSync(join(SITES, "src", "app", SHARE_CARD_PATH.slice(1), "route.tsx")));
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
  const card = read("src", "src", "app", "share-image.png", "card.tsx");
  const route = read("src", "src", "app", "share-image.png", "route.tsx");
  // The logo is fetched by the route as a checked https address, redirects not followed.
  assert.match(route, /httpsUrl\(found\.academy\.logoUrl\)/);
  assert.match(route, /redirect: "manual"/);
  // The host decides the academy; the route never reads a cookie or a visitor.
  assert.equal(/cookies\(|requestHost/.test(route), false);
  // The only picture on the card is the logo.
  assert.equal((card.match(/<img/g) ?? []).length, 1);
  // The embedded fonts match the generator (rerun scripts/gen-share-fonts.mjs after a change).
  assert.equal(
    read("src", "src", "app", "share-image.png", "fonts.embedded.ts"),
    renderShareFonts(),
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
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  const robots = read("src", "src", "app", "robots.ts");
  const sitemap = read("src", "src", "app", "sitemap.ts");
  for (const [name, src] of Object.entries({ page, robots, sitemap })) {
    // The page asks for the request host only to leave a moved host (movedTo); it builds no URL from it.
    if (name !== "page")
      assert.equal(/requestHost/.test(src), false, `${name} builds no URL from the request host`);
    assert.match(src, /siteIndexable\(\)/, `${name} honours the environment`);
    assert.match(src, /primaryHost/, `${name} uses the primary host`);
  }
  assert.match(page, /seo\.noIndex \|\| !siteIndexable\(\)/);
  assert.match(page, /twitter:/);
  // The academy's Search Console code reaches the head only through `googleVerificationFor`: the
  // primary host of an open site, the domain's strict reader (SEO-T11).
  assert.match(page, /googleVerificationFor\(\{/);
  assert.match(page, /verification: \{ google: googleCode \}/);
  assert.match(read("src", "src", "app", "[locale]", "layout.tsx"), /themeColor: brand/);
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
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /if \(target\) permanentRedirect\(target\)/);
});

test("nothing personal reaches search: the SEO helpers read only the published document", () => {
  const src = read("src", "functions", "seo.function.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.equal(/athlete|guardian|roster|child|token/i.test(src), false);
});

test("Google Search Console verification: the primary host of an open site only (SEO-T11)", () => {
  const CODE = "abcDEF123_-xyz0987654321";
  const open = (seo, over = {}) =>
    googleVerificationFor({
      site: { seo },
      host: PRIMARY,
      primaryHost: PRIMARY,
      indexable: true,
      ...over,
    });
  assert.equal(open({ googleVerification: CODE }), CODE);
  // The host check ignores case, but any other host (the free slug address of a site with its own
  // domain, a custom-domain alias, an unknown host) draws nothing.
  assert.equal(open({ googleVerification: CODE }, { host: PRIMARY.toUpperCase() }), CODE);
  assert.equal(
    open({ googleVerification: CODE }, { host: "falcons.sites.academorix.example" }),
    null,
  );
  assert.equal(open({ googleVerification: CODE }, { host: null }), null);
  assert.equal(open({ googleVerification: CODE }, { primaryHost: null }), null);
  // The robots switch decides: a closed site and a non-production deployment draw nothing.
  assert.equal(open({ googleVerification: CODE, noIndex: true }), null);
  assert.equal(open({ googleVerification: CODE }, { indexable: false }), null);
  // Nothing set, or a value that is not a code (a stored tag, markup, too short): nothing.
  assert.equal(open({}), null);
  assert.equal(open({ googleVerification: "" }), null);
  assert.equal(open({ googleVerification: null }), null);
  assert.equal(open({ googleVerification: "short" }), null);
  assert.equal(open({ googleVerification: `"><script>${CODE}` }), null);
  assert.equal(
    open({ googleVerification: `<meta name="google-site-verification" content="${CODE}">` }),
    null,
  );
  // The page hands it to Next's `verification.google`, which draws the meta tag.
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /verification: \{ google: googleCode \}/);
});
