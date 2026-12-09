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
 *      `lang="en"` and `dir="ltr"` (isolated, so Persian and Urdu pages read it in order); on a
 *      consent tick box only its words carry the marks (`LegalText`), while the check box, its row
 *      and the form keep the page's direction: each form's own consent markup is rendered in
 *      Persian and Urdu (ACA-2837 follow-up);
 *   6. every hosting claim (a line that says where academy data is hosted, stored or processed) is
 *      tagged by its landing key (`LANDING_LEGAL_TEXTS.hostingClaims`, one tag per key) and is
 *      served in English in every language the review records mark machine-translated, and in its
 *      own words once a native review is recorded; the tag decides, never the wording, and a
 *      wording sweep refuses an untagged line that names where data is hosted or processed.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";
import { hostingPattern, renderAsset, strippedAssets } from "../land-legal.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const I18N = join(WEB, "..", "..", "..", "packages", "figentra", "i18n");
const C = "../../src/constants/marketing/content";

const { ACADEMORIX_LOCALE_DEFINITIONS, ACADEMORIX_LOCALES } =
  await import("../../../../../packages/figentra/i18n/src/core/definitions/locales.ts");
const { defineLocales } =
  await import("../../../../../packages/figentra/i18n/src/core/define-locales.ts");
const { looksLegal, parseLegalReview } =
  await import("../../../../../packages/figentra/i18n/src/core/check/legal-detector.ts");
const L = await import(`${C}/legal-strings.constant.ts`);
const T = await import(`${C}/legal-text.constant.ts`);
const { toDictionary } = await import(`${C}/dictionaries.constant.ts`);
const { NO_TRANSLATION, dictionaryFor, isLegalDraft } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { LOCALES, LOCALE_META } = await import("../../src/functions/i18n/locale.function.ts");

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
  ["src/components/land/states/consent-banner.tsx", /<LegalText>\{copy\.title\}<\/LegalText>/, 1],
  ["src/components/land/states/consent.tsx", /legalLangAttrs\(locale\)/, 1],
  ["src/components/land/util/preferences/privacy-choices.tsx", /<LegalSpan>/, 1],
  ["src/components/land/util/translation-notice.tsx", /legalLangAttrs\(locale\)/, 1],
  ["src/components/land/page-route.tsx", /isPinnedDoc\(doc\) \? legalLangAttrs\(locale\)/, 1],
  [
    "src/components/land/sections/founding/apply-form.tsx",
    /<LegalText>\{form\.consent\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>|<LegalSpan>/g,
    3,
  ],
  [
    "src/components/land/sections/demo/form.tsx",
    /<LegalText>\{demo\.consent\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>|<LegalSpan>/g,
    3,
  ],
  [
    "src/components/land/sections/orgs/contact-form.tsx",
    /<LegalText>\{copy\.consent\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>/g,
    2,
  ],
  [
    "src/components/land/sections/oversight/briefing-form.tsx",
    /<LegalText>\{copy\.consent\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>/g,
    2,
  ],
  [
    "src/components/land/sections/apps/beta-form.tsx",
    /<LegalText>\{spec\.consentLabel\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>/g,
    2,
  ],
  [
    "src/components/land/sections/trust/dpa-form.tsx",
    /<LegalText>\{dpa\.consent\}<\/LegalText>|<LegalText>\{errors\.consent\}<\/LegalText>|<LegalSpan className="ld-small text-muted">\{note\}/g,
    3,
  ],
  [
    "src/components/land/sections/trust/sections.tsx",
    /\{\.\.\.legalLangAttrs\(site\.locale\)\}/g,
    1,
  ],
  ["src/components/land/sections/trust/pages.tsx", /\{\.\.\.legal\}/g, 4],
  [
    "src/components/land/sections/addons/e-signatures/index.tsx",
    /\{\.\.\.legalLangAttrs\(site\.locale\)\}/g,
    4,
  ],
  [
    "src/components/land/sections/addons/ads-connector/index.tsx",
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
});

/** The six forms with a consent tick box, and the name their copy goes by in the consent block. */
const CONSENT_FORMS = [
  "src/components/land/sections/demo/form.tsx",
  "src/components/land/sections/founding/apply-form.tsx",
  "src/components/land/sections/orgs/contact-form.tsx",
  "src/components/land/sections/oversight/briefing-form.tsx",
  "src/components/land/sections/apps/beta-form.tsx",
  "src/components/land/sections/trust/dpa-form.tsx",
];

/** The JSX of a form's consent block, as its source writes it: `<div … data-field="consent">…</div>`. */
function consentBlock(file) {
  const src = readFileSync(join(WEB, file), "utf8");
  const open = src.match(/<div className="[^"]*" data-field="consent">/);
  assert.ok(open, `${file}: the consent block is a plain div, with no dir or lang of its own`);
  const start = open.index;
  const end = src.indexOf("</div>", start);
  const block = src.slice(start, end + "</div>".length);
  assert.ok(!block.slice(1).includes("<div"), `${file}: one div around the tick box`);
  assert.doesNotMatch(block, /LegalDiv|LegalSpan|dir=|lang=|legalLangAttrs/, file);
  return block;
}

const require = createRequire(import.meta.url);
const W = await import(`${C}/legal-words.constant.ts`);
const { Checkbox } = await import("@heroui/react");
/** The locale the stubbed site copy provider hands `legal-lang.tsx`. */
let pageLocale = "en";

/** `legal-lang.tsx` as the app has it, with the site copy provider stubbed to `pageLocale`. */
function loadLegalLang() {
  const out = ts.transpileModule(read("src/components/land/util/legal-lang.tsx"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const req = (id) => {
    if (id === "react" || id === "react/jsx-runtime") return require(id);
    if (id === "@/src/components/site/site-copy")
      return { useSiteCopyOptional: () => ({ locale: pageLocale }) };
    if (id === "@/src/constants/marketing/content/legal-words.constant") return W;
    throw new Error(`legal-lang.tsx imports ${id}`);
  };
  new Function("exports", "require", "module", out)(mod.exports, req, mod);
  return mod.exports;
}

/** A form's consent block as a component of its own, its free names handed in as `scope`. */
function blockComponent(file) {
  const out = ts.transpileModule(
    `export default function Block(scope) {\n  const { Checkbox, LegalText, FieldMessage, errors, values, set, onChange, pending, formId, copy, dpa, spec, form, demo } = scope;\n  return (${consentBlock(file)});\n}`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const mod = { exports: {} };
  new Function("exports", "require", "module", out)(mod.exports, require, mod);
  return mod.exports.default;
}

const CONSENT = "Academorix may contact me about this request.";
const ASK = "Tick the box so we can reply.";

/** The markup of `file`'s consent block, ticked off and refused, in a page of `locale`. */
function drawConsent(file, locale) {
  pageLocale = locale;
  const { LegalText } = loadLegalLang();
  const Block = blockComponent(file);
  const words = { consent: CONSENT, consentLabel: CONSENT };
  const scope = {
    Checkbox,
    LegalText,
    FieldMessage: ({ children, id }) => h("span", { id }, children),
    errors: { consent: ASK },
    values: { consent: false },
    set: () => undefined,
    onChange: () => undefined,
    pending: false,
    formId: "f",
    copy: words,
    dpa: words,
    spec: words,
    form: words,
    demo: words,
  };
  const dir = LOCALE_META[locale].dir;
  // The page: <html lang dir> as the landing's layout writes it, the form inside.
  return renderToStaticMarkup(
    h("main", { lang: LOCALE_META[locale].htmlLang, dir }, h("form", null, h(Block, scope))),
  );
}

const read = (file) => readFileSync(join(WEB, file), "utf8");
const VOID = new Set(["input", "br", "img", "hr", "meta", "link", "source", "wbr"]);

/**
 * The `dir` and `lang` in force at the first place `needle` stands in `html` (the nearest ancestor
 * that sets each), and the attributes of the element that holds it.
 */
function contextAt(html, needle) {
  const at = html.indexOf(needle);
  assert.ok(at >= 0, `not drawn: ${needle}`);
  const stack = [];
  const tag = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tag.exec(html)) && m.index < at) {
    const [, close, name, attrs, self] = m;
    if (close) {
      const i = stack.map((e) => e.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
    } else if (!self && !VOID.has(name)) stack.push({ name, attrs });
  }
  const nearest = (attr) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const v = stack[i].attrs.match(new RegExp(`\\s${attr}="([^"]*)"`));
      if (v) return v[1];
    }
    return null;
  };
  return { dir: nearest("dir"), lang: nearest("lang"), holder: stack.at(-1) };
}

test("each form's consent block puts lang=en dir=ltr on its words only: Persian and Urdu", () => {
  const rtl = machine.filter((l) => LOCALE_META[l].dir === "rtl");
  // Read from the review records: today Persian and Urdu (Arabic has its native review).
  assert.deepEqual(rtl.sort(), ["fa", "ur"]);
  for (const file of CONSENT_FORMS)
    for (const locale of rtl) {
      const html = drawConsent(file, locale);
      const where = `${file} in ${locale}`;
      // The words: English, marked and isolated.
      const text = contextAt(html, CONSENT);
      assert.equal(text.holder.name, "bdi", `${where}: the consent words sit in a bdi`);
      assert.equal(text.dir, "ltr", `${where}: the consent words read left to right`);
      assert.equal(text.lang, "en", `${where}: the consent words say they are English`);
      const ask = contextAt(html, ASK);
      assert.equal(ask.holder.name, "bdi", `${where}: the error that asks for the tick`);
      assert.deepEqual([ask.dir, ask.lang], ["ltr", "en"], where);
      // The check box, its row and the form: the page's direction, never marked.
      const box = contextAt(html, 'type="checkbox"');
      assert.equal(box.dir, "rtl", `${where}: the check box keeps right to left`);
      assert.equal(
        box.lang,
        LOCALE_META[locale].htmlLang,
        `${where}: the check box keeps the page language`,
      );
      const row = contextAt(html, 'data-field="consent"');
      assert.equal(row.dir, "rtl", `${where}: the consent row keeps right to left`);
      const label = contextAt(html, 'data-slot="checkbox-content"');
      assert.equal(label.dir, "rtl", `${where}: the tick box's label keeps right to left`);
      assert.equal(
        (html.match(/dir="ltr"/g) ?? []).length,
        2,
        `${where}: only the two runs of words`,
      );
    }
});

test("the consent words carry no marks in English or Arabic (own words), and the box follows the page", () => {
  for (const file of CONSENT_FORMS) {
    for (const locale of ["en", "ar"]) {
      const html = drawConsent(file, locale);
      const form = html.slice(html.indexOf("<form"));
      assert.doesNotMatch(form, /<bdi|\sdir=|\slang=/, `${file} in ${locale}`);
      const text = contextAt(html, CONSENT);
      assert.equal(text.holder.name, "span", `${file} in ${locale}`);
      assert.equal(text.dir, LOCALE_META[locale].dir, `${file} in ${locale}`);
    }
    // A left-to-right machine language: the words are marked English, the box follows the page.
    const de = drawConsent(file, "de");
    assert.equal(contextAt(de, CONSENT).lang, "en", `${file} in de`);
    assert.equal(contextAt(de, 'type="checkbox"').lang, "de", `${file} in de`);
  }
});

test("the consent banner marks its words, never its layout: no container carries the English marks", () => {
  const banner = read("src/components/land/states/consent-banner.tsx");
  assert.doesNotMatch(banner, /\{\.\.\.legal\}|legalLangAttrs/, "no container spread");
  for (const words of [
    "copy.title",
    "copy.sheetTitle",
    "copy.sheetBody",
    "copy.essential",
    "copy.alwaysOn",
    "copy.savedTitle",
    "copy.savedBody",
    "copy.onlyNeeded",
    "copy.allowAll",
    "copy.choose",
    "copy.save",
  ])
    assert.match(
      banner,
      new RegExp(`<LegalText[^>]*>\\{${words.replace(".", "\\.")}\\}</LegalText>`),
      words,
    );
  assert.match(banner, /<LegalText>\{label\}<\/LegalText>/, "each category's name");
  assert.match(banner, /<LegalText>\{body\}<\/LegalText>/, "each category's wording");
  assert.match(banner, /<LegalText>\{children\}<\/LegalText>/, "the state chips");
  // The client components read the review records from the small module, not the key lists.
  for (const file of [
    "src/components/land/util/legal-lang.tsx",
    "src/components/land/states/consent.tsx",
  ])
    assert.match(
      read(file),
      /from "@\/src\/constants\/marketing\/content\/legal-words\.constant"/,
      file,
    );
  assert.doesNotMatch(
    read("src/constants/marketing/content/legal-words.constant.ts"),
    /hostingClaims|LANDING_LEGAL_TEXTS/,
  );
});

/* ------------------------------------------------------------------- 6. hosting claims */

const HOSTING_TAGS = T.LANDING_LEGAL_TEXTS.hostingClaims;
const tagged = strings.filter((s) => s.hostingClaim);
const byKey = new Map(strings.map((s) => [s.key, s]));

/**
 * The wording sweep: an English line that names a place or a provider of data and says data is
 * hosted, stored, kept, processed or moved. Never what decides a language (the tag does): a line it
 * finds without a tag fails the test until it is tagged, so the next such line cannot ship
 * translated by mistake.
 */
const PLACE =
  /\b(Qatar|Doha|Italy|Milan|United States|US|EU|European Union|the Kingdom|Saudi Arabia|Google Cloud|me-central1|Anthropic|PostHog|Cloudflare|Encore Cloud|regions?|cells?|our own servers)\b/;
const VERB =
  /\b(host(?:ed|s|ing)?|stor(?:ed|es|e|age)|kept|keeps?|process(?:es|ed|ing)?|analys(?:ed|es)|deploy(?:s|ing)?|leaves?|stays?|lives|moves?)\b/i;
const looksLikeHostingClaim = (text) => PLACE.test(text) && VERB.test(text);

test("every hosting-claim tag names one landing string, has a reason, and adds what no other rule does", () => {
  assert.match(HOSTING_TAGS.why, /hosting claims/);
  const keys = Object.keys(HOSTING_TAGS.keys);
  assert.ok(keys.length >= 70, `${keys.length} tags`);
  for (const key of keys) {
    const s = byKey.get(key);
    assert.ok(s, `tagged, but no landing string sits there (moved or removed?): ${key}`);
    assert.match(HOSTING_TAGS.keys[key], /^hosting claim: .{20,}/, key);
    assert.ok(s.hostingClaim && s.legal, key);
    assert.ok(!s.pinned, `inside a pinned legal page already: ${key}`);
    assert.ok(!T.isLandingLegalKey(key), `already a legal key: ${key}`);
    assert.ok(!T.isHostingText(s.text), `names Doha, the hosting pattern has it: ${key}`);
  }
  assert.equal(tagged.length, keys.length, "one landing string per tag");
});

test("the lines the ruling names are tagged hosting claims", () => {
  for (const [key, english] of [
    // ACA-3137 wave e5 (CTO ruling, 3 Dec 2026): website form data is not academy data, so the demo
    // lines name no place; they stay tagged, so a dataset line cannot put one back.
    [
      "page.demo.sections[4:linkGrid].items[0].body",
      "We use your demo details only to arrange it. Read the privacy notice.",
    ],
    [
      "page.demo.sections[3:faq].items[3].a",
      "We use these details only to arrange your demo, as the privacy notice explains.",
    ],
    // ACA-3137: Saudi Arabia is a Gulf location, paused due to current circumstances (the
    // owner-signed interim EU hosting package, 3 Dec 2026)
    [
      "page.trust.sections[2:dataResidency].map.places[3].where",
      "A Gulf location, paused due to current circumstances, like the UAE and Bahrain.",
    ],
    [
      "page.data-residency.sections[0:residencyHero].map.pins[1].happens",
      /^Paused due to current circumstances\. Academy data returns to the Gulf/,
    ],
    ["page.trust.sections[2:dataResidency].map.places[3].providerRegion", "A Gulf location"],
    [
      "page.trust.sections[3:regionCells].lede",
      /^Academy data, including backups, is hosted with Amazon Web Services \(AWS\), in one location at a time\./,
    ],
    [
      "page.data-residency.sections[0:residencyHero].map.lift.body",
      "On Amazon Web Services (region eu-south-1)",
    ],
    [
      "page.data-residency.sections[6:trustSteps].lede",
      // ACA-2817: the signed AI processing sentence (AI_PROCESSING.en.where), tagged as a processing claim.
      /Academorix AI requests are processed in the United States or the European Union, and are not used to train models\.$/,
    ],
  ]) {
    assert.ok(T.isHostingClaimKey(key), key);
    const s = byKey.get(key);
    if (typeof english === "string") assert.equal(s.text, english, key);
    else assert.match(s.text, english, key);
  }
  // Every "A region of its own" line of the snapshot is tagged (or names Doha), wherever it sits.
  for (const s of strings)
    if (/A region of its own/.test(s.text)) assert.ok(s.hostingClaim, `untagged: ${s.key}`);
});

test("the wording sweep finds no untagged line that says where data is hosted or processed", () => {
  const missed = strings.filter((s) => !s.legal && looksLikeHostingClaim(s.text));
  assert.deepEqual(
    missed.map((s) => `${s.key}  ${s.text}`),
    [],
    "Tag each in LANDING_LEGAL_TEXTS.hostingClaims (src/constants/marketing/content/legal-text.constant.ts), one tag per key with its reason",
  );
  // It would catch a new one, and the tag (not the wording) decides what is served.
  assert.ok(looksLikeHostingClaim("Your files are kept in a cell of their own in the EU."));
  assert.ok(!looksLikeHostingClaim("Book a demo"));
});

for (const code of machine)
  test(`${code}: every tagged hosting claim is served in English (machine-translated, from its review record)`, () => {
    // A dictionary that translates every tagged line: what the review would let through.
    const translating = {
      strings: Object.fromEntries(tagged.map((s) => [s.text, `«${code}» ${s.text}`])),
      marks: {},
    };
    for (const dict of [dictionary(code), translating]) {
      const shown = L.translatedLegalStrings(dict, code, undefined, roots);
      const claims = shown.filter((s) => T.isHostingClaimKey(s.key));
      assert.deepEqual(claims, [], `${code}: ${claims.map((s) => s.key).join(", ")}`);
    }
    // And no dictionary entry is left for a line used only as a hosting claim.
    const onlyHosting = tagged.filter((s) => legalOnly.has(s.text)).map((s) => s.text);
    assert.ok(onlyHosting.length > 20, `${onlyHosting.length} lines used only as hosting claims`);
    const dict = dictionary(code);
    const left = onlyHosting.filter((t) => dict.strings[t] !== undefined && dict.strings[t] !== t);
    assert.deepEqual(left, [], `${code}: dictionary entries left for hosting claims`);
  });

test("a hosting claim goes native by itself once its language's review is recorded", () => {
  const key = "page.demo.sections[4:linkGrid].items[0].body";
  const english = byKey.get(key).text;
  const german = "Ihre Demo-Daten, bei Google Cloud. Lesen Sie die Datenschutzhinweise.";
  const dict = { strings: { [english]: german }, marks: {} };
  const demo = roots.find((r) => r.root === "page.demo");
  const shownAt = (records) =>
    new Map(
      L.landingStrings(demo.served(dict, "de", records), demo.root).map((s) => [s.key, s.text]),
    ).get(key);
  // Today German is machine-translated: the claim reads English.
  assert.ok(machine.includes("de"));
  assert.equal(shownAt(undefined), english);
  // With a native review recorded for German, its own words show, and no list was edited.
  const records = defineLocales(
    {
      ...ACADEMORIX_LOCALE_DEFINITIONS,
      de: {
        ...ACADEMORIX_LOCALE_DEFINITIONS.de,
        review: "native",
        reviewNote: "read by a native reader",
      },
    },
    { defaultLocale: "en" },
  );
  assert.equal(shownAt(records), german);
});

test("the tag decides, never the wording: a tagged line with no hosting words is served English, an untagged one is not", () => {
  const english = {
    sections: [
      { _type: "x", _key: "a", body: "A place of its own for every academy." },
      { _type: "x", _key: "b", body: "Your files are kept in a cell of their own in the EU." },
    ],
  };
  const german = {
    sections: [
      { _type: "x", _key: "a", body: "Ein eigener Ort für jede Akademie." },
      { _type: "x", _key: "b", body: "Ihre Dateien liegen in einer eigenen Zelle in der EU." },
    ],
  };
  // Neither line names Doha: the regex catches neither.
  for (const s of english.sections) assert.ok(!T.isHostingText(s.body));
  const served = T.withLegalEnglish(german, english, "page.probe", "de");
  // The probe's keys are not tagged: both keep their translation (the sweep, not the site, flags b).
  assert.deepEqual(served, german);
  // The real tags: each tagged line of the snapshot is served English whatever its wording.
  const plain = tagged.filter((s) => !looksLikeHostingClaim(s.text));
  assert.ok(plain.length > 20, `${plain.length} tagged lines the wording alone would miss`);
});

test("Arabic keeps its own words for hosting claims (native review recorded)", () => {
  const shown = L.translatedLegalStrings(AR, "ar", undefined, roots).filter((s) =>
    T.isHostingClaimKey(s.key),
  );
  assert.ok(shown.length > tagged.length / 2, `${shown.length} of ${tagged.length} in Arabic`);
});
