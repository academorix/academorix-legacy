import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  APP_LOCALES,
  ariaTag,
  catalogOf,
  catalogueOverEnglish,
  directionOf,
  documentLang,
  LOCALE_INFO,
  lowerInSentence,
  offeredLocales,
  OFFER_THRESHOLD,
  pickText,
  QA_LOCALES,
  RTL_LOCALES,
  type CoverageManifest,
} from "./locales.ts";

const FIFTEEN = [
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
];

test("the registry holds the fifteen languages of LANGUAGES-15.md, in order", () => {
  assert.deepEqual([...APP_LOCALES], FIFTEEN);
  assert.equal(new Set(APP_LOCALES.map((c) => LOCALE_INFO[c].nativeLabel)).size, 15);
});

test("a language is written in its own script, with no flag, and only English and Arabic are not Beta", () => {
  for (const code of APP_LOCALES) {
    const info = LOCALE_INFO[code];
    assert.doesNotMatch(info.nativeLabel, /[\u{1F1E6}-\u{1F1FF}]/u, `${code} has a flag`);
    assert.equal(info.beta, code !== "en" && code !== "ar", code);
  }
  assert.equal(LOCALE_INFO.ur.nativeLabel, "اردو");
  assert.equal(LOCALE_INFO["zh-Hans"].nativeLabel, "简体中文");
});

test("Arabic, Urdu and Persian run right to left, every other language left to right", () => {
  for (const code of APP_LOCALES)
    assert.equal(directionOf(code), ["ar", "ur", "fa"].includes(code) ? "rtl" : "ltr", code);
  assert.equal(directionOf("ar-XB"), "rtl");
  assert.equal(directionOf("en-XA"), "ltr");
  assert.deepEqual([...RTL_LOCALES].sort(), ["ar", "ar-XB", "fa", "ur"]);
});

test("the plural forms in the registry are the platform's CLDR cardinal categories", () => {
  for (const code of APP_LOCALES) {
    const rules = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    assert.deepEqual([...rules].sort(), [...LOCALE_INFO[code].plurals].sort(), code);
  }
});

test("plural rules select the right category in each of the fifteen languages", () => {
  const select = (code: string, n: number) => new Intl.PluralRules(code).select(n);
  assert.equal(select("ar", 0), "zero");
  assert.equal(select("ar", 2), "two");
  assert.equal(select("ar", 3), "few");
  assert.equal(select("ar", 11), "many");
  assert.equal(select("ru", 1), "one");
  assert.equal(select("ru", 3), "few");
  assert.equal(select("ru", 5), "many");
  assert.equal(select("zh-Hans", 1), "other");
  assert.equal(select("fr", 1000000), "many");
  assert.equal(select("es", 1000000), "many");
  assert.equal(select("pt-BR", 1000000), "many");
  assert.equal(select("fil", 1), "one");
  assert.equal(select("hi", 0), "one");
  for (const code of ["bn", "ml", "ur", "fa", "de", "tr", "en"])
    assert.equal(select(code, 1), "one");
});

test("numbers and dates use Latin digits and the Gregorian calendar in every language, in the authority's time zone", () => {
  const instant = new Date("2026-11-16T22:30:00Z");
  for (const code of APP_LOCALES) {
    for (const region of [null, "AE"]) {
      const tag = ariaTag(code, region);
      const number = new Intl.NumberFormat(tag).format(1234567.89);
      assert.match(number, /^[\d\s.,'  ’]+$/, `${tag}: ${number}`);
      const date = new Intl.DateTimeFormat(tag, {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: "Asia/Dubai",
      }).format(instant);
      assert.match(date, /17/, `${tag}: the next day in Dubai: ${date}`);
      assert.match(date, /2026/, `${tag}: Gregorian: ${date}`);
      assert.doesNotMatch(date, /[٠-٩۰-۹०-९০-৯൦-൯]/, tag);
    }
  }
});

test("React Aria's tag keeps one region and Latin digits", () => {
  assert.equal(ariaTag("hi"), "hi-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("pt-BR"), "pt-BR-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("pt-BR", "AE"), "pt-AE-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("zh-Hans", "AE"), "zh-Hans-AE-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("ar", "AE"), "ar-AE-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("ar-XB"), "ar-u-ca-gregory-nu-latn");
  assert.equal(ariaTag("en-XA", "PT"), "en-PT-u-ca-gregory-nu-latn");
});

test("a name is the language's own, else the Arabic for Urdu and Persian, else English", () => {
  const name = { en: "Youth Sport Authority", ar: "هيئة رياضة الشباب", hi: "युवा खेल प्राधिकरण" };
  assert.equal(pickText(name, "en"), "Youth Sport Authority");
  assert.equal(pickText(name, "hi"), "युवा खेल प्राधिकरण");
  assert.equal(pickText(name, "ur"), "هيئة رياضة الشباب");
  assert.equal(pickText(name, "fa"), "هيئة رياضة الشباب");
  assert.equal(pickText(name, "fr"), "Youth Sport Authority");
  assert.equal(pickText(name, "zh-Hans"), "Youth Sport Authority");
  assert.equal(pickText({ en: "Pilot", ur: "پائلٹ" }, "ur"), "پائلٹ");
  assert.equal(pickText({ en: "Pilot" }, "ur"), "Pilot");
  // A pseudo-locale reads English.
  assert.equal(pickText(name, "en-XA"), "Youth Sport Authority");
  assert.equal(catalogOf("ar-XB"), "en");
  assert.equal(documentLang("en-XA"), "en");
});

const coverage = (percent: Record<string, number>): CoverageManifest => ({
  locales: Object.fromEntries(Object.entries(percent).map(([k, v]) => [k, { percent: v }])),
});

test("a language is offered when the profile lists it and its catalogue covers 90% of English", () => {
  const manifest = coverage({ en: 100, ar: 100, hi: 100, fr: 89.9, de: OFFER_THRESHOLD, ru: 0 });
  const profile = [...FIFTEEN];
  assert.deepEqual(offeredLocales({ profileLanguages: profile, coverage: manifest }), [
    "en",
    "ar",
    "hi",
    "de",
  ]);
  // English and Arabic are always offered, even with an empty manifest.
  assert.deepEqual(offeredLocales({ profileLanguages: profile, coverage: coverage({}) }), [
    "en",
    "ar",
  ]);
  // The profile narrows the list.
  assert.deepEqual(offeredLocales({ profileLanguages: ["en", "hi"], coverage: manifest }), [
    "en",
    "hi",
  ]);
  // Before the profile is known, every covered language.
  assert.deepEqual(offeredLocales({ coverage: manifest }), ["en", "ar", "hi", "de"]);
});

test("the dev flag offers all fifteen and the QA pseudo-locales", () => {
  assert.deepEqual(
    offeredLocales({ profileLanguages: FIFTEEN, coverage: coverage({}), all: true }),
    [...FIFTEEN, ...QA_LOCALES],
  );
});

test("a language with only part of the catalogue shows English for every other key", () => {
  const en = { "a.one": "One", "a.two": "Two", "a.three": "Three {n}" };
  const partial = catalogueOverEnglish(en, { "a.two": "Dos", "a.gone": "stale", "a.three": "  " });
  assert.deepEqual(partial, { "a.one": "One", "a.two": "Dos", "a.three": "Three {n}" });
  assert.deepEqual(catalogueOverEnglish(en, {}), en);
});

test("a term goes lower case inside a sentence only where the language does, and German nouns keep their capital", () => {
  assert.equal(lowerInSentence("Emirate", "en"), "emirate");
  assert.equal(lowerInSentence("Emirate", "fr"), "emirate");
  assert.equal(lowerInSentence("Bezirk", "de"), "Bezirk");
  assert.equal(lowerInSentence("المنطقة", "ar"), "المنطقة");
  assert.equal(lowerInSentence("İLÇE", "tr"), "ilçe");
});

test("the before-paint script (public/boot.js) knows every language and the right to left ones", () => {
  const boot = readFileSync(new URL("../../public/boot.js", import.meta.url), "utf8");
  const list = (name: string) =>
    new RegExp(`const ${name} = "([^"]+)"`).exec(boot)?.[1]?.split(" ") ?? [];
  assert.deepEqual(list("LANGUAGES"), [...APP_LOCALES, ...QA_LOCALES]);
  assert.deepEqual(list("RTL").sort(), [...RTL_LOCALES].sort());
});

test("every language has its type: a stack in styles-languages.css, its faces declared and their files present", () => {
  const dir = new URL("../../public/fonts/", import.meta.url);
  const css = readFileSync(new URL("../styles-languages.css", import.meta.url), "utf8");
  const faces = readFileSync(new URL("kit-scripts.css", dir), "utf8");
  // The Latin languages keep Barlow; Arabic keeps styles.css and kit-arabic.css.
  for (const code of APP_LOCALES) {
    const font = LOCALE_INFO[code].font;
    if (font === "latin" || font === "arabic") continue;
    const lang = code === "zh-Hans" ? "zh" : code;
    assert.match(css, new RegExp(`:root:lang\\(${lang}\\) \\{`), `no stack for ${code}`);
  }
  // Every non-Latin family the stacks name is declared with a file that exists.
  const named = new Set(
    [...css.matchAll(/"(Noto Sans [A-Za-z]+|Vazirmatn|Roboto(?: Condensed)?)"/g)].map((m) => m[1]),
  );
  assert.ok(named.size >= 8, [...named].join());
  for (const family of named) assert.match(faces, new RegExp(`font-family: "${family}"`), family);
  for (const [, file] of faces.matchAll(/url\(files\/([^)]+)\)/g))
    assert.ok(existsSync(new URL(`files/${file}`, dir)), `${file} is missing`);
});
