/**
 * The redesigned academy site (plan sites-builder-2026-11-12, Stage 1): the pure view helpers
 * (src/functions/v2-view.function.ts) and source guards on the v2 components — server components only, content as
 * text, academy-typed outbound links marked, live data never cached, the classic path untouched.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

import { V3_STYLESHEET_GZIP_BUDGET } from "../budgets.mjs";

import { build as buildCss, pruneGroups, selectors, tightDecl, unphone } from "../build-css.mjs";

import {
  agesLine,
  anchorHref,
  anchorId,
  classicShell,
  dateBlock,
  daysLine,
  directionsUrl,
  faqLd,
  liveItems,
  notFoundLanguages,
  OUTBOUND_REL,
  placesLd,
  radiusStep,
  scheduleTable,
  sportNames,
  tx,
  weekOrder,
  whenLine,
  wherePage,
} from "../../src/functions/v2-view.function.ts";
import {
  contrast,
  darkFill,
  lightFill,
  parseColor,
  toHex,
  V2_DARK_GROUNDS,
  V2_INK,
} from "../../src/functions/color.function.ts";
import { normalizeDocument, oneChunkTag } from "../classic-snapshot.mjs";
import { classicLabels } from "../../src/functions/words.function.ts";

import { W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
/** The revamp's stylesheet sources, in the build's order. */
const sourceCss = () =>
  readdirSync(join(SITES, "src", "styles", "v3"))
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => read("src", "styles", "v3", f));

test("text falls back to the default language, then any", () => {
  assert.equal(tx({ en: "Hi", ar: "مرحبا" }, "ar", "en"), "مرحبا");
  assert.equal(tx({ en: "Hi" }, "ru", "en"), "Hi");
  assert.equal(tx({ ar: "مرحبا" }, "ru", "en"), "مرحبا");
  assert.equal(tx(undefined, "en", "en"), "");
});

test("anchors are prefixed so content never names a frame element", () => {
  assert.equal(anchorId("trials"), "s-trials");
  assert.equal(anchorId("Bad Id"), undefined);
  assert.equal(anchorId(null), undefined);
  assert.equal(anchorHref("/#trials"), "/#s-trials");
  assert.equal(anchorHref("/ar/#trials"), "/ar/#s-trials");
  assert.equal(anchorHref("https://x.example/#a"), "https://x.example/#a");
});

test("ages, days and the week order", () => {
  const words = { ages: "Ages {min} to {max}", agesTo: "", agesUpTo: "Up to age {max}" };
  assert.equal(agesLine(8, 10, words), "Ages 8 to 10");
  assert.equal(agesLine(null, 10, words), "Up to age 10");
  assert.equal(agesLine(null, null, words), "");
  assert.deepEqual(weekOrder("sat"), [6, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(weekOrder(undefined), [0, 1, 2, 3, 4, 5, 6]);
  assert.match(
    daysLine(
      [
        { weekday: 0, start: "16:00", end: "17:00" },
        { weekday: 2, start: "16:00", end: "17:00" },
      ],
      "en",
    ),
    /Sun.*Tue · 16:00$/,
  );
});

test("the schedule table: only days with training, rest elsewhere, the academy's order", () => {
  const items = [
    { key: "a", label: { en: "Minis" }, slots: [{ weekday: 0, start: "16:00", end: "17:00" }] },
    { key: "b", label: { en: "Juniors" }, slots: [{ weekday: 6, start: "09:00", end: "10:30" }] },
  ];
  const t = scheduleTable(items, "en", "en", "sat");
  assert.deepEqual(t.days, [6, 0]);
  assert.equal(t.rows[0].label, "Minis");
  assert.equal(t.rows[0].cells[0], null);
  assert.equal(t.rows[0].cells[1][0], "16:00 to 17:00");
});

test("the schedule table leaves out groups with no weekly time; none left means no rows", () => {
  const items = [
    { key: "a", label: { en: "Minis" }, slots: [{ weekday: 0, start: "16:00", end: "17:00" }] },
    { key: "b", label: { en: "Juniors" }, slots: [] },
  ];
  assert.deepEqual(
    scheduleTable(items, "en", "en", "sun").rows.map((r) => r.label),
    ["Minis"],
  );
  assert.deepEqual(scheduleTable([items[1]], "en", "en", "sun"), { days: [], rows: [] });
});

test("trial dates read the wall time as written, in every language", () => {
  assert.deepEqual(dateBlock("2026-11-21T09:00", "en"), { month: "Nov", day: "21" });
  // 24-hour in every language, with the span in words (the boards: "09:00 to 10:00").
  assert.equal(whenLine("2026-11-21T09:00", "2026-11-21T10:00", "en"), "Saturday, 09:00 to 10:00");
  assert.match(whenLine("2026-11-21T09:00", "2026-11-21T10:00", "ar"), /، من 09:00 إلى 10:00$/);
  assert.match(whenLine("2026-11-21T09:00", "2026-11-21T10:00", "ru"), /с 09:00 до 10:00$/);
  assert.ok(dateBlock("2026-11-21T09:00", "ar").day.length > 0);
});

test("live items: null when the data didn't come, empty when the section has none", () => {
  assert.equal(liveItems(null, "x"), null);
  assert.deepEqual(liveItems({ sections: [] }, "x"), []);
});

test("JSON-LD only from complete data", () => {
  assert.equal(faqLd([{ question: "Q", answer: "" }]).length, 0);
  assert.equal(faqLd([{ question: "Q", answer: "A" }])[0]["@type"], "FAQPage");
  assert.equal(placesLd([{ name: "Barsha", address: "", location: null }], { id: "o" }).length, 0);
  const place = placesLd(
    [{ name: "Barsha", address: "Street 12", location: { lat: 25.1, lng: 55.2 } }],
    { id: "o" },
  )[0];
  assert.equal(place.geo.latitude, 25.1);
});

test("directions are a plain https link, never a script", () => {
  assert.match(
    directionsUrl({ address: "Street 12, Dubai" }),
    /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Street%2012/,
  );
  assert.equal(directionsUrl({}), null);
});

test("the classic shell keeps page titles, SEO and the v1 kinds the shared helpers read", () => {
  const shell = classicShell({
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [{ label: { en: "A" }, href: "/a" }], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [
          { id: "h", kind: "hero", title: { en: "Hi" } },
          { id: "p", kind: "programmes" },
          { id: "c", kind: "contact", email: "a@b.example" },
        ],
      },
    ],
    seo: { title: { en: "Falcons" } },
  });
  assert.deepEqual(shell.menus.header, [{ label: { en: "A" }, href: "/a" }]);
  assert.deepEqual(
    shell.pages[0].sections.map((s) => s.kind),
    ["hero", "contact"],
  );
});

test("v2 components: server only, text only, outbound academy links marked", () => {
  const files = [
    "src/components/site/kit.tsx",
    "src/components/site/frame.tsx",
    "src/components/site/page.tsx",
  ].map((f) => read(f));
  for (const src of files) {
    assert.equal(/dangerouslySetInnerHTML/.test(src), false);
    assert.equal(/^["']use client["']/m.test(src), false);
  }
  assert.equal(OUTBOUND_REL, "nofollow ugc noopener noreferrer");
  // Every target=_blank anchor carries the outbound rel.
  for (const src of files)
    for (const m of src.matchAll(/<a[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel=\{/);
});

test("live data is never cached by the Worker, and asked for by host only", () => {
  const live = read("src", "functions", "live.function.ts");
  assert.match(live, /cache: "no-store"/);
  assert.match(live, /\/sites\/data\?host=\$\{encodeURIComponent\(host\)\}/);
  assert.equal(/tenant/i.test(live.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), false);
});

test("the Worker says it can render v2, and the classic path is chosen otherwise", () => {
  const lib = read("src", "functions", "site.function.ts");
  assert.match(lib, /&accept=v2/);
  assert.match(lib, /renderer === "v2"/);
});

test("the classic snapshot normaliser keeps markup and JSON-LD, drops build noise", () => {
  const a = normalizeDocument(
    '<link href="/_next/static/css/abc.css"/><script>self.__next_f.push(1)</script><script type="application/ld+json">{"a":1}</script>',
  );
  assert.equal(
    a,
    '<link href="/_next/static/~"/><script type="application/ld+json">{"a":1}</script>',
  );
});

test("the classic snapshots are the base build's bytes: chunk tags are the only noise, the markup and text are pinned", () => {
  // Audit w12 (block): the stored snapshots were edited to accept a new Arabic skip link. They are the
  // base's again, and a run of async chunk tags (bundle size, not markup) is collapsed on both sides.
  const chunk = '<script src="/_next/static/~" async=""></script>';
  const base = read("scripts", "fixtures", "classic-home-ar.html");
  assert.equal(
    base.split(chunk).length - 1,
    5,
    "the stored snapshot keeps the base build's chunk tags (four in the head, one at the end)",
  );
  // The snapshot is the served bytes, unformatted: the four head tags sit side by side.
  const served = base.replace(chunk.repeat(4), chunk);
  assert.notEqual(served, base);
  assert.equal(
    oneChunkTag(base),
    oneChunkTag(served),
    "a run of chunk tags is one tag on both sides",
  );
  assert.equal(oneChunkTag(served), served);
  // only a run of the same tag is collapsed: any other change in the head or body still shows
  assert.notEqual(
    oneChunkTag(base),
    oneChunkTag(base.replace("<title>Falcons FC</title>", "<title>Falcons</title>")),
  );
  assert.notEqual(
    oneChunkTag(base),
    oneChunkTag(base.replace("انتقل إلى المحتوى", "انتقلوا إلى المحتوى")),
  );
  // the classic Arabic skip link is the one the base wrote (singular address), English unchanged
  assert.match(base, /<a class="skip" href="#content">انتقل إلى المحتوى<\/a>/);
  assert.match(
    read("scripts", "fixtures", "classic-home-en.html"),
    /<a class="skip" href="#content">Skip to content<\/a>/,
  );
  // The smoke compares the served document as served: it runs no formatter, so it needs no tooling
  // config from the repository (a deploy stopped on `oxfmt -c ../../.oxfmtrc.json`, a renamed file).
  assert.doesNotMatch(read("scripts", "worker-smoke.mjs"), /oxfmt|prettier|spawnSync/);
});

test("the classic site keeps the Arabic frame words it always had, the revamp the catalogue's", () => {
  const catalogue = {
    skip: "انتقلوا إلى المحتوى",
    eventFree: "مجانًا",
    eventBook: "احجزوا مكانًا",
    eventsNone: "لا توجد مواعيد قادمة حاليًا. عودوا قريبًا.",
    home: "الرئيسية",
  };
  const classic = classicLabels(catalogue, "ar");
  assert.equal(classic.skip, "انتقل إلى المحتوى");
  assert.equal(classic.eventFree, "مجاناً");
  assert.equal(classic.eventBook, "احجز مكاناً");
  assert.equal(classic.eventsNone, "لا توجد مواعيد قادمة حالياً. عُد قريباً.");
  assert.equal(classic.home, "الرئيسية", "every other word is the catalogue's");
  // English and Russian were never different: the catalogue's words pass through untouched
  assert.equal(classicLabels(catalogue, "en"), catalogue);
  assert.equal(classicLabels(catalogue, "ru"), catalogue);
  // the classic page reads its words through the pin; the revamped page does not
  const classicPage = read("src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(classicPage, /classicLabels\(wordsFor\(found\.words, locale\)\.labels, locale\)/);
  assert.equal(/classicLabels/.test(read("src", "components", "site", "page.tsx")), false);
});

// --- Stage 2: design values, dark-mode buttons, the v2 not-found page, branch sports ---------

const rgb = (hex) => parseColor(hex);
/** The rule a dark-scheme fill meets: ink on it at 4.5:1, and 3:1 against every dark ground. */
const darkFillOk = (fill) =>
  contrast(rgb(V2_INK), rgb(fill)) >= 4.5 &&
  Math.min(...V2_DARK_GROUNDS.map((g) => contrast(rgb(fill), rgb(g)))) >= 3;

test("dark-mode buttons: the light brand fill reads with ink text on every dark ground", () => {
  for (const brand of [
    "#B4232A",
    "#1E3A8A",
    "#2563eb",
    "#FDE047",
    "#c6f432",
    "#000000",
    "#ffffff",
    "#808080",
    "oklch(0.45 0.2 260)",
  ])
    assert.ok(darkFillOk(darkFill(brand)), `${brand} → ${darkFill(brand)}`);
});

test("dark-mode buttons: a brand ink already reads on is kept, a deep one keeps its hue", () => {
  // A lime or yellow brand stays as it is: ink on it already reads.
  assert.equal(darkFill("#FDE047"), "#fde047");
  assert.equal(darkFill("#c6f432"), "#c6f432");
  // A deep blue moves towards white just enough, and stays a blue.
  const [r, g, b] = lightFill(rgb("#1E3A8A"));
  assert.ok(b > r && b > g, toHex([r, g, b]));
  assert.notEqual(toHex([r, g, b]), "#ffffff");
  // Nothing readable, no fill (the stylesheet's own fallback applies).
  assert.equal(darkFill("not a colour"), null);
  assert.equal(darkFill(null), null);
});

test("dark-mode buttons: the revamped stylesheet takes the light fill with ink text on every dark path", () => {
  // Sites revamp (14 Nov 2026): the canvas kit (public/v3/site.css, built from styles/v3) replaces
  // the Stage 1 stylesheet. A filled control on a dark page uses --tenant-fill-dark (src/functions/color.function.ts
  // `darkFill`, AA-checked) with ink words, for "always dark", Night and "follow the visitor".
  const css = read("public", "v3", "site.css");
  const dark = /\.ax \.st-site\.dark,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(dark, /--accent:var\(--tenant-fill-dark,var\(--tenant-accent,var\(--volt\)\)\)/);
  assert.match(dark, /--accent-foreground:var\(--ink\)/);
  assert.match(
    css,
    /@media \(prefers-color-scheme: dark\)\{[^{]*\.ax\.st-auto \.st-site[^{]*\{--accent:var\(--tenant-fill-dark/,
  );
  // Light mode keeps the brand itself as the fill.
  assert.match(css, /--accent:var\(--tenant-accent,var\(--volt\)\);/);
  // The stylesheet is the build of its sources (scripts/build-css.mjs --check in CI terms).
  assert.equal(
    css,
    buildCss(sourceCss()),
    "public/v3/site.css is out of date: run scripts/build-css.mjs",
  );
});

test("dark-mode buttons: the layout sets the fill only on the redesigned site", () => {
  const layout = read("src", "app", "[locale]", "layout.tsx");
  assert.match(layout, /const theme = siteTheme\(\{/);
  const theme = read("src", "functions", "site-theme.function.ts");
  assert.match(theme, /const fill = darkFill\(brand\);/);
  assert.match(theme, /"--tenant-fill-dark": fill/);
  // The classic <html> is exactly as before (no v2 attribute, no new variable).
  assert.match(layout, /<html dir=\{dirFor\(locale\)\} lang=\{locale\} style=\{style\}>/);
  const classic = layout.slice(layout.lastIndexOf("  return ("));
  assert.equal(/data-radius|--v2-|--tenant-|darkFill|siteTheme/.test(classic), false);
});

test("the radius step shapes picture corners only; controls, surfaces and chips keep their role", () => {
  for (const step of ["none", "sm", "md", "lg", "full"]) assert.equal(radiusStep(step), step);
  for (const bad of [null, undefined, "", "xl", "MD", 8, "0px; color: red"])
    assert.equal(radiusStep(bad), null, String(bad));
  const css = read("public", "v3", "site.css");
  for (const step of ["none", "sm", "md", "lg", "full"])
    assert.ok(css.includes(`.ax .st-r-${step}{`), step);
  // The radius rules come after the preset's, so the academy's theme wins (for the picture corner).
  assert.ok(css.indexOf(".ax .st-r-none{") > css.indexOf(".ax .st-clean{"));
  assert.match(
    read("src", "functions", "site-theme.function.ts"),
    /step \? `st-r-\$\{step\}` : null/,
  );
  // Lead ruling SITE-T17 (19 Nov; ui.md "Radius roles"): controls 4 px, surfaces 6 px, chips pills
  // on every academy site, set once in the kit's base block; no preset, mode or step sets them.
  // Every source, the separate sheets' folders (blocks, results …) included.
  const sources = readdirSync(join(SITES, "sites", "src", "styles", "v3"), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => read("styles", "v3", f))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const setters = [...sources.matchAll(/--st-radius(-c|-chip)?\s*:\s*([^;]+);/g)].map(
    ([, role, value]) => `${role ?? ""}=${value.trim()}`,
  );
  assert.deepEqual(setters, ["=6px", "-c=4px", "-chip=var(--radius-full)"]);
  assert.match(css, /--st-radius:6px;--st-radius-c:4px;--st-radius-chip:var\(--radius-full\);/);
  // The step and the Clean preset set only the picture token.
  const steps = { none: "0px", sm: "4px", md: "8px", lg: "12px", full: "16px" };
  for (const [step, value] of Object.entries(steps)) {
    const rule = sources.match(new RegExp(`\\n\\.ax \\.st-r-${step} \\{([^}]*)\\}`));
    assert.ok(rule, step);
    assert.equal(rule[1].trim(), `--st-radius-media: ${value};`, step);
  }
  const clean = sources.match(/\n\.ax\.st-clean \{([^}]*)\}/);
  assert.ok(clean);
  assert.equal(clean[1].trim(), "--st-radius-media: 10px;");
  // Only picture areas read the picture token: hero and block imagery, card and post media, the
  // gallery, coach and athlete pictures, news shots and the map.
  const pictures = [
    ".ax .st-ph",
    ".ax .st-face",
    ".ax .st-map",
    ".ax .w9-gal a",
    ".ax .w9-av > img,\n.ax .w9-av > svg",
    ".ax .w4-shot",
    ".ax .st-shot",
    ".ax .sx-postpic",
  ];
  const readers = [
    ...sources.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{[^}]*border-radius:\s*var\(--st-radius-media/g),
  ].map(([, sel]) => sel.trim());
  assert.deepEqual([...readers].sort(), [...pictures].sort());
  // Controls, surfaces and chips read their role token.
  for (const [sel, token] of [
    [".ax .st-btn", "--st-radius-c"],
    [".ax .st-site .input", "--st-radius-c"],
    [".ax .st-card", "--st-radius"],
    [".ax .st-wdialog", "--st-radius"],
    [".ax .st-site .chip", "--st-radius-chip"],
  ]) {
    const at = sources.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    assert.match(
      sources.slice(at, sources.indexOf("}", at)),
      new RegExp(`border-radius: var\\(${token}\\);`),
      sel,
    );
  }
});

test("branch sports: registry names in the visited language, each once, unknown keys left out", () => {
  const names = { football: "Football", swimming: "Swimming" };
  const nameOf = (k) => names[k] ?? null;
  assert.deepEqual(sportNames(["swimming", "football", "swimming"], nameOf), [
    "Swimming",
    "Football",
  ]);
  assert.deepEqual(sportNames(["curling", "football"], nameOf), ["Football"]);
  assert.deepEqual(sportNames(undefined, nameOf), []);
  assert.deepEqual(sportNames([], nameOf), []);
  // The renderer asks the registry for the localised name, never prints a key, never branches on one.
  const kit = read("src", "components", "site", "kit.tsx");
  const branch = read("src", "components", "site", "live", "map.tsx");
  assert.match(kit, /shareSportName\(key as SportKey, shareLocale\(ctx\.locale\)\)/);
  assert.match(kit, /REGISTRY_SPORTS/);
  assert.match(branch, /sportNames\(it\.sports, /);
  assert.equal(/\{it\.sports|it\.sports\.(join|map)/.test(branch), false);
  assert.equal(/=== "(football|swimming|tennis|basketball|karate)"/.test(branch + kit), false);
  assert.match(branch, /aria-label=\{ctx\.v2\.sports\}/);
  // The word comes from the catalogue, in each language.
  for (const [l, word] of [
    ["en", "Sports"],
    ["ar", "الرياضات"],
    ["ru", "Виды спорта"],
  ])
    assert.equal(W[l].v2.sports, word, l);
});

test("the v2 not-found view offers the home page's languages, the default always, and only the ones the document enables", () => {
  const doc = (title, locales = ["en", "ar", "ru"]) => ({
    locales,
    pages: [{ id: "home", path: "/", title, sections: [] }],
  });
  assert.deepEqual(notFoundLanguages(doc({ en: "Home", ar: "الرئيسية" }), "en"), ["en", "ar"]);
  assert.deepEqual(notFoundLanguages(doc({ ar: "الرئيسية" }), "ar"), ["ar"]);
  assert.deepEqual(notFoundLanguages(doc({ en: "Home", ru: " " }), "en"), ["en"]);
  assert.deepEqual(notFoundLanguages({ locales: ["ru"], pages: [] }, "ru"), ["ru"]);
  // A language the document switched off is not offered, whatever its pages still hold.
  assert.deepEqual(
    notFoundLanguages(doc({ ar: "الرئيسية", en: "Home", ru: "Главная" }, ["ar", "en"]), "ar"),
    ["en", "ar"],
  );
});

test("a redesigned academy's miss draws its own frame; a classic one the classic view", () => {
  const boundary = read("src", "app", "[locale]", "not-found.tsx");
  assert.match(boundary, /if \(found\.v2\)\s+return <AcademyNotFound /);
  // The clock is read once by the caller (a server component) and handed in as a prop.
  assert.match(boundary, /<AcademyNotFound[^>]*now=\{new Date\(\)\}/);
  assert.match(boundary, /return <NotFoundView found=\{found\} locale=\{locale\} \/>;/);
  const route = read("src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(route, /if \(view\?\.found\.v2\)\s+return \(?\s*<AcademyNotFound\s/);
  assert.match(route, /<AcademyNotFound[\s\S]*?now=\{new Date\(\)\}/);
  // The classic branch still follows, unchanged.
  assert.ok(
    route.indexOf("if (view?.found.v2)") <
      route.indexOf("if (view) return <NotFoundView found={view.found} locale={view.locale} />;"),
  );
  const nf = read("src", "components", "site", "not-found.tsx");
  // The frame, the translated words, a way home; no live data, no JSON-LD, no client code.
  assert.match(nf, /<SiteHeader /);
  assert.match(nf, /<SiteFooter /);
  for (const key of ["notFoundTitle", "notFoundBody", "notFoundHome"])
    assert.match(nf, new RegExp(`labels\\.${key}`), key);
  assert.match(nf, /live: null/);
  assert.match(nf, /missing: true/);
  assert.match(nf, /localizeHref\("\/", locale, fallback\)/);
  assert.equal(/ld\+json|getLiveData|dangerouslySetInnerHTML|style=\{/.test(nf), false);
  assert.equal(/^["']use client["']/m.test(nf), false);
  // No link is marked as the current page on a miss.
  assert.match(
    read("src", "components", "site", "frame.tsx"),
    /!ctx\.missing && !href\.includes\("#"\)/,
  );
});

test("the revamped stylesheet: under budget, logical properties only, 44 px targets", () => {
  // Budget with the revamp (the design canvas's kit, 14 Nov 2026): 100 KB raw, 17 KB gzipped (it
  // was 30 KB raw for the Stage 1 sheet). It was raised to 115 / 18 KB on 15 Nov for the day-1
  // parts, then brought back when the build learnt to drop the kit's rules no page draws and to
  // write declarations tight (integration, 15 Nov). The verification marks' own rules (the chip row,
  // the panel, the shield on a photo) live in their own sheet, public/v3/generated/marks.css, linked
  // only by what draws a mark (16 Nov), so the budget stays 100 / 17 KB. The main button's ledge and press
  // (L1, 18 Nov) cost 130 bytes gzipped: 17.2 KB. The number lives once, in scripts/budgets.mjs,
  // shared with the Worker smoke.
  const css = read("public", "v3", "site.css");
  assert.ok(css.length <= 100_000, `${css.length} bytes`);
  assert.ok(
    gzipSync(css).length <= V3_STYLESHEET_GZIP_BUDGET,
    `${gzipSync(css).length} bytes gzipped`,
  );
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // Physical directions only where marked (the map pin's tail; maps never mirror).
  const physical = body.match(
    /(?:^|[\s;{])(?:margin|padding|border)-(?:left|right)|(?:^|[\s;{])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)|float\s*:\s*(?:left|right)/gm,
  );
  assert.ok((physical?.length ?? 0) <= 1, String(physical));
  // Buttons are 48 px; the phone layout raises small links and chips to 44 px.
  assert.match(css, /--st-btn-h:48px;/);
  // Phone copies keep the board's weight: `.ax .st-phone x` becomes `.ax.ax x`.
  assert.match(
    css,
    /@media \(max-width: 767\.98px\)\{[^{]*\.ax\.ax \.st-btn-sm[^{]*\{min-height:44px/,
  );
  // The version the layout and the Worker smoke ask for moved together.
  const v = /\/v3\/site\.css\?v=(\d+)/.exec(read("src", "app", "[locale]", "layout.tsx"))[1];
  const smoke = read("scripts", "worker-smoke.mjs");
  assert.equal(
    (smoke.match(/\/v3\/site\.css\?v=(\d+)/g) ?? []).every((m) => m.endsWith(`=${v}`)),
    true,
  );
});

test("one gzip budget for the v3 stylesheet: the smoke and this test read the shared constant", () => {
  // The number itself lives in scripts/budgets.mjs only (one export, read below).
  assert.ok(Number.isInteger(V3_STYLESHEET_GZIP_BUDGET) && V3_STYLESHEET_GZIP_BUDGET > 0);
  const budgets = read("scripts", "budgets.mjs");
  assert.equal(budgets.match(/export const V3_STYLESHEET_GZIP_BUDGET = \d[\d_]*;/g)?.length, 1);
  for (const file of ["worker-smoke.mjs", "__tests__/site-v2.test.mjs"]) {
    const src = read("scripts", file);
    assert.match(
      src,
      /import \{ V3_STYLESHEET_GZIP_BUDGET \} from "\.\.?\/budgets\.mjs";/,
      `${file} imports the shared budget`,
    );
    // Every gzip check of the sheet compares with the constant, never with a number.
    const checks = src.match(/gzipSync\(css\)\.length\s*(?:<=|>=|<|>)\s*[\w.]+/g) ?? [];
    assert.ok(checks.length >= 1, `${file} checks the sheet's gzip size`);
    for (const c of checks) assert.match(c, /V3_STYLESHEET_GZIP_BUDGET$/, `${file}: ${c}`);
    // No other literal budget for the sheet: no 17 000-ish byte count anywhere in either file.
    assert.doesNotMatch(src, /\b1[5-9]_?\d{3}\b/, `${file} carries a literal gzip budget`);
  }
});

test("the stylesheet build: phone rules keep their weight, unused kit rules go, values stay whole", () => {
  // A phone copy keeps the board's specificity, so it still beats the base rule it overrides.
  assert.equal(unphone(".ax .st-phone a.st-link"), ".ax.ax a.st-link");
  assert.equal(unphone(".ax.st-phone .st-hero"), ".ax.ax .st-hero");
  assert.equal(unphone(".ax .st-phone>.st-x"), ".ax.ax>.st-x");
  const words = new Set(["st-used", "ax"]);
  const out = buildCss(
    [
      `.ax .st-used, .ax .st-unused { content: "a, b; c"; color: red ; }
       .ax .st-phone .st-used > b { gap: 4px }
       .ax .p-team { color: blue }
       @media (hover: hover) { .ax .st-used:hover { opacity: 0.9 } .ax .st-gone:hover { opacity: 0 } }`,
    ],
    words,
  );
  assert.match(out, /^\.ax \.st-used\{content:"a, b; c";color:red\}$/m, "strings kept as written");
  assert.equal(out.includes("st-unused"), false, "a class no page draws is dropped");
  assert.equal(out.includes("st-gone"), false, "inside a media block too");
  assert.match(out, /@media \(max-width: 767\.98px\)\{\.ax\.ax \.st-used>b\{gap:4px\}\}/);
  assert.match(out, /\.ax \.p-team\{color:blue\}/, "classes the code builds from a value stay");
  assert.match(out, /@media \(hover: hover\)\{\.ax \.st-used:hover\{opacity:0\.9\}\}/);
  assert.equal(
    tightDecl('box-shadow: 0 0 0 1px red, 0 1px 2px blue; grid-template-areas: "a b" "c d";'),
    'box-shadow:0 0 0 1px red,0 1px 2px blue;grid-template-areas:"a b" "c d"',
  );
});

test("the stylesheet build: a comma inside :is(), :not(), brackets or a string never splits a selector list", () => {
  assert.deepEqual(selectors(".a :is(.b, .c) .d, .e:not(.f,.g),\n.h[title='x, y'], .i"), [
    ".a :is(.b, .c) .d",
    ".e:not(.f,.g)",
    ".h[title='x, y']",
    ".i",
  ]);
  const words = new Set(["ax", "st-hero-brand", "st-sec-brand", "st-btn-ghost", "chip", "on"]);
  const out = buildCss(
    [
      `.ax
         :is(
           .st-hero-brand,
           .st-sec-brand,
           .st-onsecond
         )
         .st-btn-ghost:hover { color: red }
       .ax .chip:not(.on, [data-selected="true"]):hover, .ax .chip:active { color: blue }
       .ax :is(.st-onsecond, .st-nowhere) .st-btn-ghost { color: green }`,
    ],
    words,
  );
  // The group is one selector, tight, and loses only the member no page draws.
  assert.match(
    out,
    /^\.ax :is\(\.st-hero-brand,\.st-sec-brand\) \.st-btn-ghost:hover\{color:red\}$/m,
    "a grouped :is() stays whole",
  );
  assert.match(
    out,
    /^\.ax \.chip:not\(\.on,\[data-selected="true"\]\):hover,\.ax \.chip:active\{color:blue\}$/m,
    ":not() list kept in one piece, the real list still split",
  );
  assert.equal(out.includes("st-nowhere"), false, "a group with nothing drawable drops the rule");
  assert.equal(pruneGroups(".ax :is(.a, .zz) b", new Set(["a"])), ".ax :is(.a) b");
  assert.equal(pruneGroups(".ax :is(.zz) b", new Set(["a"])), null);
  // No piece of a split group (an unbalanced bracket or a bare comma lead) reaches the sheet.
  const sheet = read("public", "v3", "site.css");
  assert.equal(/:is\(\s|:is\([^()]*\{/.test(sheet), false, "no :is( left open before a brace");
  assert.match(
    sheet,
    /\.ax :is\(\.st-hero-brand,[^()]*\) \.st-btn-ghost:hover\{/,
    "the brand band hover rule is whole",
  );
});

test("the retired v2 view leaves nothing behind: no view, no stylesheet or fonts, nothing links them", () => {
  // src/components/site/ draws every revamped page (ACA-1987); the v2 view, its stylesheet and its three
  // fonts went with it (sites revamp nr-02, ACA-1122). Nothing serves /v2/ any more.
  assert.equal(existsSync(join(SITES, "src", "components", "v2")), false, "src/components/v2");
  assert.equal(existsSync(join(SITES, "public", "v2")), false, "public/v2");
  const walk = (dir) =>
    readdirSync(join(SITES, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
    );
  for (const f of walk("src").filter((x) => /\.tsx?$/.test(x)))
    assert.doesNotMatch(read(f), /["'`]\/v2\/|components\/v2\//, f);
  // The Worker smoke still refuses a page that links the old sheet.
  assert.match(read("scripts", "worker-smoke.mjs"), /res\.body\.includes\("\/v2\/site\.css"\)/);
  // What the v2 chips said lives on in the kept renderer: a place's availability and "Places open"
  // are a status chip with a mark and a word (colour is never the only signal), a place's sports are
  // a labelled list of tags.
  const kit = read("src", "components", "site", "kit.tsx");
  assert.match(
    kit,
    /<span className=\{a\.cls\}>\s*<Ic name=\{a\.icon\} size=\{14\} \/>\s*\{ctx\.v2\.availability\[value\]\}/,
  );
  assert.match(
    kit,
    /<span className="st st-ok">\s*<Ic name="check" size=\{14\} \/>\s*\{ctx\.v2\.bookable\}/,
  );
  assert.match(
    read("src", "components", "site", "live", "map.tsx"),
    /<ul aria-label=\{ctx\.v2\.sports\} className="st-ltags">[\s\S]*?<SportTag ctx=\{ctx\} sportKey=\{k\} \/>/,
  );
});

test("one frame (ACA-967): the announcement's words share the edges of the header, sections and footer", () => {
  const kit = read("src", "styles", "v3", "20-kit.css");
  const rule = (sel) => {
    const at = kit.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return kit.slice(at, kit.indexOf("}", at));
  };
  // The frame is written once: 1200 px of content inside the gutter.
  const wrap = rule(".ax .st-wrap");
  assert.match(wrap, /max-width: calc\(1200px \+ 2 \* var\(--st-gut\)\);/);
  assert.match(wrap, /padding-inline: var\(--st-gut\);/);
  // The band runs edge to edge; its words sit in the same frame (the gutter, or half of what is left
  // beside the 1200 px content on a wide screen), never across the whole window.
  assert.match(rule(".ax .st-announce"), /padding: 8px max\(var\(--st-gut\), 50% - 600px\);/);
  assert.match(
    read("public", "v3", "site.css"),
    /\.ax \.st-announce\{[^}]*padding:8px max\(var\(--st-gut\),50% - 600px\)/,
  );
  // The header and the footer open straight into the frame.
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /<header className="st-head">\s*<div className="st-wrap">/);
  assert.match(frame, /<footer className=\{[^}]*\}>\s*<div className="st-wrap">/);
  // The phone menu's rows line up with the brand above them: 6 px of list plus the gutter less 6 px.
  assert.match(rule(".ax .st-menu-l"), /padding: 6px;/);
  assert.match(
    kit,
    /\.ax \.st-menu a,\n\.ax \.st-menu \.st-menu-i \{[^}]*padding-inline: calc\(var\(--st-gut\) - 6px\);/,
  );
});

test("header navigation shows where you are (ACA-998): the page, or the section it sits under", () => {
  // The page shown is "page"; a page it sits under is "true"; anchors, outside links and home as a
  // parent mark nothing.
  assert.equal(wherePage("/programmes", "/programmes"), "page");
  assert.equal(wherePage("/programmes/", "/programmes"), "page");
  assert.equal(wherePage("/programmes?branch=north", "/programmes"), "page");
  assert.equal(wherePage("/programmes", "/programmes/u10"), "true");
  assert.equal(wherePage("/programmes", "/programmes-extra"), undefined);
  assert.equal(wherePage("/", "/programmes/u10"), undefined);
  assert.equal(wherePage("/", "/"), "page");
  assert.equal(wherePage("/#trials", "/"), undefined);
  assert.equal(wherePage("/programmes#fees", "/programmes"), undefined);
  assert.equal(wherePage("https://x.example/programmes", "/programmes"), undefined);
  // The header and the phone menu mark their links with it; the not-found view marks nothing.
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /ctx\.missing \? undefined : wherePage\(href, ctx\.page\.path\)/);
  assert.equal(frame.match(/current=\{whereIn\(ctx, l\.href\)\}/g)?.length, 2);
  // The link carries the value as aria-current, a native link.
  const kit = read("src", "components", "site", "kit.tsx");
  assert.match(kit, /current\?: "page" \| "true";/);
  assert.match(kit, /aria-current=\{current\}/);
  // The mark is the accent tint with the strong weight on either value (never colour alone), written
  // once, after the pressed rule; hover never touches the current link.
  const css = sourceCss().join("\n");
  assert.equal(css.match(/\.ax \.st-nav a\[aria-current[^\]]*\] \{/g)?.length, 1);
  const at = css.indexOf(".ax .st-nav a[aria-current] {");
  const mark = css.slice(at, css.indexOf("}", at));
  assert.match(mark, /font-weight: 600;/);
  assert.match(mark, /background: var\(--accent-soft\);/);
  assert.ok(at > css.indexOf(".ax .st-nav a:active,"), "after the pressed rule");
  assert.match(css, /\.ax \.st-nav a:not\(\[aria-current\]\):hover/);
  // The phone menu draws both values the same way.
  assert.match(
    css,
    /\.ax \.st-menu a\[aria-current="page"\],\n\.ax \.st-menu a\[aria-current="true"\] \{/,
  );
});

test("the list-unavailable notice takes the feedback family's look (ACA-1865): one fine edge, flat, icon and words", () => {
  const css = sourceCss()
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  const notice = rule(".ax .st-unavail");
  assert.match(notice, /border: 1px solid var\(--st-line\);/);
  assert.match(notice, /border-radius: var\(--st-radius\);/);
  // The words are the ink (no muted colour on the box); the icon is muted.
  assert.doesNotMatch(notice, /color:/);
  assert.match(rule(".ax .st-unavail .ic"), /color: var\(--muted\);/);
  // Never a dashed edge, a one-sided bar, a grey band or a shadow.
  for (const [, sel, decl] of css.matchAll(/([^{}]*\.st-unavail[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(
      decl,
      /dashed|border-(?:inline|block)-(?:start|end)\s*:|border-(?:top|bottom|left|right)\s*:|box-shadow|--st-ground-2/,
      sel.trim(),
    );
  }
  // The markup: the icon (hidden from readers, Ic is aria-hidden) AND the words; never an alert.
  const kit = read("src", "components", "site", "kit.tsx");
  const unavailable = kit.slice(kit.indexOf("export function Unavailable"));
  assert.match(
    unavailable,
    /<p className="st-unavail">\s*<Ic name="info" size=\{18\} \/>\s*<span>\{ctx\.v2\.unavailable\}<\/span>/,
  );
  assert.doesNotMatch(unavailable.slice(0, 300), /role="alert"/);
  assert.match(read("src", "components", "site", "icons.tsx"), /aria-hidden/);
});

test("states and motion (ACA-1044): motion tokens by name, no control scales, more contrast and forced colours", () => {
  // Every v3 source, folders included (the generated sheets), comments out.
  const all = (dir) =>
    readdirSync(join(SITES, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? all(join(dir, e.name))
        : e.name.endsWith(".css")
          ? [[join(dir, e.name), read(dir, e.name).replace(/\/\*[\s\S]*?\*\//g, "")]]
          : [],
    );
  const sources = all(join("src", "styles", "v3"));
  // The brand's tokens by name, their values as fallback (this sheet loads no brand sheet).
  const states = sources.find(([f]) => f.endsWith("45-states.css"))[1];
  assert.match(states, /--st-quick: var\(--motion-quick, 140ms\);/);
  assert.match(states, /--st-ease: var\(--ease-press, cubic-bezier\(0\.3, 0, 0\.2, 1\)\);/);
  // No transition types a duration; the reduced-motion rule's 0.01 ms settle is the one number.
  for (const [file, css] of sources) {
    for (const [, value] of css.matchAll(/\btransition(?:-duration)?\s*:\s*([^;}]+)/g)) {
      const bare = value.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "");
      if (/^\s*(?:none|0\.01ms !important)\s*$/.test(bare)) continue;
      assert.doesNotMatch(bare, /\d(?:ms|s)\b/, `${file}: ${value.trim()}`);
    }
  }
  // Pressed: no control scales (buttons, widget and menu buttons, chips, segments); a card may.
  const site = read("public", "v3", "site.css");
  for (const [, sel] of site.matchAll(/([^{}]+)\{[^}]*transform:scale\(/g)) {
    for (const part of sel.split(",").filter((s) => s.includes(":active")))
      assert.doesNotMatch(part, /st-btn|st-wbtn|st-menubtn|chip|st-seg/, part);
  }
  assert.match(
    site,
    /\.ax a\.st-card:active,\.ax a\.st-sport:active,\.ax \.st-daycard:active\{transform:scale/,
  );
  // More contrast and forced colours: their own sheet, linked by every layout for those settings only.
  const prefs = read("public", "v3", "generated", "prefs.css");
  assert.match(
    prefs,
    /@media \(prefers-contrast: more\)\{\.ax,\.ax \*\{--muted:var\(--foreground\) !important;/,
  );
  assert.match(prefs, /\.ax :focus-visible\{outline-width:4px\}/);
  assert.match(
    prefs,
    /@media \(forced-colors: active\)\{\.ax \.st-btn\{border:2px solid ButtonText\}/,
  );
  assert.match(prefs, /aria-checked="true"\]\{outline:2px solid Highlight/);
  const sheet = read("src", "components", "site", "prefs-sheet.tsx");
  assert.match(sheet, /PREFS_MEDIA = "\(prefers-contrast: more\), \(forced-colors: active\)"/);
  assert.match(sheet, /media=\{PREFS_MEDIA\}/);
  for (const layout of [
    ["src", "app", "[locale]", "layout.tsx"],
    ["src", "app", "embed", "[locale]", "[widget]", "layout.tsx"],
    ["src", "app", "site-preview", "[locale]", "[token]", "layout.tsx"],
  ]) {
    const src = read(...layout);
    assert.match(
      src,
      /<link href=\{V2_STYLESHEET\} precedence="default" rel="stylesheet" \/>\s*<PrefsSheet \/>/,
      layout.join("/"),
    );
  }
  // Nothing of it costs the site's sheet: the prefs rules are not in it.
  assert.doesNotMatch(site, /prefers-contrast|forced-colors: active\)\{\.ax \.st-btn/);
});

test("a select is the phone's own picker in the common field look (ACA-1019): no chrome, the chevron at the end, 44 px on touch", () => {
  const fields = read("public", "v3", "generated", "fields.css");
  // The native control (works without script, a phone opens its own wheel or sheet), no platform
  // chrome, room for the drawn chevron at the inline end.
  assert.match(fields, /\.ax select\.input\{appearance:none;padding-inline-end:36px;/);
  assert.match(fields, /background-position:calc\(100% - 19px\) 50%,calc\(100% - 14px\) 50%/);
  // In Arabic the chevron sits at the left, the start of the line's end.
  assert.match(fields, /\.ax\[dir="rtl"\] select\.input\{background-position:14px 50%,19px 50%\}/);
  // The chevron is drawn in the muted words' colour, so it follows light, dark and the academy.
  assert.match(fields, /linear-gradient\(45deg,transparent 50%,var\(--muted\) 50%\)/);
  // Touch: 44 px and 16 px words (a phone zooms into smaller words); forced colours: the system arrow.
  assert.match(
    fields,
    /@media \(pointer: coarse\)\{\.ax \.bf select\.input,\.ax \.bf select\.input\.sm\{height:44px;font-size:16px\}\}/,
  );
  assert.match(
    fields,
    /@media \(forced-colors: active\)\{\.ax select\.input\{appearance:auto;background-image:none\}\}/,
  );
  // Every component that draws a select links the sheet (once in the head, however many ask).
  const bits = read("src", "components", "site", "booking-forms", "form-bits.tsx");
  assert.match(
    bits,
    /href="\/v3\/generated\/fields\.css\?v=\d+" precedence="default" rel="stylesheet"/,
  );
  const walk = (dir) =>
    readdirSync(join(SITES, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(dir, e.name))
        : e.name.endsWith(".tsx")
          ? [join(dir, e.name)]
          : [],
    );
  const drawing = walk(join("src", "components", "site")).filter((f) => /<select\b/.test(read(f)));
  assert.ok(drawing.length >= 3, drawing.join(", "));
  for (const f of drawing) {
    assert.match(read(f), /<FieldsSheet \/>/, f);
    assert.match(read(f), /<select\s+className="input/, `${f}: a select wears the field look`);
  }
});

test("a consent line takes the common look (ACA-1022, look only): its own label, unticked, 44 px, the link underlined", () => {
  const form = read("src", "components", "site", "booking-forms", "register-form.tsx");
  const boxes = [
    ...form.matchAll(/<label className="([^"]+)">\s*<input ([^>]*name="consent"[^>]*)\/>/g),
  ];
  assert.equal(boxes.length, 2, "the guardian line and the terms line");
  for (const [, cls, input] of boxes) {
    // The sentence is the label around the box: a tap on the words ticks it, and it is the name.
    assert.equal(cls, "st-check st-consent");
    assert.match(input, /type="checkbox"/);
    // Unticked until the visitor ticks it, whatever the form remembers.
    assert.doesNotMatch(input, /defaultChecked|checked=/);
  }
  // The policy links sit inside the terms sentence as underlined words in the link colour; a tap on a
  // link inside a label opens it and never ticks the box (HTML label activation).
  assert.match(form, /<SiteNavLink className="st-ilink" href=\{p\.termsHref\}/);
  const site = read("public", "v3", "site.css");
  assert.match(site, /\.ax \.st-ilink\{color:var\(--link\);text-decoration:underline;/);
  // The box on the first line of a sentence that wraps.
  assert.match(site, /\.ax \.st-check\{display:flex;align-items:flex-start;/);
  assert.match(site, /\.ax \.st-check \.cbx\{margin-block-start:2px\}/);
  // The whole line is a 44 px target (the fields sheet, linked by the form).
  const fields = read("public", "v3", "generated", "fields.css");
  assert.match(fields, /\.ax label\.st-consent\{min-block-size:44px;padding-block:12px\}/);
  assert.match(form, /<FieldsSheet \/>/);
});

test("choices take the common look (SITE-T28, ACA-2652): real radios in their labels, cards and lines 44 px, the shared chosen look and the dot", () => {
  const site = read("sites", "public", "v3", "site.css");
  const fields = read("sites", "public", "v3", "generated", "fields.css");
  // A group of choices is a stack, the cards never touching.
  assert.match(site, /\.ax \.st-choice\{display:flex;flex-direction:column;gap:8px;/);
  // A choice card: one fine edge, the theme's corners, the card surface, a 44 px target at least,
  // words at the start of the line in either direction.
  const card = site.match(/\.ax \.st-daycard\{([^}]*)\}/);
  assert.ok(card, "the choice card rule");
  for (const decl of [
    "min-height:44px",
    "padding:12px",
    "border-radius:var(--st-radius)",
    "border:1px solid var(--field-border)",
    "background:var(--st-card)",
    "text-align:start",
  ])
    assert.ok(card[1].split(";").includes(decl), decl);
  // No choice-card rule draws a shadow or a second edge, or names a physical side (Arabic mirrors).
  for (const [, sel, body] of site.matchAll(/([^{}]*st-daycard[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(body, /box-shadow|outline/, sel);
    assert.doesNotMatch(body, /\b(?:left|right)\b|-(?:left|right)\b/, sel);
  }
  // Hover is the faint glow over the card's own face, never on the chosen or a switched-off one.
  assert.match(
    site,
    /\.ax \.st-daycard:not\(\.on,\.st-off,:has\(input:checked\)\):hover\{background-image:linear-gradient\(var\(--st-glow\),var\(--st-glow\)\)\}/,
  );
  // The chosen one (a current step link or a checked radio): the shared chosen look (accent tint,
  // the link edge, bold) and the filled dot beside it, so it never reads by colour alone.
  assert.match(
    site,
    /\.ax \.st-daycard\.on,\.ax \.st-daycard\[data-selected="true"\],\.ax label\.st-daycard:has\(input:checked\),[^{]*\{background:var\(--accent-soft\);color:var\(--accent-soft-foreground\);border-color:var\(--link\);font-weight:700\}/,
  );
  assert.match(site, /\.ax \.radio\.on::after\{content:"";width:8px;height:8px;/);
  assert.match(
    site,
    /\.ax label:has\(input:checked\)>\.radio::after\{content:"";width:8px;height:8px;/,
  );
  // Keyboard focus on the hidden radio rings the whole card or line.
  assert.match(
    site,
    /\.ax label:has\(input:focus-visible\)\{outline:2px solid var\(--focus\);outline-offset:2px\}/,
  );
  // Switched off (a full date, a step with no link): muted, the not-allowed sign, no hover or press.
  assert.match(
    site,
    /\.ax label\.st-daycard:has\(input:disabled\)\{background:var\(--st-ground-2\);color:var\(--muted\);cursor:not-allowed\}/,
  );
  assert.match(
    site,
    /\.ax \.st-daycard\.st-off,[^{]*\{opacity:0\.5;cursor:not-allowed;transform:none;filter:none;pointer-events:none\}/,
  );
  // A radio line (a short choice in a row) is a 44 px target like the consent line (the fields sheet).
  assert.match(
    fields,
    /\.ax label\.st-check:has\(> input\[type="radio"\]\)\{min-block-size:44px;padding-block:12px\}/,
  );

  // Every radio the site draws is a real one, hidden (`sr`), inside the label of a choice card or a
  // radio line, followed by the drawn dot; a form drawing a radio line links the fields sheet.
  const walk = (dir) =>
    readdirSync(join(SITES, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(dir, e.name))
        : e.name.endsWith(".tsx")
          ? [join(dir, e.name)]
          : [],
    );
  let radios = 0;
  for (const f of walk(join("components", "site"))) {
    const src = read(f);
    const inputs = [...src.matchAll(/<input\b([\s\S]*?)\/>/g)].filter(([, a]) =>
      /type="radio"/.test(a),
    );
    if (!inputs.length) continue;
    const wrapped = [
      ...src.matchAll(
        /<label\b[^>]*className=(?:"([^"]*)"|\{([^}]*)\})[^>]*>\s*<input\b([\s\S]*?)\/>\s*<span aria-hidden="true" className="radio" \/>/g,
      ),
    ].filter(([, , , a]) => /type="radio"/.test(a));
    assert.equal(wrapped.length, inputs.length, `${f}: every radio sits in its label with the dot`);
    for (const [, cls, expr, attrs] of wrapped) {
      assert.match(cls ?? expr, /st-daycard|st-check/, f);
      assert.match(attrs, /className="sr"/, f);
    }
    if (wrapped.some(([, cls]) => cls === "st-check")) assert.match(src, /<FieldsSheet \/>/, f);
    radios += inputs.length;
  }
  assert.ok(radios >= 8, `radios found: ${radios}`);

  // A booking step is a link card: the current one says so (aria-current and data-selected) and
  // shows the filled dot; a step with nothing to hand off to is switched off, its reason in words.
  const parts = read("sites", "src", "components", "site", "booking", "parts.tsx");
  assert.match(parts, /aria-current=\{selected \? "true" : undefined\}/);
  assert.match(parts, /className=\{selected \? "st-daycard on" : "st-daycard"\}/);
  assert.match(parts, /data-selected=\{selected \? "true" : undefined\}/);
  assert.match(
    parts,
    /<span aria-hidden="true" className=\{selected \? "radio on" : "radio"\} \/>/,
  );
  assert.match(parts, /<div aria-disabled="true" className="st-daycard st-off">/);
});
