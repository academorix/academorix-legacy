/**
 * The notice above a legal page that is not final in a locale (ACA-2108): the terms, privacy
 * policy and DPA (v1.0) and, since the owner approved them on 27 November 2026, the cookie policy,
 * the delete-account page and the child safety standards are shown in English where the
 * translation is not final (Russian and the twelve JSON languages), so they read "Translation
 * pending. The English version prevails." — never "Pending legal review". Arabic is final: no
 * notice.
 *
 * Each document is drafted as the landing serves it from the local snapshot (`draftDoc` with the
 * locale's dictionary), its notice chosen by `noticeKind` and worded by `noticeText` with the
 * locale's translated `siteSettings.notices` and dictionary strings (`noticeStrings`: Russian's,
 * read from its asset; none for the JSON languages).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_SITE_SETTINGS } = await import(`${C}/local.constant.ts`);
const { draftDoc, translate } = await import(`${C}/translate.constant.ts`);
const { toDictionary } = await import(`${C}/dictionaries.constant.ts`);
const { arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_TRANSLATION_NOTICE, noticeKind, noticeLabel, noticeText } =
  await import("../../src/functions/marketing/translation-notice.function.ts");

const NEW_LABEL = "Translation pending. The English version prevails.";
const json = (code) =>
  toDictionary(JSON.parse(readFileSync(join(WEB, "public/i18n", `${code}.json`), "utf8")));

/** Russian (TypeScript dictionary) and two of the twelve JSON languages. */
const LOCALES = {
  ru: { dict: RU, strings: RU.strings },
  fr: { dict: json("fr"), strings: {} },
  hi: { dict: json("hi"), strings: {} },
};

const en = (slug) => LOCAL_DOCS.legal.find((d) => d.slug === slug);

/** The notice a document shows in `locale`, as one line, or null when it shows none. */
function served(slug, locale) {
  const { dict, strings } = LOCALES[locale];
  const { value } = draftDoc(en(slug), dict, locale);
  if (!value.translationPending) return { label: null };
  const notices = translate(LOCAL_SITE_SETTINGS, dict).value.notices;
  return { label: noticeLabel(noticeText(noticeKind(value), notices, strings)), notices };
}

test("the sentence is the agreed English", () => {
  assert.equal(LEGAL_TRANSLATION_NOTICE, NEW_LABEL);
});

const SLUGS = ["terms", "privacy", "dpa", "cookies", "delete-account", "child-safety"];

for (const slug of SLUGS)
  for (const locale of Object.keys(LOCALES))
    test(`${slug} (${locale}): "Translation pending. The English version prevails.", not "Pending legal review"`, () => {
      assert.equal(noticeKind(en(slug)), "legalTranslation");
      const { label, notices } = served(slug, locale);
      // No Russian entry for the sentence exists yet, so every one of these locales reads English.
      assert.equal(label, NEW_LABEL, locale);
      assert.doesNotMatch(label, /Pending legal review/);
      assert.ok(!label.includes(notices.legalDraftTitle), `${locale}: the draft title`);
    });

test("an empty or missing translationFinal list keeps the Draft notice (ACA-2158)", () => {
  assert.equal(noticeKind({ _type: "legal", translationFinal: [] }), "legalDraft");
  assert.equal(noticeKind({ _type: "legal", translationFinal: null }), "legalDraft");
  assert.equal(noticeKind({ _type: "legal" }), "legalDraft");
  assert.equal(noticeKind({ _type: "legal", translationFinal: ["ar"] }), "legalTranslation");
  assert.equal(noticeKind({ _type: "page", translationFinal: ["ar"] }), "pending");
});

test("a TypeScript dictionary entry for the sentence translates it", () => {
  const text = noticeText("legalTranslation", LOCAL_SITE_SETTINGS.notices, {
    [NEW_LABEL]: "Перевод готовится. Приоритет имеет английская версия.",
  });
  assert.equal(noticeLabel(text), "Перевод готовится. Приоритет имеет английская версия.");
});

test("Arabic is final for every legal document: no notice", () => {
  for (const slug of SLUGS) assert.equal(arabicDoc(en(slug)).value.translationPending, false, slug);
});

test("the page route and the notice component use noticeKind / noticeText", () => {
  const src = (f) => readFileSync(join(WEB, f), "utf8");
  for (const f of ["src/components/land/page-route.tsx"]) {
    assert.match(src(f), /<TranslationNotice kind=\{noticeKind\(doc\)\} locale=\{locale\} \/>/, f);
    assert.doesNotMatch(src(f), /"legalDraft" : "pending"/, f);
  }
  // The component picks the strings (ACA-2837): the two legal notices of a locale with no native review
  // recorded read in the approved English (no dictionary), every other notice reads the locale's
  // strings from the asset (`await noticeStrings(locale)`); `noticeText` gets whichever it picked.
  for (const f of ["src/components/land/util/translation-notice.tsx"]) {
    assert.match(src(f), /noticeText\(kind, notices, strings\)/, f);
    assert.match(
      src(f),
      /const strings = legal && legalWordsOf\(locale\) === "approved" \? \{\} : await noticeStrings\(locale\);/,
      f,
    );
  }
  // The strings come from the Arabic / Russian asset (`loadDictionary`), never from the TypeScript
  // dictionaries imported into route code: that pushed the Worker over 64 MiB (ACA-2031).
  const index = src("src/constants/marketing/content/index.ts");
  assert.match(
    index,
    /export async function noticeStrings\(locale: Locale\)[^{]*\{[\s\S]*?return \(await loadDictionary\(locale\)\)\?\.strings \?\? \{\};/,
  );
  assert.doesNotMatch(index, /from "\.\/(ar|ru)(\/[^"]*)?"/);
});
