/**
 * The fifteen languages on the public site (owner, 16 Nov 2026): one list everywhere (the sites app's
 * view equals the domain's table, line by line), direction, Latin digits and dates through Intl, plural
 * forms, the per-script fonts and sheets (every character of a language's sample text is inside a
 * declared unicode-range: no tofu), type rules for the scripts, the classic site left alone, hreflang
 * and the sitemap, the language menu, the widget loader and the frames' colour scheme. The rendered
 * matrix (every language's home page through the built Worker) is in scripts/worker-smoke.mjs.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { LOCALE_ALT, LOCALE_CODES } from "../../src/constants/locale-codes.constant.mjs";
import { intl, siteMoney } from "../../src/functions/intl.function.ts";
import {
  CLASSIC_LOCALES,
  LOCALES,
  LOCALE_PREFIX,
  LOCALE_VIEW,
  commaOf,
  exactLocale,
  isLocale,
  isolateLatin,
  isRtl,
  scriptSheet,
  scriptSheetHref,
  spellsOut,
} from "../../src/functions/locales.function.ts";
import {
  languageAlternates,
  localeEnabled,
  ogLocale,
  pageLocales,
  sitemapEntries,
} from "../../src/functions/seo.function.ts";
import { dirFor, localeFor, localizeHref } from "../../src/functions/site-url.function.ts";
import { clockSpan, whenLine } from "../../src/functions/v2-view.function.ts";
import {
  canonicalLocalePath,
  canonicalLocaleRedirect,
} from "../../src/functions/edge-request.function.ts";
import { LANGUAGE_NAMES, fill, plural } from "../../src/functions/words.function.ts";
import { SAMPLE_LOCALES, sampleText, withSampleText } from "../fixtures/sample-text.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const DOMAIN = (f) => join(SITES, "..", "..", "packages", "academorix", "domain", "src", f);

/** The domain's table, read as text: the code, then the fields the site needs. */
function domainTable() {
  const src = readFileSync(DOMAIN("site/site-locales.ts"), "utf8");
  const rows = {};
  for (const block of src.split(/\n {4}code: "/).slice(1)) {
    const code = block.slice(0, block.indexOf('"'));
    const field = (name) => new RegExp(`\\n {4}${name}: "([^"]+)"`).exec(block)?.[1];
    rows[code] = {
      nativeName: field("nativeName"),
      dir: field("dir"),
      fontGroup: field("fontGroup"),
      ogLocale: field("ogLocale"),
      intlTag: field("intlTag"),
      pluralCategories: /pluralCategories: ([^\n]+),\n/.exec(block)?.[1],
    };
  }
  return rows;
}

// --- one list ------------------------------------------------------------------------------------------

test("one list of fifteen: the plain list, the typed one and the domain's agree, in the owner's order", () => {
  const domain = /export const SITE_LOCALES = \[([^\]]+)\]/.exec(
    readFileSync(DOMAIN("site/site.ts"), "utf8"),
  );
  const codes = [...domain[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(codes.length, 15);
  assert.deepEqual([...LOCALE_CODES], codes);
  assert.deepEqual([...LOCALES], codes);
  assert.equal(LOCALE_ALT, codes.join("|"));
  assert.deepEqual(codes, [
    "en",
    "ar",
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "ru",
    "zh-Hans",
    "fr",
    "es",
    "pt-BR",
    "de",
    "tr",
  ]);
  // classic sites keep three
  assert.deepEqual([...CLASSIC_LOCALES], ["en", "ar", "ru"]);
  assert.match(
    readFileSync(DOMAIN("site/site.ts"), "utf8"),
    /CLASSIC_SITE_LOCALES\s*=\s*\[\s*"en",\s*"ar",\s*"ru",?\s*\]/,
  );
});

test("the sites app's view of each language is the domain's table: own name, direction, font group, og:locale, Intl tag", () => {
  const table = domainTable();
  assert.deepEqual(Object.keys(table), [...LOCALES]);
  for (const l of LOCALES) {
    const row = table[l];
    const v = LOCALE_VIEW[l];
    assert.equal(v.native, row.nativeName, `${l} nativeName`);
    assert.equal(v.dir, row.dir, `${l} dir`);
    assert.equal(v.group, row.fontGroup, `${l} font group`);
    assert.equal(v.intl, row.intlTag, `${l} Intl tag`);
    assert.equal(ogLocale(l, null), row.ogLocale, `${l} og:locale`);
    assert.equal(LANGUAGE_NAMES[l], row.nativeName);
    assert.equal(dirFor(l), row.dir);
  }
});

test("the domain's plural categories are the ones ICU has for each language (CLDR), and a plural phrase reads them", () => {
  const table = domainTable();
  for (const l of LOCALES) {
    const listed = JSON.parse(
      (table[l].pluralCategories ?? "[]").replace(/^ONE_OTHER$/, '["one","other"]'),
    );
    const icu = new Intl.PluralRules(LOCALE_VIEW[l].intl).resolvedOptions().pluralCategories;
    assert.deepEqual([...listed].sort(), [...icu].sort(), `${l} plural categories`);
  }
  // Each form of each language picks its own text; a form the phrase has no text for reads `other`,
  // digits are Latin, and the count is filled where `{count}` stands.
  const all = (l) =>
    Object.fromEntries(
      [...new Intl.PluralRules(LOCALE_VIEW[l].intl).resolvedOptions().pluralCategories].map((c) => [
        c,
        `{count} ${c}`,
      ]),
    );
  const pick = (l, n) => plural(l, all(l), n);
  // Arabic: zero, one, two, few, many, other
  assert.equal(pick("ar", 0), "0 zero");
  assert.equal(pick("ar", 1), "1 one");
  assert.equal(pick("ar", 2), "2 two");
  assert.equal(pick("ar", 3), "3 few");
  assert.equal(pick("ar", 11), "11 many");
  assert.equal(pick("ar", 100), "100 other");
  // Russian: one, few, many, other
  assert.deepEqual(
    [1, 2, 5, 21].map((n) => pick("ru", n)),
    ["1 one", "2 few", "5 many", "21 one"],
  );
  // French, Spanish, Portuguese: one, many (millions), other; 0 is one in French and Portuguese
  assert.equal(pick("fr", 0), "0 one");
  assert.equal(pick("fr", 1), "1 one");
  assert.equal(pick("fr", 2), "2 other");
  assert.equal(pick("fr", 1_000_000), "1000000 many");
  assert.equal(pick("es", 1), "1 one");
  assert.equal(pick("es", 1_000_000), "1000000 many");
  assert.equal(pick("pt-BR", 1_000_000), "1000000 many");
  // The catalogue holds one and other only (pluralRequired): many reads other
  assert.equal(
    plural("fr", { one: "{count} séance", other: "{count} séances" }, 1_000_000),
    "1000000 séances",
  );
  assert.equal(plural("es", { one: "{count} clase", other: "{count} clases" }, 3), "3 clases");
  // Hindi, Bengali (0 and 1 are one), German, Turkish, Urdu, Persian, Malayalam: one, other
  assert.equal(pick("hi", 0), "0 one");
  assert.equal(pick("hi", 2), "2 other");
  for (const l of ["de", "tr", "ur", "fa", "ml"]) {
    assert.equal(pick(l, 1), "1 one", l);
    assert.equal(pick(l, 2), "2 other", l);
  }
  // Chinese: other only
  for (const n of [0, 1, 2, 11]) assert.equal(pick("zh-Hans", n), `${n} other`);
  // Filipino has one for 1, 2 and 3 (CLDR) and other for the rest
  assert.equal(pick("fil", 1), "1 one");
  assert.equal(pick("fil", 4), "4 other");
});

// --- direction, digits, dates ---------------------------------------------------------------------------

test("three languages read right to left: Arabic, Urdu and Persian; every other reads left to right", () => {
  const rtl = LOCALES.filter((l) => dirFor(l) === "rtl");
  assert.deepEqual(rtl, ["ar", "ur", "fa"]);
  for (const l of LOCALES) assert.equal(isRtl(l), rtl.includes(l), l);
  // the Arabic comma for all three, the full-width comma for Chinese, the plain one elsewhere
  for (const l of ["ar", "ur", "fa"]) assert.equal(commaOf(l), "، ");
  assert.equal(commaOf("zh-Hans"), "，");
  for (const l of ["en", "hi", "ru", "de"]) assert.equal(commaOf(l), ", ");
});

test("dates and times: Intl in the visitor's language, Latin digits in all fifteen, English in the British order", () => {
  const day = new Date("2026-11-14T12:00:00Z");
  const NON_LATIN_DIGITS = /[٠-٩۰-۹०-९০-৯൦-൯]/;
  const sample = (l, opts) =>
    new Intl.DateTimeFormat(intl(l), { ...opts, timeZone: "UTC" }).format(day);
  assert.equal(
    sample("en", { weekday: "long", day: "numeric", month: "long" }),
    "Saturday 14 November",
  );
  const SCRIPT = {
    ar: /[؀-ۿ]/,
    ur: /[؀-ۿ]/,
    fa: /[؀-ۿ]/,
    hi: /[ऀ-ॿ]/,
    bn: /[ঀ-৿]/,
    ml: /[ഀ-ൿ]/,
    ru: /[Ѐ-ӿ]/,
    "zh-Hans": /[一-鿿]/,
  };
  for (const l of LOCALES) {
    const long = sample(l, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    assert.match(long, /14/, `${l}: the day is 14 in Latin digits (${long})`);
    assert.match(long, /2026/, l);
    assert.equal(NON_LATIN_DIGITS.test(long), false, `${l}: ${long}`);
    if (SCRIPT[l])
      assert.match(long, SCRIPT[l], `${l} spells the weekday and month in its script (${long})`);
    // a clock time is two-digit 24-hour in every language
    const clock = new Intl.DateTimeFormat(intl(l), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      numberingSystem: "latn",
      timeZone: "UTC",
    }).format(new Date("2026-11-14T16:05:00Z"));
    assert.equal(clock, "16:05", l);
    // the Persian calendar and every other non-Gregorian one is set aside
    assert.match(sample(l, { year: "numeric" }), /^2026/, `${l} year`);
    // money is the currency code, then Latin digits, in every language
    assert.match(siteMoney({ amountMinor: 45000, currency: "AED" }), /^AED.450\.00$/);
  }
  // times and lists written in words: each language's own "from … to …"
  for (const l of LOCALES) {
    const span = clockSpan("09:00", "10:00", l);
    assert.ok(span.includes("09:00") && span.includes("10:00"), `${l}: ${span}`);
    assert.equal(span.includes("{"), false, l);
  }
  assert.equal(clockSpan("09:00", "10:00", "en"), "09:00 to 10:00");
  assert.equal(clockSpan("09:00", "10:00", "ar"), "من 09:00 إلى 10:00");
  assert.equal(clockSpan("09:00", "10:00", "ru"), "с 09:00 до 10:00");
  assert.equal(clockSpan("09:00", "10:00", "de"), "09:00 bis 10:00");
  assert.match(whenLine("2026-11-14T09:00", "2026-11-14T10:00", "ur"), /، .*09:00/);
  // the languages that spell the month out (their short names are not words a person reads)
  for (const l of ["ar", "ur", "fa", "hi", "bn", "ml"]) assert.equal(spellsOut(l), true, l);
  for (const l of ["en", "ru", "zh-Hans", "de", "tr", "fil", "fr", "es", "pt-BR"])
    assert.equal(spellsOut(l), false, l);
});

// --- fonts and sheets -----------------------------------------------------------------------------------

/** `U+0900-097F, U+200C` into [lo, hi] pairs. */
const ranges = (text) =>
  [...text.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)].map((m) => [
    parseInt(m[1], 16),
    parseInt(m[2] ?? m[1], 16),
  ]);
/** The faces of a sheet: family, weight and the unicode ranges they cover. */
const facesIn = (css) =>
  [...css.matchAll(/@font-face\{([^}]*)\}/g)].map((m) => ({
    family: /font-family:"([^"]+)"/.exec(m[1])?.[1],
    file: /fonts\/([^"]+)"/.exec(m[1])?.[1],
    weight: /font-weight:([^;]+)/.exec(m[1])?.[1],
    ranges: ranges(/unicode-range:([^;]+)/.exec(m[1])?.[1] ?? ""),
  }));
const SITE_CSS = read("public", "v3", "site.css");
const sheetOf = (l) => {
  const n = scriptSheet(l);
  return n ? read("public", "v3", "generated", `${n}.css`) : "";
};

/** The faces a page in `l` can draw its text with: site.css's (Latin, Arabic, Cyrillic) and its own sheet's. */
const facesFor = (l) => [...facesIn(SITE_CSS), ...facesIn(sheetOf(l))];
const covers = (faces, family, cp) =>
  faces.some((f) => f.family === family && f.ranges.some(([a, b]) => cp >= a && cp <= b));

test("each script's sheet: its families, three weights, files that exist, and nothing in site.css", () => {
  assert.deepEqual(Object.fromEntries(LOCALES.map((l) => [l, scriptSheet(l)])), {
    en: null,
    ar: null,
    hi: "script-deva",
    ur: "script-arab",
    bn: "script-beng",
    ml: "script-mlym",
    fil: null,
    fa: "script-arab",
    ru: null,
    "zh-Hans": "script-hans",
    fr: null,
    es: null,
    "pt-BR": null,
    de: null,
    tr: "script-latx",
  });
  const FAMILY = {
    hi: "Noto Sans Devanagari",
    bn: "Noto Sans Bengali",
    ml: "Noto Sans Malayalam",
    ur: "Noto Sans Arabic",
    fa: "Vazirmatn",
  };
  for (const [l, family] of Object.entries(FAMILY)) {
    const own = facesIn(sheetOf(l)).filter((f) => f.family === family);
    assert.deepEqual(
      own.map((f) => f.weight),
      ["400 500", "600 700", "800 900"],
      `${l} weights`,
    );
    for (const f of own) {
      assert.ok(existsSync(join(SITES, "public", "v3", "fonts", f.file)), f.file);
      assert.ok(f.ranges.length > 0, `${f.file} has a unicode-range`);
    }
    // never in the one sheet: a page of another script must not pay for it
    assert.equal(SITE_CSS.includes(family), false, `${family} is not in site.css`);
  }
  // Chinese loads no web font at all; Turkish only the five letters
  assert.equal(facesIn(sheetOf("zh-Hans")).length, 0);
  const tr = facesIn(sheetOf("tr"));
  assert.equal(tr.length, 7);
  for (const f of tr)
    assert.deepEqual(
      f.ranges,
      [
        [0x11e, 0x11f],
        [0x130, 0x130],
        [0x15e, 0x15f],
      ],
      f.file,
    );
  for (const l of ["en", "ar", "ru", "fil", "fr", "es", "pt-BR", "de"])
    assert.equal(scriptSheetHref(l), null, l);
  assert.equal(scriptSheetHref("hi"), "/v3/generated/script-deva.css?v=1");
  // the one sheet keeps its budget (the whole point of per-script sheets)
  // (the verification marks have their own sheet, styles/v3/marks; same cap as site-v2.test.mjs)
  assert.ok(SITE_CSS.length <= 100_000, `${SITE_CSS.length} bytes`);
});

test("no tofu: every letter of each language's sample text lies in a declared range of a face its page loads", () => {
  assert.deepEqual(
    [...SAMPLE_LOCALES].sort(),
    LOCALES.filter((l) => l !== "en" && l !== "ar" && l !== "ru").sort(),
  );
  const FAMILY = {
    hi: "Noto Sans Devanagari",
    bn: "Noto Sans Bengali",
    ml: "Noto Sans Malayalam",
    ur: "Noto Sans Arabic",
    fa: "Vazirmatn",
  };
  for (const l of SAMPLE_LOCALES) {
    const text = [
      "Menu",
      "Train like an eagle",
      "Book a trial",
      "Programmes and timetable, every day of the week of the year",
    ]
      .map((en) => sampleText(l, en))
      .join(" ");
    const faces = facesFor(l);
    for (const ch of new Set(text)) {
      const cp = ch.codePointAt(0);
      // blanks, digits and ASCII punctuation are Barlow's; combining joiners ride with the script
      if (l === "zh-Hans" && cp >= 0x2e80) continue; // the system CJK face (no web font by decision)
      const family =
        FAMILY[l] && cp > 0x7f && !(cp >= 0x2000 && cp <= 0x206f && ![0x200c, 0x200d].includes(cp))
          ? FAMILY[l]
          : "Barlow";
      assert.ok(
        covers(faces, family, cp) || covers(faces, "Barlow", cp),
        `${l}: U+${cp.toString(16).toUpperCase()} (${ch}) is in no declared range`,
      );
    }
  }
  // Turkish capitals and lower case, in Barlow and Barlow Condensed
  for (const family of ["Barlow", "Barlow Condensed"])
    for (const ch of "ĞğİıŞş")
      assert.ok(covers(facesFor("tr"), family, ch.codePointAt(0)), `${family} ${ch}`);
  // German, French, Spanish, Portuguese and Filipino letters are in the Latin files already
  for (const ch of "äöüßÄÖÜẞ".replace("ẞ", "") + "éèêëàâçîïôœùûüÿñáíóúãõ")
    assert.ok(covers(facesIn(SITE_CSS), "Barlow", ch.codePointAt(0)), ch);
  // Persian and Urdu letters Tajawal lacks are in their own faces
  for (const ch of "ٹڈڑںے")
    assert.ok(covers(facesFor("ur"), "Noto Sans Arabic", ch.codePointAt(0)), ch);
  for (const ch of "پچژگکی") assert.ok(covers(facesFor("fa"), "Vazirmatn", ch.codePointAt(0)), ch);
});

test("type for each script: upright, 800, no capitals, no slant, no tracking; taller lines; Chinese at 16 px on 1.7", () => {
  const rule = (l) => {
    const css = sheetOf(l);
    const m = new RegExp(`\\.ax\\[lang="${l}"\\],\\.ax \\[lang="${l}"\\]\\{([^}]*)\\}`).exec(css);
    assert.ok(m, `${l} has its token rule`);
    return m[1];
  };
  for (const l of ["hi", "bn", "ml", "ur", "fa"]) {
    const r = rule(l);
    assert.match(r, /--st-d-style:normal/, l);
    assert.match(r, /--st-d-weight:800/, l);
    assert.match(r, /--st-d-case:none/, l);
    assert.match(r, /--st-d-track:0/, l);
    assert.match(r, /--st-d-font:initial/, l); // the academy's heading pairing never overrides a script's face
    assert.match(r, /--st-fs-body:17px/, l);
    assert.match(
      sheetOf(l),
      new RegExp(`\\[lang="${l}"\\] \\.st-site\\{line-height:1\\.8`),
      `${l} body line`,
    );
    // letters never tracked or capitalised (Arabic-script joins break under letter-spacing)
    assert.match(
      sheetOf(l),
      new RegExp(
        `\\.ax\\.ax\\[lang="${l}"\\] :where\\(\\*\\)[^{]*\\{letter-spacing:0;text-transform:none`,
      ),
      l,
    );
    // a Latin run keeps Barlow, a big figure is upright
    assert.match(
      sheetOf(l),
      new RegExp(
        `\\[lang="${l}"\\] :is\\(a,span,b,bdi\\)\\[lang="en"\\]\\{font-family:var\\(--font-sans\\)`,
      ),
      l,
    );
    assert.match(
      sheetOf(l),
      new RegExp(`\\[lang="${l}"\\] \\.st-num-v[^{]*\\{font-style:normal;font-weight:800`),
      l,
    );
  }
  assert.match(rule("zh-Hans"), /--st-fs-body:16px/);
  assert.match(sheetOf("zh-Hans"), /\[lang="zh-Hans"\] \.st-site\{line-height:1\.7/);
  assert.match(rule("zh-Hans"), /PingFang SC/);
  assert.equal(/Noto Sans SC/.test(sheetOf("zh-Hans")), true); // in the system stack, never a file
  assert.equal(/url\(/.test(sheetOf("zh-Hans")), false);
  // Devanagari, Bengali and Malayalam have the tallest lines
  assert.match(sheetOf("ml"), /\.st-site\{line-height:1\.85/);
  // Urdu and Persian are one sheet, each with its own face
  assert.match(rule("ur"), /"Noto Sans Arabic"/);
  assert.match(rule("fa"), /Vazirmatn/);
  assert.equal(/Tajawal/.test(sheetOf("ur")), false);
});

test("the right-to-left rules written for Arabic reach Urdu and Persian too", () => {
  // the Arabic-only rules of the one sheet turn off letter-spacing and capitals; the script sheet does the
  // same for every element of an Urdu or Persian page (and for Latin runs inside it)
  const arab = sheetOf("ur");
  assert.equal(sheetOf("fa"), arab, "one sheet");
  for (const l of ["ur", "fa"]) {
    assert.match(arab, new RegExp(`\\.ax\\.ax\\[lang="${l}"\\] :where\\(\\*\\)`));
    assert.match(arab, new RegExp(`\\[lang="${l}"\\] :is\\(a,span,b,bdi\\)\\[lang="en"\\]`));
  }
  // mirroring follows dir, which the layout sets from the language (rtl for all three)
  const layout = read("src", "src", "app", "[locale]", "layout.tsx");
  assert.match(layout, /dir=\{dirFor\(locale\)\}/);
  assert.match(layout, /lang=\{locale\}/);
  // money in the Arabic-script languages stays left to right, as it does in Arabic
  assert.match(read("src", "components", "site", "kit.tsx"), /isRtl\(ctx\.locale\) \? "st-ltr"/);
  // the generic helpers keep isolating: a Latin run (an email, "Powered by Academorix") is its own language
  assert.match(read("src", "components", "site", "frame.tsx"), /lang="en"/);
});

// --- routing, hreflang, sitemap, classic ------------------------------------------------------------------

test("a language is served under its exact code prefix; English and the default stay unprefixed", () => {
  for (const l of LOCALES) assert.equal(localeFor(l, "en"), l);
  assert.equal(isLocale("zh-Hans"), true);
  assert.equal(isLocale("zh-hans"), false);
  assert.equal(localizeHref("/timetable", "hi", "en"), "/hi/timetable");
  assert.equal(localizeHref("/", "zh-Hans", "en"), "/zh-Hans");
  assert.equal(localizeHref("/trial", "pt-BR", "en"), "/pt-BR/trial");
  assert.equal(localizeHref("/trial", "en", "en"), "/trial");
  assert.equal(localizeHref("/trial", "ur", "ur"), "/trial");
  for (const [path, prefix] of [
    ["/hi", "/hi"],
    ["/zh-Hans/programmes", "/zh-Hans"],
    ["/pt-BR", "/pt-BR"],
    ["/fil/trial", "/fil"],
  ])
    assert.equal(LOCALE_PREFIX.exec(path)?.[0], prefix, path);
  for (const path of ["/filter", "/hindi", "/zh-hans", "/de-x", "/about/hi"])
    assert.equal(LOCALE_PREFIX.test(path), false, path);
  // every route pattern of the app reads the same list
  const config = read("next.config.mjs");
  assert.match(
    config,
    /import \{ LOCALE_ALT \} from "\.\/src\/constants\/locale-codes\.constant\.mjs"/,
  );
  assert.equal(
    /\(en\|ar\|ru\)/.test(config),
    false,
    "no three-language pattern left in next.config.mjs",
  );
  assert.match(read("src", "functions", "security-headers.function.mjs"), /\$\{LOCALE_ALT\}/);
});

const PAGE = (path, title) => ({ id: path, path, title, sections: [] });
const everyTitle = (en) => Object.fromEntries(LOCALES.map((l) => [l, `${en} ${l}`]));

test("hreflang, x-default and the sitemap list every enabled language by its BCP-47 code", () => {
  const home = PAGE("/", everyTitle("Home"));
  const alt = languageAlternates("https://elite.example", home, "en", [...LOCALES]);
  assert.deepEqual(Object.keys(alt), [...LOCALES, "x-default"]);
  assert.equal(alt["zh-Hans"], "https://elite.example/zh-Hans");
  assert.equal(alt["pt-BR"], "https://elite.example/pt-BR");
  assert.equal(alt.en, "https://elite.example");
  assert.equal(alt["x-default"], "https://elite.example");
  // a language the academy switched off is never offered
  assert.deepEqual(pageLocales(home, "en", ["en", "hi", "tr"]), ["en", "hi", "tr"]);
  assert.equal(localeEnabled(["en", "hi"], "de", "en"), false);
  assert.equal(localeEnabled(["en", "hi"], "hi", "en"), true);
  // the default language is always on, wherever it sits
  assert.equal(localeEnabled(["hi"], "ur", "ur"), true);
  const site = { defaultLocale: "en", pages: [home], menus: { header: [], footer: [] }, seo: {} };
  const entries = sitemapEntries({
    site,
    primaryHost: "elite.example",
    publishedAt: "2026-11-10T09:00:00Z",
    indexable: true,
    enabled: [...LOCALES],
  });
  assert.equal(entries.length, 15);
  assert.deepEqual(entries.map((e) => e.url).slice(0, 4), [
    "https://elite.example",
    "https://elite.example/ar",
    "https://elite.example/hi",
    "https://elite.example/ur",
  ]);
  for (const e of entries)
    assert.deepEqual(Object.keys(e.alternates.languages), [...LOCALES, "x-default"]);
  // og:locale: the language's own territory unless the academy has a country
  assert.equal(ogLocale("zh-Hans", null), "zh_CN");
  assert.equal(ogLocale("pt-BR", null), "pt_BR");
  assert.equal(ogLocale("hi", "AE"), "hi_AE");
  assert.equal(ogLocale("fil", ""), "fil_PH");
});

test("a classic (schema 1) site keeps en, ar and ru and serves no other prefix", () => {
  const home = PAGE("/", everyTitle("Home"));
  // no enabled list: only the three, whatever titles the pages hold
  assert.deepEqual(pageLocales(home, "en"), ["en", "ar", "ru"]);
  for (const l of ["hi", "ur", "zh-Hans", "pt-BR", "tr"])
    assert.equal(localeEnabled(null, l, "en"), false, l);
  for (const l of ["en", "ar", "ru"]) assert.equal(localeEnabled(null, l, "en"), true, l);
  const classic = sitemapEntries({
    site: { defaultLocale: "en", pages: [home], menus: { header: [], footer: [] }, seo: {} },
    primaryHost: "falcons.example",
    publishedAt: null,
    indexable: true,
  });
  assert.equal(classic.length, 3);
  assert.deepEqual(Object.keys(classic[0].alternates.languages), ["en", "ar", "ru", "x-default"]);
  // the classic renderer and its files are untouched
  for (const f of [
    "src/components/sections/sections.tsx",
    "src/components/not-found/not-found.tsx",
  ])
    assert.equal(/locales\.ts|LOCALE_VIEW/.test(read(...f.split("/"))), false, f);
});

test("siteMoney's currency digits are the domain's: the same exponent table, integer minor units", () => {
  // src/functions/intl.function.ts takes type-only imports (the tests load it directly), so its copy of the exponent
  // table is pinned to `currencyExponent` in @academorix/domain here: they can not drift apart.
  const domain = readFileSync(
    join(
      SITES,
      "..",
      "..",
      "packages",
      "academorix",
      "domain",
      "src",
      "core",
      "billing",
      "billing.ts",
    ),
    "utf8",
  );
  const body = /export function currencyExponent\(currency: string\): number \{([\s\S]*?)\n\}/.exec(
    domain,
  )?.[1];
  const three = /\[([^\]]+)\]\.includes\(currency\) \? 3 : 2/
    .exec(body ?? "")?.[1]
    .split(",")
    .map((c) => c.trim().replaceAll('"', ""));
  assert.ok(three && three.length >= 4, "the domain's three-digit currencies are found");
  const ours = /\[([^\]]+)\]\.includes\(currency\) \? 3 : 2/
    .exec(read("src", "functions", "intl.function.ts"))?.[1]
    .split(",")
    .map((c) => c.trim().replaceAll('"', ""));
  assert.deepEqual(ours, three, "the site's table is the domain's");
  for (const c of three)
    assert.match(siteMoney({ amountMinor: 12345, currency: c }), /^[A-Z]{3}.12\.345$/, c);
  for (const c of ["AED", "SAR", "USD", "EUR"])
    assert.match(siteMoney({ amountMinor: 12345, currency: c }), /^[A-Z]{3}.123\.45$/, c);
});

test("the footer's store badges are the app page's: the catalogue's words in the visited language, no English picture", () => {
  const banner = read("src", "components", "site", "app", "banner.tsx");
  assert.match(banner, /<StoreBadges app=\{app\} ctx=\{ctx\} \/>/);
  assert.equal(
    /<img|badges\//.test(banner.slice(banner.indexOf("export function FootAppLine"))),
    false,
  );
  assert.equal(
    existsSync(join(SITES, "public", "v3", "badges")),
    false,
    "the English badge pictures are gone",
  );
  const parts = read("src", "components", "site", "app", "parts.tsx");
  assert.match(parts, /w\.appStoreSmall/);
  assert.match(parts, /w\.playSmall/);
});

// --- the language menu --------------------------------------------------------------------------------------

test("the header shows the menu for any choice; more than four languages are a menu in the footer and phone; never a flag", () => {
  const menu = read("src", "components", "site", "lang-menu.tsx");
  assert.match(menu, /INLINE_LANGUAGES = 4/);
  assert.match(menu, /ctx\.languages\.length > INLINE_LANGUAGES/);
  // every choice is a link with its own hreflang and lang, in its own script, the visited one marked
  assert.match(menu, /aria-current=\{l === ctx\.locale \? "true" : undefined\}/);
  assert.match(menu, /hrefLang=\{l\}/);
  assert.match(menu, /lang=\{l\}/);
  assert.match(menu, /<span dir=\{dirFor\(l\)\}>\{LANGUAGE_NAMES\[l\]\}<\/span>/);
  // the visited one: the check at the end (and the slanted bar, below), never the dot (ACA-1038)
  assert.equal(
    menu.match(
      /l === ctx\.locale \? \(?\s*<Ic className="(?:st-menu-end )?st-lang-tick" name="check"/g,
    )?.length,
    2,
  );
  assert.doesNotMatch(menu, /menu-dot/);
  assert.equal(/flag|emoji|🇦|🇬/i.test(menu.replace(/\/\*[\s\S]*?\*\//g, "")), false);
  const frame = read("src", "components", "site", "frame.tsx");
  // the header opens the menu from the second language (ACA-1038: the quiet trigger, never one
  // "other language" link); the footer and the phone menu from the fifth
  assert.match(menu, /HEADER_INLINE_LANGUAGES = 1/);
  assert.match(frame, /headerLangsAreMenu\(ctx\) \? <LangMenu ctx=\{ctx\} \/> : null/);
  assert.doesNotMatch(frame, /className="st-lang"/);
  // the trigger: a globe and the visited language in its own name and direction
  assert.match(
    menu,
    /<Ic name="globe" \/>\s*<span dir=\{dirFor\(ctx\.locale\)\} lang=\{ctx\.locale\}>/,
  );
  // the footer's and the phone menu's links write each name in its own direction too
  assert.match(frame, /<span dir=\{dirFor\(to\)\}>\{LANGUAGE_NAMES\[to\]\}<\/span>/);
  assert.match(frame, /langsAreMenu\(ctx\) \? \(\s*<LangRow ctx=\{ctx\} \/>/);
  assert.match(frame, /<LangMenu ctx=\{ctx\} up \/>/);
  assert.match(frame, /<LangRow ctx=\{ctx\} \/>/);
  // the menu's sheet is its own file, linked by the menu: the one sheet keeps its budget
  assert.match(menu, /\/v3\/generated\/lang\.css/);
  const css = read("public", "v3", "generated", "lang.css");
  assert.match(
    css,
    /\.st-langmenu\{position:absolute;inset-block-start:calc\(100% \+ 8px\);inset-inline-end:0/,
  );
  assert.match(css, /max-height:min\(70vh,480px\);overflow-y:auto/);
  assert.match(
    css,
    /\.st-langpop-up \.st-langmenu\{inset-block-start:auto;inset-block-end:calc\(100% \+ 8px\)/,
  );
  // 40 px rows that never touch (the menu's 4 px gap)
  assert.match(css, /\.st-langmenu \.menu-i\{height:40px/);
  // the current row's slanted bar at the inline start, in the link colour, mirrored right to left
  assert.match(
    css,
    /\.st-langmenu \.menu-i\[aria-current\]::before,\.ax \.st-menu-lg \.st-menu-l a\[aria-current\]::before\{content:"";position:absolute;inset-inline-start:2px;[^}]*background:var\(--link\);transform:skewX\(var\(--lean\)\)\}/,
  );
  assert.match(
    css,
    /\[dir="rtl"\] \.st-langmenu \.menu-i\[aria-current\]::before,[^{]*\{transform:skewX\(calc\(-1 \* var\(--lean\)\)\)\}/,
  );
  assert.match(css, /\.st-lang-tick\{flex:none;margin-inline-start:auto;color:var\(--link\)\}/);
});

test("a language code in another case is a permanent redirect to the exact code, for every language", () => {
  for (const code of LOCALES) {
    for (const wrong of new Set([code.toLowerCase(), code.toUpperCase()])) {
      if (wrong === code) {
        assert.equal(canonicalLocalePath(`/${wrong}/trial`), null, `${wrong} needs no move`);
        continue;
      }
      assert.equal(exactLocale(wrong), code, wrong);
      assert.equal(canonicalLocalePath(`/${wrong}`), `/${code}`, wrong);
      assert.equal(
        canonicalLocalePath(`/${wrong}/programmes/u10`),
        `/${code}/programmes/u10`,
        wrong,
      );
    }
  }
  assert.equal(canonicalLocalePath("/zh-hans"), "/zh-Hans");
  assert.equal(canonicalLocalePath("/pt-br/trial"), "/pt-BR/trial");
  assert.equal(canonicalLocalePath("/PT-BR/"), "/pt-BR/");
  // only the first segment is a language; no page, asset or look-alike moves
  for (const path of [
    "/",
    "/about/zh-hans",
    "/hindi",
    "/zh-hans-x",
    "/zh",
    "/_next/static/x.js",
    "/~preview/abc/zh-hans",
  ])
    assert.equal(canonicalLocalePath(path), null, path);
  const res = canonicalLocaleRedirect(
    new Request("https://elite.sites.example/zh-hans/timetable?branch=a&x=1"),
  );
  assert.equal(res.status, 308);
  assert.equal(res.headers.get("location"), "/zh-Hans/timetable?branch=a&x=1");
  assert.equal(
    canonicalLocaleRedirect(new Request("https://elite.sites.example/pt-br", { method: "HEAD" }))
      .status,
    308,
  );
  assert.equal(canonicalLocaleRedirect(new Request("https://elite.sites.example/pt-BR")), null);
  assert.equal(
    canonicalLocaleRedirect(new Request("https://elite.sites.example/pt-br", { method: "POST" })),
    null,
  );
  assert.equal(res.headers.has("set-cookie"), false);
  // the Worker answers it before the app runs; the page route and the layout do the same under next dev
  assert.match(
    read("src", "worker", "custom-worker.mjs"),
    /canonicalLocaleRedirect\(request\)[\s\S]*?const served = openNext\.fetch/,
  );
  assert.match(
    read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx"),
    /exactLocale\(asked\)[\s\S]*?permanentRedirect\(/,
  );
  assert.match(read("src", "src", "app", "[locale]", "layout.tsx"), /exactLocale\(segment\)/);
});

test("an academy's Latin name inside a right-to-left sentence is isolated like a phone number; left to right is untouched", () => {
  const FSI = "\u2068";
  const PDI = "\u2069";
  for (const l of ["ar", "ur", "fa"]) {
    assert.equal(isolateLatin("Elite Sports", l), `${FSI}Elite Sports${PDI}`, l);
    assert.equal(
      fill("© {year} {name}", { year: 2026, name: "Elite Sports" }, l),
      `© 2026 ${FSI}Elite Sports${PDI}`,
      l,
    );
  }
  // no Latin letter (an Arabic name, digits, a time), a number, an already isolated text, no language
  assert.equal(fill("{name}", { name: "نادي النخبة" }, "ar"), "نادي النخبة");
  assert.equal(fill("{a} {n}", { a: "09:00", n: 4 }, "ur"), "09:00 4");
  assert.equal(fill("{name}", { name: `${FSI}Elite${PDI}` }, "fa"), `${FSI}Elite${PDI}`);
  assert.equal(fill("{name}", { name: "Elite" }), "Elite");
  assert.equal(fill("{name} {gone}", { name: "Elite" }, "ar"), `${FSI}Elite${PDI} `);
  for (const l of LOCALES.filter((c) => !isRtl(c))) {
    assert.equal(fill("{name}", { name: "Elite Sports" }, l), "Elite Sports", l);
    assert.equal(isolateLatin("Elite Sports", l), "Elite Sports", l);
  }
  // the places that write a name by hand take the same path
  for (const f of [
    "booking-forms/trial.tsx",
    "booking-forms/register.tsx",
    "widgets/forms-register.tsx",
    "widgets/forms-enquiry.tsx",
  ])
    assert.doesNotMatch(
      read("src", "components", "site", f),
      /\.replace\("\{(name|group|place|what|academy)\}", (?!isolateLatin)/,
      f,
    );
});

test("hyphenation: Indic, Arabic-script and Chinese text is never hyphenated (manual, at the script's own rule)", () => {
  for (const [sheet, lang] of [
    ["script-deva", "hi"],
    ["script-beng", "bn"],
    ["script-mlym", "ml"],
    ["script-arab", "ur"],
    ["script-arab", "fa"],
    ["script-hans", "zh-Hans"],
  ])
    assert.match(
      read("public", "v3", "generated", `${sheet}.css`),
      new RegExp(`\\[lang="${lang}"\\][^}]*hyphens:manual`),
      lang,
    );
  // Arabic in the site sheet itself, after the heading rule that turns hyphenation on
  const site = read("public", "v3", "site.css");
  const on =
    site.indexOf(".st-h4{hyphens:auto}") >= 0
      ? site.indexOf(".st-h4{hyphens:auto}")
      : site.indexOf("hyphens:auto");
  const ar = site.indexOf('[lang="ar"] *');
  assert.ok(ar > on && on >= 0, "Arabic is set to manual after the rule that hyphenates headings");
});

// --- the stand-in -------------------------------------------------------------------------------------------

test("sample text keeps placeholders, picks by length and fills only what a text lacks", () => {
  assert.equal(sampleText("hi", "{count} programmes").includes("{count}"), true);
  assert.match(sampleText("de", "Book {name} now"), /^[^{]+\{name\}[^{]+$/);
  assert.equal(sampleText("fr", ""), "");
  const doc = { title: { en: "Home", ar: "الرئيسية" }, n: [{ t: { en: "Hello" } }], plain: "kept" };
  const out = withSampleText(doc, ["hi", "ar", "tr"], LOCALE_CODES);
  assert.equal(out.title.ar, "الرئيسية"); // an existing language is kept
  assert.ok(out.title.hi && out.title.tr);
  assert.ok(out.n[0].t.hi);
  assert.equal(out.plain, "kept");
  assert.equal(doc.title.hi, undefined, "the original is not changed");
  // an unknown text shape is not a site text
  assert.deepEqual(withSampleText({ a: { en: "x", zz: "y" } }, ["hi"], LOCALE_CODES), {
    a: { en: "x", zz: "y" },
  });
});

test("the dev stand-in serves the words shape for all fifteen; a phrase it lacks is absent, never an empty text", async () => {
  const { wordsFor: standIn } = await import("../dev-api.mjs");
  const served = standIn({ free: false }).words;
  assert.deepEqual(Object.keys(served), [...LOCALES]);
  for (const l of LOCALES)
    for (const [k, v] of Object.entries(served[l]))
      assert.ok(typeof v === "string" && v !== "", `${l} ${k}`);
  const api = read("scripts", "dev-api.mjs");
  assert.match(api, /locales: \[\.\.\.LOCALE_CODES\]/);
  assert.match(api, /locales: \["ar", "en", "ur", "fa"\]/);
  assert.match(api, /locales: \["en", "de", "fr", "tr"\]/);
});

// --- the widgets: loader and frames -----------------------------------------------------------------------

test("the widgets loader 1.2.0 knows the fifteen languages and sets dir for the three; 1.0 and 1.1 stay pinned", () => {
  const loader = read("public", "embed", "v1", "loader.js");
  assert.match(loader, /^\/\* Academorix widgets loader 1\.2\.0 \*\//);
  for (const l of LOCALES) assert.ok(loader.includes(`"${l}"`), l);
  assert.match(loader, /const RTL = \["ar", "ur", "fa"\]/);
  assert.equal(read("public", "embed", "v1.2.0", "loader.js"), loader);
  assert.match(
    read("public", "embed", "versions.json"),
    /"1\.0\.0"[\s\S]*"1\.1\.0"[\s\S]*"1\.2\.0"/,
  );
  // older loaders did not change: their language lists are still the three
  for (const v of ["1.0.0", "1.1.0"])
    assert.match(read("public", "embed", `v${v}`, "loader.js"), /\["en", "ar", "ru"/);
  // run the language rule of the loader's source on its own
  const src = read("src", "assets", "src", "assets", "embed", "loader.src.js");
  const known = new Function(
    `${/const LANGS = \[[\s\S]*?\];/.exec(src)[0]}\n${/function known\(tag\) \{[\s\S]*?\n {2}\}/.exec(src)[0]}\nreturn known;`,
  )();
  const cases = {
    hi: "hi",
    "HI-in": "hi",
    "zh-CN": "zh-Hans",
    "zh-Hans": "zh-Hans",
    "zh-TW": "",
    "zh-Hant": "",
    "pt-PT": "pt-BR",
    "pt-br": "pt-BR",
    pt: "pt-BR",
    tl: "fil",
    fil: "fil",
    "fa-IR": "fa",
    ur: "ur",
    de: "de",
    "tr-TR": "tr",
    sw: "",
    "": "",
    auto: "",
    en: "en",
    ru: "ru",
    ar: "ar",
  };
  for (const [tag, want] of Object.entries(cases)) assert.equal(known(tag), want, tag);
});

test("a widget frame declares its colour scheme from the widget's mode, so a dark one has no white canvas", () => {
  const layout = read("src", "src", "app", "embed", "[locale]", "[widget]", "layout.tsx");
  assert.match(layout, /colorScheme: "light dark"/);
  assert.match(layout, /html\[data-embed\]\{color-scheme:light dark\}/);
  assert.match(
    layout,
    /html\[data-embed\]:has\(\[data-embed-theme="light"\]\)\{color-scheme:light\}/,
  );
  assert.match(
    layout,
    /html\[data-embed\]:has\(\[data-embed-theme="dark"\]\)\{color-scheme:dark\}/,
  );
  // the frame's script switches data-embed-theme live, so the scheme follows a host page's change
  assert.match(
    read("public", "embed", "v1", "frame.js"),
    /setAttribute\("data-embed-theme", d\.value\)/,
  );
  // the frame loads its language's script sheet and first-paint fonts, as the site does
  assert.match(layout, /scriptSheetHref\(locale\)/);
  assert.match(layout, /firstPaintFonts\(locale\)/);
  // the site's own pages declare a scheme too (the Viewport of the root layout)
  assert.match(read("src", "src", "app", "[locale]", "layout.tsx"), /colorScheme: "light dark"/);
});

test("the preview note: the README says how to run the Worker locally", () => {
  const readme = read("README.md");
  assert.match(readme, /--local-upstream <slug>\.localhost:3160/);
  assert.match(readme, /ACADEMORIX_APP_ENV:development/);
  assert.match(readme, /SITES_EMBED_FRAMING:dev/);
});
