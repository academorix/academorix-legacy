#!/usr/bin/env node
/*
 * The Website editor in fifteen languages (owner, 16 Nov 2026): the editor's language table reads
 * the domain's one table, the twelve Beta languages need one honest confirmation the first time an
 * academy turns one on, the chooser's search is case and accent blind in every script, a text
 * written in any of the fifteen counts as text (so readiness is per language), and the editor's
 * screens use the shared language pieces: the switch (segments up to four, a menu beyond), the
 * chooser, the Beta chip, `dir` per field.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SITE_LOCALES,
  SITE_LOCALE_INFO,
} from "../../../../../packages/academorix/domain/src/index.ts";
import {
  LANGUAGES,
  SEGMENT_MAX_LANGUAGES,
  dirOf,
  filterLanguageCodes,
  inCatalogueOrder,
  isBetaLanguage,
  languageInfo,
  nativeName,
  needsBetaConfirm,
  policyLanguagesToCheck,
} from "../../src/components/website/languages.ts";
import {
  languageReadiness,
  missingByPlace,
  missingTranslations,
} from "../../src/components/website/publish-model.ts";

const SRC = new URL("../../src/components/website/", import.meta.url);
const read = (f) => readFileSync(new URL(f, SRC), "utf8");

test("the editor lists the fifteen languages of the domain, in its order, each in its own script", () => {
  assert.deepEqual(
    LANGUAGES.map((l) => l.code),
    [...SITE_LOCALES],
  );
  assert.equal(LANGUAGES.length, 15);
  assert.equal(nativeName("hi"), "हिन्दी");
  assert.equal(nativeName("zh-Hans"), "简体中文");
  assert.equal(nativeName("pt-BR"), "Português");
  for (const l of LANGUAGES) {
    assert.equal(l.native, SITE_LOCALE_INFO[l.code].nativeName);
    assert.ok(l.mark.length > 0 && l.mark.length <= 4, `${l.code} has a short mark`);
  }
  assert.equal(new Set(LANGUAGES.map((l) => l.mark)).size, 15, "no two languages share a mark");
});

test("Arabic, Urdu and Persian read right to left, every other language left to right", () => {
  const rtl = LANGUAGES.filter((l) => dirOf(l.code) === "rtl").map((l) => l.code);
  assert.deepEqual(rtl, ["ar", "ur", "fa"]);
  assert.equal(dirOf("zh-Hans"), "ltr");
  assert.equal(dirOf("not-a-language"), "ltr", "a code it does not know is shown left to right");
  assert.equal(languageInfo("xx").native, "xx");
});

test("the twelve languages after English, Arabic and Russian are Beta", () => {
  const beta = LANGUAGES.filter((l) => l.beta).map((l) => l.code);
  assert.equal(beta.length, 12);
  for (const core of ["en", "ar", "ru"]) assert.equal(isBetaLanguage(core), false);
  assert.equal(isBetaLanguage("hi"), true);
  assert.equal(isBetaLanguage("tr"), true);
});

test("the Beta question is asked once: the first Beta language an academy turns on", () => {
  assert.equal(needsBetaConfirm(["en", "ar"], "hi"), true, "first Beta language");
  assert.equal(needsBetaConfirm(["en", "ar", "hi"], "ur"), false, "already confirmed once");
  assert.equal(needsBetaConfirm(["en"], "ru"), false, "a shipped language never asks");
  assert.equal(needsBetaConfirm([], "de"), true);
});

test("a policy is checked in the required languages and any language the academy started", () => {
  const sec = (o) => ({ id: "custom_1", heading: o.heading ?? {}, paragraphs: o.paragraphs ?? {} });
  const content = {
    title: { en: "Privacy", hi: "गोपनीयता" },
    sections: [sec({ heading: { en: "Data" }, paragraphs: { en: ["x"], de: ["  "] } })],
  };
  const all = [...SITE_LOCALES];
  assert.deepEqual(policyLanguagesToCheck(content, all, ["en"]), ["en", "hi"], "hi was started");
  assert.deepEqual(
    policyLanguagesToCheck({ title: { en: "P" }, sections: [] }, all, ["en", "ar"]),
    ["en", "ar"],
    "a language with no words never blocks",
  );
});

test("turning on a Beta language writes the academy's confirmation on the draft", () => {
  const src = read("settings-drawer.tsx");
  assert.match(src, /betaConfirmed: inCatalogueOrder/, "betaConfirmed is sent with the language");
  assert.match(src, /needsBetaConfirm\(doc\.betaConfirmed/, "asked from what is confirmed");
});

test("the chooser searches native name, English name and code without case or accents", () => {
  const all = [...SITE_LOCALES];
  assert.deepEqual(filterLanguageCodes(all, ""), all);
  assert.deepEqual(filterLanguageCodes(all, "hindi"), ["hi"]);
  assert.deepEqual(filterLanguageCodes(all, "  HINDI "), ["hi"]);
  assert.deepEqual(filterLanguageCodes(all, "español"), ["es"]);
  assert.deepEqual(filterLanguageCodes(all, "espanol"), ["es"], "accent blind");
  assert.deepEqual(filterLanguageCodes(all, "francais"), ["fr"]);
  assert.deepEqual(filterLanguageCodes(all, "türkçe"), ["tr"]);
  assert.deepEqual(filterLanguageCodes(all, "chinese"), ["zh-Hans"]);
  assert.deepEqual(filterLanguageCodes(all, "简体"), ["zh-Hans"]);
  assert.deepEqual(filterLanguageCodes(all, "العربية"), ["ar"]);
  assert.deepEqual(filterLanguageCodes(all, "pt-br"), ["pt-BR"]);
  assert.deepEqual(filterLanguageCodes(all, "zzz"), []);
  assert.deepEqual(filterLanguageCodes(["de", "tr"], "turk"), ["tr"]);
});

test("languages come back in the catalogue's order", () => {
  assert.deepEqual(inCatalogueOrder(["tr", "en", "hi", "ar"]), ["en", "ar", "hi", "tr"]);
  assert.equal(SEGMENT_MAX_LANGUAGES, 4, "a segmented control up to four languages, a menu beyond");
});

// The publish check: a text written in any language counts, readiness is per language.
const doc = () => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar", "hi", "ur", "zh-Hans"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home", ar: "الرئيسية", hi: "होम", ur: "ہوم" },
      sections: [
        {
          id: "hero",
          kind: "hero",
          title: { en: "Sport for every child", ar: "رياضة لكل طفل", hi: "हर बच्चे के लिए खेल" },
        },
      ],
    },
  ],
  seo: { title: { en: "Elite", hi: "एलीट" } },
});

test("a text in Hindi, Urdu or Chinese is a text: readiness is counted per language", () => {
  const d = doc();
  assert.deepEqual(missingTranslations(d, "hi"), [], "Hindi has the title, the page and the hero");
  assert.equal(missingTranslations(d, "ur").length > 0, true, "Urdu has no hero title");
  assert.equal(missingTranslations(d, "zh-Hans").length > 0, true);
  const rows = languageReadiness(d);
  assert.deepEqual(
    rows.map((r) => [r.locale, r.ready]),
    [
      ["ar", false],
      ["hi", true],
      ["ur", false],
      ["zh-Hans", false],
    ],
    "the default language is not listed; Arabic lacks the search title, Hindi is ready",
  );
  const zh = rows.find((r) => r.locale === "zh-Hans");
  assert.ok(zh.missing.length >= 3, "page title, hero and the search title are all missing");
  assert.ok(missingByPlace(zh.missing).length >= 2, "listed by page and section");
  d.seo.title.ar = "نخبة";
  assert.equal(languageReadiness(d).find((r) => r.locale === "ar").ready, true);
});

test("the screens use the shared language pieces: switch, chooser, Beta chip, dir per field", () => {
  const bar = read("editor-toolbar.tsx");
  assert.match(bar, /<LanguageSwitch[\s\S]*asMenu/, "the toolbar's language chooser is one menu");
  const sw = read("language-switch.tsx");
  assert.match(sw, /SEGMENT_MAX_LANGUAGES/, "segments up to four, a menu beyond");
  assert.match(sw, /common\.languageBeta/, "the platform's Beta chip");
  assert.match(sw, /dir=\{i\.dir\}/, "every option in its own direction");
  const settings = read("settings-drawer.tsx");
  assert.match(settings, /LanguageAdd/, "the chooser");
  assert.match(settings, /needsBetaConfirm/, "the one honest question");
  assert.match(settings, /BetaConfirm/, "the shared Beta question (beta-confirm.tsx)");
  assert.match(read("beta-confirm.tsx"), /console\.website\.language\.beta\.body/);
  assert.match(read("publish-dialog.tsx"), /PublishLanguages/, "readiness per language in Publish");
  assert.match(read("words-drawer.tsx"), /LanguageSwitch[\s\S]*SITE_LOCALES/, "Words: all fifteen");
  assert.match(read("policies-drawer.tsx"), /LanguageSwitch/, "Policies: a language switch");
  assert.match(read("policies-drawer.tsx"), /policyLanguagesToCheck/, "Policies: required only");
  assert.match(read("start.tsx"), /starterReadiness/, "Start: languages ready per template");
  assert.match(read("fields.tsx"), /dir=\{dirOf\(lang\)\}/, "text fields carry dir per language");
  assert.match(read("assistant-panel.tsx"), /TranslateActions/, "the assistant's translate action");
});

test("the console's own words for the chooser exist in its three languages", () => {
  for (const l of ["en", "ar", "ru"]) {
    const cat = JSON.parse(
      readFileSync(
        new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
        "utf8",
      ),
    );
    for (const code of SITE_LOCALES)
      assert.ok(cat[`console.website.language.name.${code}`], `${l}: name of ${code}`);
    assert.match(cat["console.website.language.beta.body"], /./);
  }
  const en = JSON.parse(
    readFileSync(
      new URL("../../../../../packages/figentra/i18n/assets/lang/en.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    en["console.website.language.beta.body"],
    "Not yet read by a native reader. Pages in this language use words we translated; please check them before you publish.",
  );
});
