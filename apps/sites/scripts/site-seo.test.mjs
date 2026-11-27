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
  GENERATED_SHARE_IMAGE,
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
  shareCard,
  shareImage,
  siteIcon,
  siteOpen,
  siteOrigin,
  sitemapEntries,
} from "../lib/seo.ts";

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

test("share image: the academy's image, else its logo, else its generated card (L7, A2)", () => {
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
    `${ORIGIN}${GENERATED_SHARE_IMAGE}`,
  );
  assert.equal(
    shareImage({ ogImage: null, logo: null, origin: ORIGIN }).card,
    "summary_large_image",
  );
  // The card's address has a dot, so the catch-all page rewrite leaves it to its own route.
  assert.match(GENERATED_SHARE_IMAGE, /\./);
  assert.ok(existsSync(join(SITES, "app", "og.png", "route.tsx")));
});

test("share image: the academy's own website picture wins, same-origin at 1600 (SEO-T10)", () => {
  const logo = "https://cdn.example/logo.png";
  const key = "img_0000000009";
  assert.equal(SHARE_PICTURE_WIDTH, 1600);
  // The picture beats the pasted address and the logo; the card is the large one.
  assert.deepEqual(
    shareImage({ ogImageKey: key, ogImage: "https://cdn.example/og.png", logo, origin: ORIGIN }),
    { url: `${ORIGIN}/~img/${key}?w=1600`, card: "summary_large_image", width: 1200, height: 630 },
  );
  // A trailing slash on the origin never doubles up.
  assert.equal(
    shareImage({ ogImageKey: key, ogImage: null, logo: null, origin: `${ORIGIN}/` }).url,
    `${ORIGIN}/~img/${key}?w=1600`,
  );
  // Fallbacks: no key (the public site dropped a removed picture) -> the address -> the logo -> the card.
  assert.equal(
    shareImage({ ogImageKey: null, ogImage: "https://cdn.example/og.png", logo, origin: ORIGIN })
      .url,
    "https://cdn.example/og.png",
  );
  assert.equal(shareImage({ ogImage: null, logo, origin: ORIGIN }).url, logo);
  assert.equal(
    shareImage({ ogImageKey: undefined, ogImage: null, logo: null, origin: ORIGIN }).url,
    `${ORIGIN}${GENERATED_SHARE_IMAGE}`,
  );
  // Never a coach's photo key, a malformed key or an address passed as a key.
  for (const bad of ["stf_0000000001", "img_x", "https://evil.example/x.png", "../etc"])
    assert.equal(
      shareImage({ ogImageKey: bad, ogImage: null, logo: null, origin: ORIGIN }).url,
      `${ORIGIN}${GENERATED_SHARE_IMAGE}`,
    );
});

test("share card: the name on the brand colour, readable, Latin names only (A2)", () => {
  const dark = shareCard({ name: "  Falcons   FC ", host: PRIMARY, brand: "#1b2a6b" });
  assert.equal(dark.title, "Falcons FC");
  assert.equal(dark.subtitle, PRIMARY);
  assert.equal(dark.background, "#1b2a6b");
  assert.equal(dark.foreground, "#ffffff");
  const pale = shareCard({ name: "Falcons FC", host: PRIMARY, brand: "#f5e663" });
  assert.notEqual(pale.foreground, "#ffffff");
  // No colour (or a bad one): the card's own ground, never an unchecked value.
  for (const brand of [null, "red; background:url(x)"])
    assert.equal(shareCard({ name: "Falcons FC", host: PRIMARY, brand }).background, "#1b1d18");
  // The card's font draws Latin script: another script is replaced by the address, not boxes.
  const arabic = shareCard({ name: "أكاديمية الصقور", host: PRIMARY, brand: "#1b2a6b" });
  assert.equal(arabic.title, PRIMARY);
  assert.equal(arabic.subtitle, "");
  assert.ok(
    shareCard({ name: "A".repeat(80), host: PRIMARY, brand: null }).titleSize <
      shareCard({ name: "Falcons", host: PRIMARY, brand: null }).titleSize,
  );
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

test("the llms.txt and share card routes ask for the site by host, like robots.txt", () => {
  for (const file of [
    ["app", "llms.txt", "route.ts"],
    ["app", "og.png", "route.tsx"],
  ]) {
    const src = read(...file);
    assert.match(src, /currentSite\(\)/);
    assert.equal(/requestHost|searchParams|cookies\(/.test(src), false, file.join("/"));
  }
  assert.match(read("app", "llms.txt", "route.ts"), /siteOpen\(/);
});

test("the share card route degrades to the frame's PNG, never a 500 or an SVG (A2)", () => {
  // `next/og` is unverified on the Worker (wasm + font size, not covered by check-worker-entry):
  // the module is loaded, the card drawn and read to the end inside one try, and any failure is
  // a redirect to the shipped PNG, so the og:image URL always answers an image crawlers read.
  const src = read("app", "og.png", "route.tsx");
  assert.match(src, /await import\("next\/og"\)/);
  assert.equal(/^import .* from "next\/og"/m.test(src), false, "next/og is imported lazily");
  assert.match(src, /await image\.arrayBuffer\(\)/);
  assert.match(src, /catch \{[\s\S]*status: 302[\s\S]*Location: DEFAULT_SHARE_IMAGE/);
  assert.match(src, /"Content-Type": "image\/png"/);
  assert.equal(/image\/svg/.test(src), false, "crawlers do not read an SVG og:image");
  assert.ok(existsSync(join(SITES, "public", DEFAULT_SHARE_IMAGE)));
});

test("the share card route is the only user of next/og, so the wasm weight has one owner (A2)", () => {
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
  for (const dir of ["app", "lib", "components"]) walk(join(SITES, dir));
  assert.deepEqual(
    users.map((p) => p.slice(SITES.length + 1)),
    [join("app", "og.png", "route.tsx")],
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
  const page = read("app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /verification: \{ google: googleCode \}/);
});
