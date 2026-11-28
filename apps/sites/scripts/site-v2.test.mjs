/**
 * The redesigned academy site (plan sites-builder-2026-11-12, Stage 1): the pure view helpers
 * (lib/v2-view.ts) and source guards on the v2 components — server components only, content as
 * text, academy-typed outbound links marked, live data never cached, the classic path untouched.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  agesLine,
  anchorHref,
  anchorId,
  classicShell,
  coursesLd,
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
} from "../lib/v2-view.ts";
import {
  contrast,
  darkFill,
  lightFill,
  parseColor,
  toHex,
  V2_DARK_GROUNDS,
  V2_INK,
} from "../lib/color.ts";
import { normalizeDocument } from "./classic-snapshot.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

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
    /Sun.*Tue.*4:00/,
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
  assert.match(t.rows[0].cells[1][0], /4:00/);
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
  assert.match(whenLine("2026-11-21T09:00", "2026-11-21T10:00", "en"), /^Saturday, 9:00/);
  assert.ok(dateBlock("2026-11-21T09:00", "ar").day.length > 0);
});

test("live items: null when the data didn't come, empty when the section has none", () => {
  assert.equal(liveItems(null, "x"), null);
  assert.deepEqual(liveItems({ sections: [] }, "x"), []);
});

test("JSON-LD only from complete data", () => {
  assert.equal(faqLd([{ question: "Q", answer: "" }]).length, 0);
  assert.equal(faqLd([{ question: "Q", answer: "A" }])[0]["@type"], "FAQPage");
  const provider = { name: "Falcons", id: "https://x/#organization", url: "https://x/" };
  assert.equal(coursesLd([{ name: "Minis", description: "" }], provider).length, 0);
  assert.equal(
    coursesLd([{ name: "Minis", description: "Ball mastery" }], provider)[0]["@type"],
    "Course",
  );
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
  const files = ["components/v2/site.tsx", "components/v2/page.tsx"].map((f) => read(f));
  for (const src of files) {
    assert.equal(/dangerouslySetInnerHTML/.test(src), false);
    assert.equal(/^["']use client["']/m.test(src), false);
    assert.equal(/style=\{/.test(src), false, "no inline style from content");
  }
  assert.equal(OUTBOUND_REL, "nofollow ugc noopener noreferrer");
  const site = files[0];
  // Every target=_blank anchor carries the outbound rel.
  for (const m of site.matchAll(/<a[^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel=\{/);
});

test("live data is never cached by the Worker, and asked for by host only", () => {
  const live = read("lib", "live.ts");
  assert.match(live, /cache: "no-store"/);
  assert.match(live, /\/sites\/data\?host=\$\{encodeURIComponent\(host\)\}/);
  assert.equal(/tenant/i.test(live.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), false);
});

test("the Worker says it can render v2, and the classic path is chosen otherwise", () => {
  const lib = read("lib", "site.ts");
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

test("dark-mode buttons: the stylesheet uses the fill on every dark path, scoped to v2", () => {
  const css = read("public", "v2", "site.css");
  // Ink and grounds in lib/color.ts are the stylesheet's own.
  assert.ok(css.includes(`--v2-ink: ${V2_INK};`), V2_INK);
  for (const g of V2_DARK_GROUNDS.slice(0, 2)) assert.ok(css.includes(`: ${g};`), g);
  assert.ok(css.includes("--v2-band: #000000;"));
  // Night / dark, and system mode under a dark preference: both set the light fill and ink.
  const fills = [...css.matchAll(/--v2-fill: var\(--v2-fill-dark, (#[0-9a-f]{6})\);/g)];
  assert.equal(fills.length, 2);
  for (const [, fallback] of fills) assert.ok(darkFillOk(fallback), `fallback ${fallback}`);
  assert.equal(css.match(new RegExp(`--v2-on-fill: ${V2_INK};`, "g"))?.length, 2);
  // Light mode keeps the brand itself.
  assert.match(css, /--v2-fill: var\(--v2-brand\);/);
  for (const sel of [".v2-btn--brand", ".v2-date", ".v2-mark"]) {
    const rule = css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));
    assert.match(rule, /background: var\(--v2-fill\)/, sel);
    assert.match(rule, /color: var\(--v2-on-fill\)/, sel);
  }
  // Every token rule is under html[data-site="v2"]: the classic stylesheet never sees them.
  const tokenRules = [...css.matchAll(/^([^\s@/*}][^{}]*)\{\n\s+--v2-/gm)];
  assert.ok(tokenRules.length >= 8, String(tokenRules.length));
  for (const m of tokenRules) assert.match(m[1], /^html\[data-site="v2"\]/, m[1]);
});

test("dark-mode buttons: the layout sets the fill only on the redesigned site", () => {
  const layout = read("app", "[locale]", "layout.tsx");
  assert.match(layout, /const fill = darkFill\(brand\);/);
  assert.match(layout, /"--v2-fill-dark": fill/);
  // The classic <html> is exactly as before (no v2 attribute, no new variable).
  assert.match(layout, /<html dir=\{dirFor\(locale\)\} lang=\{locale\} style=\{style\}>/);
  const classic = layout.slice(layout.lastIndexOf("  return ("));
  assert.equal(/data-radius|--v2-|darkFill/.test(classic), false);
});

test("the theme radius shapes the mark only; controls, surfaces and chips keep their role", () => {
  for (const step of ["none", "sm", "md", "lg", "full"]) assert.equal(radiusStep(step), step);
  for (const bad of [null, undefined, "", "xl", "MD", 8, "0px; color: red"])
    assert.equal(radiusStep(bad), null, String(bad));
  const css = read("public", "v2", "site.css");
  for (const step of ["none", "sm", "md", "lg", "full"])
    assert.ok(css.includes(`html[data-site="v2"][data-radius="${step}"] {`), step);
  // The radius rules come after the preset's, so the academy's theme wins (for the mark).
  assert.ok(css.indexOf('[data-radius="none"]') > css.indexOf('[data-preset="clean"] {'));
  // Lead ruling SITE-T17 (ui.md "Radius roles"): controls 4 px, surfaces 6 px, chips pills, set
  // once in the base token block; no preset, mode or theme step sets those three again.
  assert.match(css, /--v2-radius: 6px;/);
  assert.match(css, /--v2-radius-control: 4px;/);
  assert.match(css, /--v2-radius-chip: 999px;/);
  assert.equal(
    (css.match(/^\s*--v2-radius(?:-control|-chip)?:/gm) ?? []).length,
    3,
    "the three role tokens are set once",
  );
  const marks = { none: "0px", sm: "4px", md: "8px", lg: "12px", full: "16px" };
  for (const [step, value] of Object.entries(marks)) {
    const rule = css.match(
      new RegExp(`html\\[data-site="v2"\\]\\[data-radius="${step}"\\] \\{([^}]*)\\}`),
    );
    assert.ok(rule, step);
    assert.equal(rule[1].trim(), `--v2-radius-mark: ${value};`, step);
  }
  const clean = css.match(/html\[data-site="v2"\]\[data-preset="clean"\] \{([^}]*)\}/);
  assert.ok(clean);
  assert.equal(clean[1].trim(), "--v2-radius-mark: 10px;");
  // Only the mark reads the mark token; every other corner is a role.
  assert.equal([...css.matchAll(/border-radius: var\(--v2-radius-mark\)/g)].length, 1);
  const mark = css.slice(css.indexOf(".v2-mark {"), css.indexOf("}", css.indexOf(".v2-mark {")));
  assert.match(mark, /border-radius: var\(--v2-radius-mark\);/);
  for (const m of css.matchAll(/border-radius: ([^;]+);/g))
    assert.match(
      m[1],
      /^var\(--v2-radius(?:-control|-chip|-mark)?\)$/,
      `corner ${m[1]} is not a role`,
    );
  assert.match(
    read("app", "[locale]", "layout.tsx"),
    /data-radius=\{radiusStep\(found\.academy\.theme\?\.radius\) \?\? undefined\}/,
  );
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
  const site = read("components", "v2", "site.tsx");
  assert.match(
    site,
    /shareSportName\(\s*key as SportKey,\s*ctx\.locale === "ar" \|\| ctx\.locale === "ru" \? ctx\.locale : "en"/,
  );
  assert.match(site, /REGISTRY_SPORTS/);
  assert.match(site, /sportNames\(it\.sports, /);
  assert.equal(/\{it\.sports|it\.sports\.(join|map)/.test(site), false);
  assert.equal(/=== "(football|swimming|tennis|basketball|karate)"/.test(site), false);
  assert.match(site, /aria-label=\{ctx\.v2\.sports\}/);
  const labels = read("lib", "v2-labels.ts");
  for (const word of ['sports: "Sports"', 'sports: "الرياضات"', 'sports: "Виды спорта"'])
    assert.ok(labels.includes(word), word);
});

test("the v2 not-found view offers the home page's languages, the default always", () => {
  const doc = (title) => ({ pages: [{ id: "home", path: "/", title, sections: [] }] });
  assert.deepEqual(notFoundLanguages(doc({ en: "Home", ar: "الرئيسية" }), "en"), ["en", "ar"]);
  assert.deepEqual(notFoundLanguages(doc({ ar: "الرئيسية" }), "ar"), ["ar"]);
  assert.deepEqual(notFoundLanguages(doc({ en: "Home", ru: " " }), "en"), ["en"]);
  assert.deepEqual(notFoundLanguages({ pages: [] }, "ru"), ["ru"]);
});

test("a redesigned academy's miss draws its own frame; a classic one the classic view", () => {
  const boundary = read("app", "[locale]", "not-found.tsx");
  assert.match(boundary, /if \(found\.v2\) return <V2NotFound /);
  assert.match(boundary, /return <NotFoundView found=\{found\} locale=\{locale\} \/>;/);
  const route = read("app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(route, /if \(view\?\.found\.v2\)\s+return <V2NotFound /);
  // The classic branch still follows, unchanged.
  assert.ok(
    route.indexOf("if (view?.found.v2)") <
      route.indexOf("if (view) return <NotFoundView found={view.found} locale={view.locale} />;"),
  );
  const nf = read("components", "v2", "not-found.tsx");
  // The frame, the translated words, a way home; no live data, no JSON-LD, no client code.
  assert.match(nf, /<V2Header /);
  assert.match(nf, /<V2Footer /);
  for (const key of ["notFoundTitle", "notFoundBody", "notFoundHome"])
    assert.match(nf, new RegExp(`labels\\.${key}`), key);
  assert.match(nf, /live: null/);
  assert.match(nf, /missing: true/);
  assert.match(nf, /localizeHref\("\/", locale, fallback\)/);
  assert.equal(/ld\+json|getLiveData|dangerouslySetInnerHTML|style=\{/.test(nf), false);
  assert.equal(/^["']use client["']/m.test(nf), false);
  // No link is marked as the current page on a miss.
  assert.match(read("components", "v2", "site.tsx"), /ctx\.missing \? undefined : wherePage/);
});

test("the v2 stylesheet: under budget, logical properties only, 44 px targets", () => {
  const css = read("public", "v2", "site.css");
  assert.ok(css.length <= 30_000, `${css.length} bytes`);
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    /(?:^|[\s;{])(?:margin|padding|border)-(?:left|right)|(?:^|[\s;{])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)|float\s*:\s*(?:left|right)/m.test(
      body,
    ),
    false,
    "a physical direction",
  );
  for (const sel of [
    ".v2-btn {",
    ".v2-nav a,",
    ".v2-menu summary {",
    ".v2-tap {",
    ".v2-footer li a {",
  ]) {
    const at = css.indexOf(sel);
    assert.ok(at >= 0, sel);
    const px = Number(/min-height: (\d+)px/.exec(css.slice(at, css.indexOf("}", at)))?.[1]);
    assert.ok(px >= 44, `${sel} ${px}`);
  }
  // The version the layout and the Worker smoke ask for moved together.
  const v = /\/v2\/site\.css\?v=(\d+)/.exec(read("app", "[locale]", "layout.tsx"))[1];
  const smoke = read("scripts", "worker-smoke.mjs");
  assert.equal(
    smoke.match(/\/v2\/site\.css\?v=(\d+)/g).every((m) => m.endsWith(`=${v}`)),
    true,
  );
});

test("the notice takes the feedback family's look: one fine edge, flat, an icon and words", () => {
  const css = read("public", "v2", "site.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel) => {
    const at = css.indexOf(`${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  const notice = rule(".v2-notice");
  assert.match(notice, /border: 1px solid var\(--v2-line\)/);
  assert.match(notice, /border-radius: var\(--v2-radius\)/);
  assert.match(notice, /background: var\(--v2-ground\)/);
  assert.match(notice, /box-shadow: none/);
  // Never a one-sided bar, a dashed edge or a grey band.
  for (const [, sel, decl] of css.matchAll(
    /([^{}]*\.v2-(?:notice|unavailable)[^{}]*)\{([^}]*)\}/g,
  )) {
    assert.doesNotMatch(
      decl,
      /border-(?:inline|block)-(?:start|end)\s*:|border-(?:top|bottom)\s*:|dashed|--v2-ground-2/,
      sel.trim(),
    );
  }
  assert.match(rule(".v2-notice-ic"), /width: 16px/);
  // The markup carries the icon (hidden from readers) AND the words; a list that can't load is no alert.
  const src = read("components", "v2", "site.tsx");
  const unavailable = src.slice(
    src.indexOf("function Unavailable"),
    src.indexOf("function Unavailable") + 900,
  );
  assert.match(unavailable, /className="v2-notice v2-unavailable"/);
  assert.match(unavailable, /aria-hidden="true"[\s\S]*className="v2-notice-ic"/);
  assert.match(unavailable, /<span>\{ctx\.v2\.unavailable\}<\/span>/);
  assert.doesNotMatch(unavailable, /role="alert"/);
});

test("cards take the common look: the surface, one fine edge, no shadow, 20/16 padding, wrap", () => {
  const css = read("public", "v2", "site.css");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The surface token exists in light and in both dark paths, and differs from the dark ground.
  assert.equal(css.match(/--v2-surface: #[0-9a-f]{6};/g)?.length, 3);
  assert.match(css, /--v2-ground: #0f110d;[\s\S]*?--v2-surface: #1a1d17;/);
  // Every card kind shares one rule: one edge all round, the theme's corners, the surface, flat.
  const shared = rule(".v2-card,\n.v2-trial,\n.v2-groups details");
  assert.match(shared, /border: 1px solid var\(--v2-line\);/);
  assert.match(shared, /border-radius: var\(--v2-radius\);/);
  assert.match(shared, /background: var\(--v2-surface\);/);
  assert.match(shared, /box-shadow: none;/);
  assert.match(shared, /overflow-wrap: anywhere;/);
  assert.match(shared, /min-width: 0;/);
  // No card draws a shadow, a one-sided edge or a grey band anywhere in the sheet.
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of body.matchAll(/([^{}]*\.v2-(?:card|trial)[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(
      m[2],
      /box-shadow:(?!\s*none)|border-(?:inline|block)-(?:start|end)\s*:|--v2-ground-2/,
      m[1].trim(),
    );
  }
  // Padding: 20 px, 16 px on phones (ui.md 5g.7 "16 or 20 padding").
  assert.match(rule(".v2-card-body"), /padding: 20px;/);
  assert.match(rule(".v2-trial"), /padding: 20px;/);
  assert.match(css, /@media \(max-width: 700px\) \{\s*\.v2-card-body \{\s*padding: 16px;/);
  assert.match(css, /\.v2-trial \{\s*flex-wrap: wrap;\s*padding: 16px;/);
  // Cards are not links: no hover, press or lift of their own.
  assert.doesNotMatch(body, /\.v2-(?:card|trial)[^{,]*:(?:hover|active)/);
});

test("language menus take the common look: quiet trigger, rows that never touch, a marked current", () => {
  const css = read("public", "v2", "site.css");
  const site = read("components", "v2", "site.tsx");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The trigger: a globe and the current language in its own name, quiet (never the brand fill).
  assert.match(site, /<details className="v2-pick v2-langmenu">/);
  assert.match(site, /<Ic d=\{GLOBE\} \/>/);
  assert.match(site, /lang=\{ctx\.locale\}>\s*\{LANGUAGE_NAMES\[ctx\.locale\]\}/);
  const trigger = rule(".v2-pick summary");
  assert.match(trigger, /min-height: 44px;/);
  assert.match(trigger, /border: 1px solid var\(--v2-line\);/);
  assert.doesNotMatch(trigger, /--v2-(?:fill|brand)/);
  // The panel floats below with an 8 px gap, lined up with the end edge, on the surface.
  const panel = rule(".v2-pick > nav");
  assert.match(panel, /inset-block-start: calc\(100% \+ 8px\);/);
  assert.match(panel, /inset-inline-end: 0;/);
  assert.match(panel, /padding: 6px;/);
  assert.match(panel, /background: var\(--v2-surface\);/);
  assert.match(panel, /border: 1px solid var\(--v2-line\);/);
  // Stacked rows keep 4 px apart, 44 px tall; the current has a check and the slanted bar.
  assert.match(rule(".v2-pick-list"), /flex-direction: column;\s*gap: 4px;/);
  assert.match(rule(".v2-pick-list a"), /min-height: 44px;/);
  assert.match(rule('.v2-pick-list a[aria-current="true"]::before'), /transform: skewX\(-12deg\);/);
  assert.match(
    css,
    /\[dir="rtl"\] \.v2-pick-list a\[aria-current="true"\]::before \{\s*transform: skewX\(12deg\);/,
  );
  assert.match(site, /aria-current=\{l === ctx\.locale \? "true" : undefined\}/);
  assert.equal(
    site.match(/l === ctx\.locale \? <Ic className="v2-pick-check" d=\{CHECK\} \/>/g)?.length,
    2,
  );
  // Every language name keeps its own lang and dir; all of the site's languages are offered.
  assert.match(site, /<span dir=\{dirOf\(l\)\}>\{LANGUAGE_NAMES\[l\]\}<\/span>/);
  assert.doesNotMatch(site, /otherLocale/);
  for (const f of ["page.tsx", "not-found.tsx"]) {
    assert.match(read("components", "v2", f), /<V2Header ctx=\{ctx\} languages=\{/);
  }
  // Phones: no floating menu, the languages are a group in the phone menu.
  assert.match(css, /@media \(max-width: 860px\) \{[\s\S]*?\.v2-langmenu \{\s*display: none;/);
  assert.match(
    site,
    /<div className="v2-menu-panel">[\s\S]*?<LanguageRows ctx=\{ctx\} languages=\{langs\} \/>/,
  );
});

test("header navigation shows where you are: native links, aria-current and the lean tick", () => {
  const css = read("public", "v2", "site.css");
  const site = read("components", "v2", "site.tsx");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // Native links: the page shown is "page", a page it sits under is "true", anchors mark nothing.
  assert.match(site, /<a aria-current=\{current\} className=\{className\} href=\{href\}>/);
  assert.match(site, /current\?: "page" \| "true";/);
  assert.match(
    site,
    /if \(href\.includes\("#"\) \|\| !href\.startsWith\("\/"\)\) return undefined;/,
  );
  assert.match(site, /if \(href === path\) return "page";/);
  assert.match(site, /href !== "\/" && path\.startsWith\(`\$\{href\}\/`\) \? "true" : undefined/);
  assert.match(site, /ctx\.missing \? undefined : wherePage\(href, page\.path\)/);
  // Hover and press are the lighter ground, never the brand fill.
  const link = rule(".v2-nav a,\n.v2-menu a");
  assert.match(link, /border-radius: var\(--v2-radius-control\);/);
  assert.doesNotMatch(link, /border-block-end/);
  assert.match(
    css,
    /\.v2-nav a:hover,\n\.v2-menu-panel a:hover \{\s*background: var\(--v2-ground-2\);/,
  );
  assert.doesNotMatch(css, /\.v2-nav a[^{]*\{[^}]*--v2-(?:fill|brand)/);
  // The mark is a shape: the lean tick under the word, mirrored for Arabic.
  const tick = rule(".v2-nav a[aria-current]::after");
  assert.match(tick, /background: var\(--v2-link\);/);
  assert.match(tick, /transform: skewX\(-12deg\);/);
  assert.match(
    css,
    /\[dir="rtl"\] \.v2-nav a\[aria-current\]::after \{\s*transform: skewX\(12deg\);/,
  );
  // Phones: the same links in the phone menu carry the tick at the row's start.
  assert.match(
    css,
    /@media \(max-width: 860px\) \{[\s\S]*?\.v2-menu-panel a\[aria-current\]::before \{[^}]*transform: skewX\(-12deg\);/,
  );
  assert.match(
    css,
    /\[dir="rtl"\] \.v2-menu-panel a\[aria-current\]::before \{\s*transform: skewX\(12deg\);/,
  );
});

test("filter chips that are links take the common look: pill, 44 px, lighter ground, lean tick", () => {
  const css = read("public", "v2", "site.css");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The chip keeps its pill on the theme's chip corner and its one fine edge.
  const chip = rule(".v2-chip");
  assert.match(chip, /border-radius: var\(--v2-radius-chip\);/);
  assert.match(chip, /border: 1px solid var\(--v2-line\);/);
  // As a link: ink words, no underline, a 44 px target on the card's surface.
  const link = rule("a.v2-chip");
  assert.match(link, /min-height: 44px;/);
  assert.match(link, /color: var\(--v2-ink\);/);
  assert.match(link, /text-decoration: none;/);
  assert.match(link, /background: var\(--v2-surface\);/);
  // Hover and press are the lighter ground, never the brand fill.
  assert.match(rule("a.v2-chip:hover"), /background: var\(--v2-ground-2\);/);
  assert.match(rule("a.v2-chip:active"), /background: var\(--v2-line-soft\);/);
  assert.doesNotMatch(css, /a\.v2-chip[^{]*\{[^}]*--v2-(?:fill|brand)/);
  // The chosen chip: aria-current, the link-colour edge and the lean tick (a shape, never colour alone).
  assert.match(rule("a.v2-chip[aria-current]"), /border-color: var\(--v2-link\);/);
  const tick = rule("a.v2-chip[aria-current]::before");
  assert.match(tick, /background: var\(--v2-link\);/);
  assert.match(tick, /transform: skewX\(-12deg\);/);
  assert.match(
    css,
    /\[dir="rtl"\] a\.v2-chip\[aria-current\]::before \{\s*transform: skewX\(12deg\);/,
  );
});

test("the day picker takes the common look: tiles, 44 px, lighter ground, lean tick", () => {
  const css = read("public", "v2", "site.css");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The row is a plain list that scrolls sideways on a phone, never the page.
  const row = rule(".v2-daypick");
  assert.match(row, /list-style: none;/);
  assert.match(row, /display: flex;/);
  assert.match(row, /overflow-x: auto;/);
  // Each day is a tile on the theme's control corner with one fine edge, ink words, no underline
  // and a 44 px target at least.
  const day = rule(".v2-daypick a");
  assert.match(day, /border-radius: var\(--v2-radius-control\);/);
  assert.match(day, /border: 1px solid var\(--v2-line\);/);
  assert.match(day, /background: var\(--v2-surface\);/);
  assert.match(day, /color: var\(--v2-ink\);/);
  assert.match(day, /text-decoration: none;/);
  assert.match(day, /min-height: 56px;/);
  assert.match(day, /min-width: 52px;/);
  // The date under the weekday is the muted words.
  assert.match(rule(".v2-daypick a small"), /color: var\(--v2-muted\);/);
  // Hover and press are the lighter ground, never the brand fill.
  assert.match(rule(".v2-daypick a:hover"), /background: var\(--v2-ground-2\);/);
  assert.match(rule(".v2-daypick a:active"), /background: var\(--v2-line-soft\);/);
  assert.doesNotMatch(css, /\.v2-daypick[^{]*\{[^}]*--v2-(?:fill|brand)/);
  // The chosen day: aria-current, the link-colour edge and the lean tick (a shape, never colour alone).
  assert.match(rule(".v2-daypick a[aria-current]"), /border-color: var\(--v2-link\);/);
  const tick = rule(".v2-daypick a[aria-current]::after");
  assert.match(tick, /background: var\(--v2-link\);/);
  assert.match(tick, /transform: skewX\(-12deg\);/);
  assert.match(
    css,
    /\[dir="rtl"\] \.v2-daypick a\[aria-current\]::after \{\s*transform: skewX\(12deg\);/,
  );
});

test("one height per row (L16): controls side by side share one height, the declared one", () => {
  const css = read("public", "v2", "site.css");
  const site = read("components", "v2", "site.tsx");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The first rule (most specific first) that sets a property wins; the body is 17 px at 1.55.
  const prop = (rules, name) => {
    for (const r of rules) {
      const m = new RegExp(`(?:^|[\\s;{])${name}: ([\\d.]+)(?:px)?[ ;]`).exec(r);
      if (m) return Number(m[1]);
    }
    return undefined;
  };
  // A control's height is its min-height only when its words, padding and edge fit inside it.
  const height = (...sels) => {
    const rules = sels.map(rule);
    const min = prop(rules, "min-height");
    const font = prop(rules, "font-size") ?? 17;
    const natural =
      2 * (prop(rules, "padding") ?? 0) +
      2 * (prop(rules, "border") ?? 0) +
      (prop(rules, "line-height") ?? 1.55) * font;
    assert.ok(min !== undefined, `${sels[0]} has a min-height`);
    assert.ok(natural <= min, `${sels[0]}: ${natural.toFixed(1)} px of content in ${min} px`);
    return min;
  };
  // The header's row: the links, the language menu, the phone menu and the header's own button.
  assert.match(
    site,
    /<div className="v2-header-tools">[\s\S]*?className="v2-pick v2-langmenu"[\s\S]*?className="v2-btn v2-btn--brand"[\s\S]*?className="v2-menu"/,
  );
  const header = [
    height(".v2-menu a"),
    height(".v2-pick summary"),
    height(".v2-menu summary"),
    height(".v2-header-tools .v2-btn", ".v2-btn"),
  ];
  assert.deepEqual(header, [44, 44, 44, 44]);
  // Its words stay on one line, so it never grows past the menu beside it.
  assert.match(rule(".v2-header-tools .v2-btn"), /white-space: nowrap;/);
  // The page's buttons (hero, call to action, cards, trials, not found) are one 48 px step, and a
  // row of them stretches (no align-items), so a button whose words wrap takes its neighbours along.
  assert.equal(height(".v2-btn"), 48);
  assert.doesNotMatch(rule(".v2-actions"), /align-items/);
  // Filter chips and the footer's links are 44 px rows of their own kind.
  assert.equal(height("a.v2-chip", ".v2-chip"), 44);
  assert.equal(height(".v2-footer li a"), 44);
});

test("one frame (L17): announcement, header, sections, footer and not-found share one set of edges", () => {
  const css = read("public", "v2", "site.css");
  const site = read("components", "v2", "site.tsx");
  const missing = read("components", "v2", "not-found.tsx");
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  // The frame is declared once: the content width and the gutter, as tokens.
  assert.match(css, /--v2-frame: 1200px;/);
  assert.match(css, /--v2-gutter: 24px;/);
  const wrap = rule(".v2-wrap");
  assert.match(wrap, /max-width: var\(--v2-frame\);/);
  assert.match(wrap, /margin-inline: auto;/);
  assert.match(wrap, /padding-inline: var\(--v2-gutter\);/);
  // No other rule sets the frame's width, and nothing reaches past it.
  assert.equal(css.match(/max-width: (?:1200px|var\(--v2-frame\))/g)?.length, 1);
  assert.doesNotMatch(css, /margin-inline(?:-start|-end)?: -|100vw/);
  // Narrower blocks start at the frame's edge (no re-centring).
  for (const sel of [".v2-prose", ".v2-section-head"]) {
    assert.doesNotMatch(rule(sel), /margin-inline/, sel);
  }
  // Each part of a page holds its content in the frame.
  assert.match(
    site,
    /<div className="v2-announce">\s*<div className="v2-wrap">/,
    "the announcement",
  );
  assert.doesNotMatch(rule(".v2-announce"), /padding(?:-inline)?: \d+px \d+px|padding-inline/);
  assert.match(site, /<header className="v2-header">\s*<div className="v2-wrap">/, "the header");
  assert.match(site, /<footer className="v2-footer">\s*<div className="v2-wrap">/, "the footer");
  assert.match(missing, /<main className="v2-not-found" id="content">\s*<div className="v2-wrap">/);
  assert.match(
    site,
    /className="v2-hero"[\s\S]*?<\/div>\s*\) : null\}\s*<div className="v2-wrap">/,
    "the hero",
  );
  // Every section shell opens straight into the frame.
  const shells = [...site.matchAll(/<Shell\b[^>]*?>\s*(<[a-zA-Z]+[^>]*>)/g)];
  assert.ok(shells.length >= 10, `found ${shells.length} section shells`);
  for (const [, child] of shells) assert.match(child, /^<div className="v2-wrap[" ]/, child);
  // The phone menu opens below the header at the frame's gutter, so its rows line up with the brand.
  assert.match(
    css,
    /\.v2-menu\[open\] \.v2-menu-panel \{[^}]*padding: 8px var\(--v2-gutter\) 16px;/,
  );
});

test("one main action per view (L10): one fill per area, every repeated row or card action outlined", () => {
  const site = read("components", "v2", "site.tsx");
  const missing = read("components", "v2", "not-found.tsx");
  const css = read("public", "v2", "site.css");
  const FILLED = /v2-btn--(?:brand|light|ink)\b/g;
  // The fills, by area: the header's button, a hero's main link, a call to action's main link.
  const header = site.slice(
    site.indexOf('<div className="v2-header-tools">'),
    site.indexOf("</header>"),
  );
  assert.equal(header.match(FILLED)?.length, 1, "the header");
  for (const kind of ["hero", "cta"]) {
    const at = site.indexOf(`case "${kind}": {`);
    assert.ok(at >= 0, kind);
    const body = site.slice(at, site.indexOf("\n    case ", at + 1));
    const actions = body.slice(body.indexOf('<div className="v2-actions">'));
    // One link takes a fill (brand on a plain ground, white on a coloured one); the other is outlined.
    const links = [...actions.matchAll(/<V2Link\s+className=\{?([^\n]+)/g)].map((m) => m[1]);
    assert.equal(links.length, 2, kind);
    assert.match(links[0], /v2-btn--brand.*v2-btn--light|v2-btn--light.*v2-btn--brand/, kind);
    assert.match(links[1], /v2-btn--outline-light/, kind);
  }
  assert.equal(missing.match(FILLED)?.length, 1, "the not-found page");
  // Nothing else on a page is filled: the cards' register and the trials' and events' book links
  // repeat once per row, so they are outlined.
  assert.equal(site.match(FILLED)?.length, 1 + 2 + 2, "fills outside the header, hero and cta");
  const programme = site.slice(
    site.indexOf("function Programme("),
    site.indexOf("export function V2Section("),
  );
  const trials = site.slice(site.indexOf('case "trials": {'), site.indexOf('case "fees": {'));
  const events = site.slice(
    site.indexOf("function V2TypedEvents("),
    site.indexOf("export function V2Main("),
  );
  for (const [name, part] of [
    ["programme cards", programme],
    ["trials", trials],
    ["events", events],
  ]) {
    assert.doesNotMatch(part, FILLED, name);
    assert.match(part, /className="v2-btn v2-btn--outline"/, name);
  }
  // The outline draws an edge in the words' own colour; the ink fill is gone; no danger look.
  assert.match(
    css,
    /\.v2-btn--outline,\n\.v2-btn--outline-light \{\s*border-color: currentColor;\s*color: inherit !important;/,
  );
  assert.doesNotMatch(css, /\.v2-btn--ink/);
  assert.doesNotMatch(site + missing + css, /--danger\b/);
});
