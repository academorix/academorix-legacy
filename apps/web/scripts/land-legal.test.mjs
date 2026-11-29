/**
 * Legal and consent text on the landing fails closed (CTO rulings of 29 Nov 2026, ACA-2837).
 *
 * A language shows its own words for legal and consent text only when `@academorix/i18n` records a
 * native review for it (`definitions/locales.ts`, `legalTextWords` "own"); every other language reads
 * the approved English. The languages are read from the review records, never listed here, so a
 * language goes native on the landing by itself once its review is recorded. Held here:
 *
 *   1. no dictionary of such a language carries a legal entry (`land-legal.mjs`: the texts the
 *      snapshot uses only as legal text, and every text that says where data is hosted, the shared
 *      `fallbackToEnglish.pattern`), and the files on disk are what `land-legal.mjs --write` writes;
 *   2. served the way the loader serves it, every legal landing key (`LANDING_LEGAL_TEXTS`) and
 *      every pinned legal page reads the English document's text, even with a dictionary or a
 *      dataset document that translates it (`withLegalEnglish`, `dictionaryFor`);
 *   3. the shared legal-text detector (`looksLegal`, `@academorix/i18n`) finds no other landing
 *      string that looks legal and is translated in such a language, unless `legal-detector.json`
 *      `landing` clears it with a reason;
 *   4. Arabic keeps its owner-approved text; dropping its native record makes the same check refuse
 *      its legal strings (the mutation of `locale-review.test.ts`);
 *   5. where the English stands inside a page of another language, the element that holds it says
 *      `lang="en"` and `dir="ltr"` (isolated, so Persian and Urdu pages read it in order).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";
import { hostingPattern, renderAsset, strippedAssets } from "./land-legal.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const I18N = join(WEB, "..", "..", "packages", "figentra", "i18n");
const C = "../lib/marketing/content";

const { ACADEMORIX_LOCALE_DEFINITIONS, ACADEMORIX_LOCALES } =
  await import("../../../packages/figentra/i18n/definitions/locales.ts");
const { defineLocales } =
  await import("../../../packages/figentra/i18n/src/core/define-locales.ts");
const { looksLegal, parseLegalReview } =
  await import("../../../packages/figentra/i18n/src/check/legal-detector.ts");
const L = await import(`${C}/legal-strings.ts`);
const T = await import(`${C}/legal-text.ts`);
const { toDictionary } = await import(`${C}/dictionaries.ts`);
const { NO_TRANSLATION, dictionaryFor, isLegalDraft } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { LOCALES, LOCALE_META } = await import("../lib/i18n/locale.ts");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const dictionary = (code) => toDictionary(readJson(join(WEB, "public/i18n", `${code}.json`)));

const roots = L.snapshotRoots();
const strings = L.snapshotStrings(roots);
const legalOnly = L.legalOnlyTexts(strings);
const hosting = hostingPattern();
const machine = T.machineLandingLocales();
const review = parseLegalReview(readJson(join(I18N, "legal-detector.json")).landing);
const checkConfig = readJson(join(I18N, "check.config.json"));
const legalIndex = LOCAL_DOCS.page.find((d) => d.slug === "legal");

/** The detector's view of a landing string: its field path without the array items. */
const fieldPath = (key) => key.replace(/\[[^\]]*\]/g, "");

/**
 * The English texts outside the legal landing keys that look legal (`looksLegal`) and that `dict`
 * translates, minus what `rev` clears for `code`. A language with no native review has none.
 */
function uncleared(dict, code, rev = review) {
  const allowed = new Set(rev.allow.flatMap((g) => g.keys));
  const reviewed = rev.reviewed[code] ?? {};
  const out = new Set();
  for (const s of strings) {
    if (s.legal || !looksLegal(fieldPath(s.key), s.text)) continue;
    const shown = dict.strings[s.text];
    if (shown === undefined || shown === s.text) continue;
    if (allowed.has(s.text) || Object.hasOwn(rev.except, s.text) || Object.hasOwn(reviewed, s.text))
      continue;
    out.add(s.text);
  }
  return [...out];
}

/** The review records with Arabic's dropped, as `locale-review.test.ts` drops it. */
function withoutArabicRecord() {
  const { review: _review, reviewNote: _note, ...unrecorded } = ACADEMORIX_LOCALE_DEFINITIONS.ar;
  return defineLocales(
    { ...ACADEMORIX_LOCALE_DEFINITIONS, ar: unrecorded },
    { defaultLocale: "en" },
  );
}

/* ------------------------------------------------------------------------- which languages */

test("the languages that show the approved English are read from the review records", () => {
  for (const l of LOCALES)
    assert.ok(ACADEMORIX_LOCALES.isLocale(LOCALE_META[l].htmlLang), `${l} has no review record`);
  const expected = LOCALES.filter(
    (l) => l !== "en" && ACADEMORIX_LOCALES.get(LOCALE_META[l].htmlLang).review !== "native",
  );
  assert.deepEqual(machine, expected);
  // Today: every language but English and Arabic (Arabic: the owner-approved legal bundle v1.0.x).
  assert.deepEqual(
    LOCALES.filter((l) => !machine.includes(l)),
    ["en", "ar"],
  );
  assert.equal(machine.length, 13);
  assert.equal(T.legalWordsOf("ar"), "own");
  assert.equal(T.legalWordsOf("en"), "own");
  assert.equal(T.legalWordsOf("xx"), "approved", "an unknown code fails closed");
});

test("a language goes native on the landing by itself once its review is recorded", () => {
  const de = {
    ...ACADEMORIX_LOCALE_DEFINITIONS.de,
    review: "native",
    reviewNote: "read by a native reader",
  };
  const records = defineLocales({ ...ACADEMORIX_LOCALE_DEFINITIONS, de }, { defaultLocale: "en" });
  assert.equal(T.legalWordsOf("de", records), "own");
  assert.ok(!T.machineLandingLocales(records).includes("de"));
  const value = { consent: { title: "Ihre Privatsphäre" } };
  assert.equal(
    T.withLegalEnglish(
      value,
      { consent: { title: "Your privacy" } },
      "siteSettings",
      "de",
      records,
    ),
    value,
  );
  assert.deepEqual(T.legalLangAttrs("de", records), {});
});

/* ---------------------------------------------------------------------- 1. the dictionaries */

for (const code of machine)
  test(`${code}: no legal or consent entry is left in its dictionary`, () => {
    const left = L.legalEntriesLeft(dictionary(code), legalOnly, hosting);
    assert.equal(
      left.length,
      0,
      `${code}: ${left.length} legal entr(ies):\n  ${left.join("\n  ")}`,
    );
  });

test("the files on disk are what land-legal.mjs --write writes", async () => {
  const assets = await strippedAssets();
  assert.equal(assets.length, 12, "the twelve on-demand languages");
  for (const { code, path, text, left } of assets) {
    assert.equal(left, 0, code);
    assert.equal(readFileSync(path, "utf8"), text, `public/i18n/${code}.json`);
  }
});

test("an entry is legal when the snapshot uses it only as legal text, or when it names the data host", () => {
  const dict = {
    strings: {
      "Your privacy, your call": "Ihre Privatsphäre",
      Close: "Schließen",
      "Hosted in Doha, Qatar": "In Doha gehostet",
      "Book a demo": "Demo buchen",
    },
    marks: {},
  };
  assert.ok(legalOnly.has("Your privacy, your call"));
  // "Close" closes the consent sheet and many other things: kept for those places (the overlay
  // puts the English back at the consent key).
  assert.ok(strings.some((s) => s.legal && s.text === "Close"));
  assert.ok(!legalOnly.has("Close"), "Close is ordinary copy elsewhere");
  assert.deepEqual(L.legalEntriesLeft(dict, legalOnly, hosting).sort(), [
    "Hosted in Doha, Qatar",
    "Your privacy, your call",
  ]);
  assert.deepEqual(Object.keys(L.withoutLegalEntries(dict, legalOnly, hosting).strings), [
    "Close",
    "Book a demo",
  ]);
});

/* ------------------------------------------------------------------- 2. served in English */

for (const code of machine)
  test(`${code}: every legal landing key and pinned legal page is served in English`, () => {
    const shown = L.translatedLegalStrings(dictionary(code), code, undefined, roots);
    assert.deepEqual(shown, [], `${code}: ${shown.map((s) => s.key).join(", ")}`);
  });

test("served English holds even with a dictionary that translates the legal text (Arabic's, in German)", () => {
  // The Arabic dictionary translates every legal text: served as German, none of it shows.
  const arabic = dictionary("ar");
  assert.ok(L.translatedLegalStrings(arabic, "ar", undefined, roots).length > 500);
  assert.deepEqual(L.translatedLegalStrings(arabic, "de", undefined, roots), []);
  assert.equal(dictionaryFor(legalIndex, arabic, "de"), NO_TRANSLATION, "the /legal index");
});

test("the overlay puts English at legal keys only, pairs array items by _key and catches hosting texts", () => {
  const english = {
    consent: { title: "Your privacy, your call", back: "Back" },
    chrome: { back: "Back" },
    forms: { demo: { consent: "Academorix may contact me.", submit: "Send" } },
    rows: [
      { _key: "a", text: "Hosted in Doha, Qatar" },
      { _key: "b", text: "Fast" },
    ],
  };
  // A dataset document in German (its own array order).
  const german = {
    consent: { title: "Ihre Privatsphäre", back: "Zurück" },
    chrome: { back: "Zurück" },
    forms: { demo: { consent: "Academorix darf mich kontaktieren.", submit: "Senden" } },
    rows: [
      { _key: "b", text: "Schnell" },
      { _key: "a", text: "In Doha gehostet" },
    ],
  };
  const served = T.withLegalEnglish(german, english, "siteSettings", "de");
  assert.deepEqual(served, {
    consent: { title: "Your privacy, your call", back: "Back" },
    chrome: { back: "Zurück" },
    forms: { demo: { consent: "Academorix may contact me.", submit: "Senden" } },
    rows: [
      { _key: "b", text: "Schnell" },
      { _key: "a", text: "Hosted in Doha, Qatar" },
    ],
  });
  assert.equal(german.consent.title, "Ihre Privatsphäre", "the input is not changed");
  assert.equal(
    T.withLegalEnglish(german, english, "siteSettings", "ar"),
    german,
    "Arabic: untouched",
  );
  assert.equal(T.withLegalEnglish(german, english, "siteSettings", "en"), german);
});

test("a pinned legal page is drafted with no translation where no native review is recorded", () => {
  for (const code of machine)
    assert.equal(dictionaryFor(legalIndex, dictionary(code), code), NO_TRANSLATION, code);
  const ar = dictionary("ar");
  assert.equal(dictionaryFor(legalIndex, ar, "ar"), ar, "Arabic keeps its /legal index");
  for (const doc of LOCAL_DOCS.legal) {
    assert.equal(isLegalDraft(doc, "ar"), !(doc.translationFinal ?? []).includes("ar"), doc.slug);
    for (const code of machine) assert.equal(isLegalDraft(doc, code), true, `${doc.slug} ${code}`);
  }
});

/* --------------------------------------------------------------------------- 3. the detector */

for (const code of machine)
  test(`${code}: the shared detector finds no other legal-looking string translated`, () => {
    const missed = uncleared(dictionary(code), code);
    assert.deepEqual(
      missed,
      [],
      `${code}: these look like legal or consent text and are translated. Give each a legal landing key (LANDING_LEGAL_TEXTS: it shows the approved English), or clear it in legal-detector.json landing (allow, with the reason it is not legal text; reviewed, with the sign-off):\n  ${missed.join("\n  ")}`,
    );
  });

test("every allowed text exists outside the legal keys, looks legal and sits in one group with a reason", () => {
  const outside = new Map();
  for (const s of strings)
    if (!s.legal) outside.set(s.text, [...(outside.get(s.text) ?? []), fieldPath(s.key)]);
  const seen = new Set();
  for (const group of review.allow) {
    assert.ok(group.why.length > 30, group.why);
    assert.ok(group.keys.length > 0, group.why);
    for (const text of group.keys) {
      assert.ok(!seen.has(text), `allowed twice: ${text}`);
      seen.add(text);
      const paths = outside.get(text);
      assert.ok(paths, `not a landing string outside the legal keys: ${text}`);
      assert.ok(
        paths.some((p) => looksLegal(p, text)),
        `no longer looks legal (drop it from the allow list): ${text}`,
      );
    }
  }
  assert.ok(seen.size > 100);
  assert.deepEqual(
    review.except,
    {},
    "no exceptions: legal text shows English until a native review",
  );
  for (const code of Object.keys(review.reviewed))
    assert.ok(machine.includes(code), `reviewed names a language that shows English: ${code}`);
});

test("the detector would catch a consent line nobody gave a legal key", () => {
  const dict = { strings: { "I agree to the terms": "Ich stimme zu" }, marks: {} };
  const probe = [
    { key: "page.x.sections[0:cta].body", text: "I agree to the terms", legal: false },
  ];
  const found = probe.filter(
    (s) => looksLegal(fieldPath(s.key), s.text) && dict.strings[s.text] !== s.text,
  );
  assert.equal(found.length, 1);
});

/* ---------------------------------------------------------------------- the shared rules */

test("the landing's rules have the legalTexts shape and every pattern names something", () => {
  const rules = T.LANDING_LEGAL_TEXTS;
  assert.match(rules.why, /legal text: approved language until counsel\/native sign-off/);
  assert.deepEqual(rules.except, {});
  for (const p of rules.patterns) {
    assert.ok(p.why.length > 10, p.match);
    const re = new RegExp(p.match);
    assert.ok(
      strings.some((s) => re.test(s.key)),
      `matches no landing key: ${p.match}`,
    );
  }
  // The hosting texts: the same pattern as the product catalogues (ACA-2125).
  assert.equal(rules.hosting.match, checkConfig.fallbackToEnglish.pattern);
  assert.equal(hosting.source, checkConfig.fallbackToEnglish.pattern);
});

test("the consent banner, the forms' consent lines, the DPA and the sub-processors are legal keys", () => {
  for (const key of [
    "siteSettings.consent.title",
    "siteSettings.states.consent.body",
    "siteSettings.states.consent.on",
    "siteSettings.forms.demo.consent",
    "siteSettings.forms.dpa.errors.consent",
    "page.founding.sections[3:foundingApply].form.consentError",
    "page.enterprise.sections[6:entContact].form.errors.consent",
    "page.demo.sections[0:demoBooking].booking.privacyLink.label",
    "page.trust.sections[6:dpaRequest].lede",
    "page.trust.sections[4:subProcessorTable].groups[0].rows[0].purpose",
    "page.add-on-e-signatures.sections[0:aoSignHero].doc.agree",
    "page.add-on-ads-connector.sections[2:aoAdsConsent].quote",
    "siteSettings.notices.legalDraftBody",
  ])
    assert.ok(T.isLandingLegalKey(key), key);
  for (const key of [
    "siteSettings.chrome.back",
    "siteSettings.forms.dpa.submit",
    "page.home.sections[0:homeHero].title",
    "page.trust.sections[2:dataResidency].lede",
  ])
    assert.ok(!T.isLandingLegalKey(key), key);
});

/* -------------------------------------------------------------------------------- 4. Arabic */

test("Arabic keeps its owner-approved text: asset, dictionary and served pages unchanged", () => {
  assert.equal(ACADEMORIX_LOCALES.get("ar").review, "native");
  assert.match(ACADEMORIX_LOCALES.get("ar").reviewNote, /Owner-approved legal bundle v1\.0\.x/);
  // The asset is the TypeScript dictionary as it is: no legal entry was taken out.
  assert.equal(readFileSync(join(WEB, "public/i18n/ar.json"), "utf8"), renderAsset(AR));
  assert.ok(L.legalEntriesLeft(AR, legalOnly, hosting).length > 500);
  // Served in Arabic, the legal texts are Arabic, and the overlay hands back the same object.
  assert.ok(L.translatedLegalStrings(AR, "ar", undefined, roots).length > 500);
  const settings = roots.find((r) => r.root === "siteSettings");
  const drafted = settings.served(AR, "ar");
  assert.equal(T.withLegalEnglish(drafted, settings.value, "siteSettings", "ar"), drafted);
  assert.deepEqual(T.legalLangAttrs("ar"), {});
});

test("mutation: dropping Arabic's native record makes the landing check refuse its legal strings", () => {
  const without = withoutArabicRecord();
  assert.equal(without.get("ar").review, null);
  assert.equal(T.legalWordsOf("ar", without), "approved");
  assert.ok(T.machineLandingLocales(without).includes("ar"));
  // The check of part 1 would now run on Arabic, and Arabic carries its own legal words.
  const ar = dictionary("ar");
  const left = L.legalEntriesLeft(ar, legalOnly, hosting);
  assert.ok(left.length > 500, `${left.length} Arabic legal entries`);
  // The site itself fails closed: served under those records, no Arabic legal text shows.
  assert.deepEqual(L.translatedLegalStrings(ar, "ar", without, roots), []);
  assert.equal(dictionaryFor(legalIndex, ar, "ar", without), NO_TRANSLATION);
  assert.deepEqual(T.legalLangAttrs("ar", without), { lang: "en", dir: "ltr" });
  // With the record, Arabic keeps them.
  assert.ok(!machine.includes("ar"));
});

/* ---------------------------------------------------------------- 5. lang and dir isolation */

test("English legal text inside another language is marked lang=en dir=ltr, Persian and Urdu included", () => {
  const rtl = LOCALES.filter((l) => LOCALE_META[l].dir === "rtl");
  assert.deepEqual(rtl.sort(), ["ar", "fa", "ur"]);
  for (const code of machine)
    assert.deepEqual(T.legalLangAttrs(code), { lang: "en", dir: "ltr" }, code);
  assert.deepEqual(T.legalLangAttrs("en"), {});
  assert.deepEqual(T.legalLangAttrs("ar"), {});
});

/** Each surface that draws a legal landing key, and what in its source marks the English. */
const SURFACES = [
  ["components/land/states/consent-banner.tsx", /const legal = legalLangAttrs\(locale\)/, 1],
  ["components/land/states/consent.tsx", /legalLangAttrs\(locale\)/, 1],
  ["components/land/util/preferences/privacy-choices.tsx", /<LegalSpan>/, 1],
  ["components/land/util/translation-notice.tsx", /legalLangAttrs\(locale\)/, 1],
  ["components/land/page-route.tsx", /isPinnedDoc\(doc\) \? legalLangAttrs\(locale\)/, 1],
  [
    "components/land/sections/founding/apply-form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">|<LegalSpan>/g,
    2,
  ],
  [
    "components/land/sections/demo/form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">|<LegalSpan>/g,
    2,
  ],
  [
    "components/land/sections/orgs/contact-form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">/g,
    1,
  ],
  [
    "components/land/sections/oversight/briefing-form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">/g,
    1,
  ],
  [
    "components/land/sections/apps/beta-form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">/g,
    1,
  ],
  [
    "components/land/sections/trust/dpa-form.tsx",
    /<LegalDiv className="[^"]*" data-field="consent">|<LegalSpan className="ld-small text-muted">\{note\}/g,
    2,
  ],
  ["components/land/sections/trust/sections.tsx", /\{\.\.\.legalLangAttrs\(site\.locale\)\}/g, 1],
  ["components/land/sections/trust/pages.tsx", /\{\.\.\.legal\}/g, 4],
  [
    "components/land/sections/addons/e-signatures/index.tsx",
    /\{\.\.\.legalLangAttrs\(site\.locale\)\}/g,
    4,
  ],
  [
    "components/land/sections/addons/ads-connector/index.tsx",
    /<blockquote \{\.\.\.legalLangAttrs\(site\.locale\)\}>/g,
    1,
  ],
];

test("every surface that draws legal text marks it (consent banner, forms, DPA, sub-processors, legal pages)", () => {
  for (const [file, marker, at] of SURFACES) {
    const src = readFileSync(join(WEB, file), "utf8");
    const count = marker.global ? (src.match(marker) ?? []).length : marker.test(src) ? 1 : 0;
    assert.ok(count >= at, `${file}: ${count} of ${at} marked`);
  }
  const banner = readFileSync(join(WEB, "components/land/states/consent-banner.tsx"), "utf8");
  assert.equal(
    (banner.match(/\{\.\.\.legal\}/g) ?? []).length,
    5,
    "banner, sheet header, body, footer, toast",
  );
});
