/**
 * The notice above a legal page that is not final in a locale (ACA-2108): the terms, privacy
 * policy and DPA are the approved v1.0, shown in English where the translation is not final
 * (Russian and the twelve JSON languages), so they read "Translation pending. The English version
 * prevails." — never "Pending legal review". The cookie policy and the delete-account page are
 * still drafts and keep "Pending legal review". Arabic is final: no notice.
 *
 * Each document is drafted as the landing serves it from the local snapshot (`draftDoc` with the
 * locale's dictionary), its notice chosen by `noticeKind` and worded by `noticeText` with the
 * locale's translated `siteSettings.notices` and dictionary strings (`noticeStrings`: Russian's,
 * read from its asset; none for the JSON languages).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const C = "../lib/marketing/content";
const { LOCAL_DOCS, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { draftDoc, translate } = await import(`${C}/translate.ts`);
const { toDictionary } = await import(`${C}/dictionaries.ts`);
const { arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_TRANSLATION_NOTICE, noticeKind, noticeLabel, noticeText } =
  await import("../lib/marketing/translation-notice.ts");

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

for (const slug of ["terms", "privacy", "dpa"])
  for (const locale of Object.keys(LOCALES))
    test(`${slug} (${locale}): "Translation pending. The English version prevails.", not "Pending legal review"`, () => {
      assert.equal(noticeKind(en(slug)), "legalTranslation");
      const { label, notices } = served(slug, locale);
      // No Russian entry for the sentence exists yet, so every one of these locales reads English.
      assert.equal(label, NEW_LABEL, locale);
      assert.doesNotMatch(label, /Pending legal review/);
      assert.ok(!label.includes(notices.legalDraftTitle), `${locale}: the draft title`);
    });

for (const slug of ["cookies", "delete-account", "child-safety"])
  for (const locale of Object.keys(LOCALES))
    test(`${slug} (${locale}): keeps the "Pending legal review" notice`, () => {
      assert.equal(noticeKind(en(slug)), "legalDraft");
      const { label, notices } = served(slug, locale);
      assert.equal(label, `${notices.legalDraftTitle}. ${notices.legalDraftBody}`);
      assert.notEqual(label, NEW_LABEL);
      if (locale === "ru")
        assert.equal(notices.legalDraftTitle, RU.strings["Pending legal review"]);
    });

test("English settings word the cookie notice 'Pending legal review'", () => {
  const text = noticeText(noticeKind(en("cookies")), LOCAL_SITE_SETTINGS.notices);
  assert.equal(text.title, "Pending legal review");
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

test("Arabic is final for terms, privacy and DPA: no notice", () => {
  for (const slug of ["terms", "privacy", "dpa"])
    assert.equal(arabicDoc(en(slug)).value.translationPending, false, slug);
});

test("both page routes and both notice components use noticeKind / noticeText", () => {
  const src = (f) => readFileSync(join(WEB, f), "utf8");
  for (const f of ["components/land/page-route.tsx", "components/land/routes/page-route.tsx"]) {
    assert.match(src(f), /<TranslationNotice kind=\{noticeKind\(doc\)\} locale=\{locale\} \/>/, f);
    assert.doesNotMatch(src(f), /"legalDraft" : "pending"/, f);
  }
  for (const f of [
    "components/site/translation-notice.tsx",
    "components/land/util/translation-notice.tsx",
  ])
    assert.match(src(f), /noticeText\(kind, notices, await noticeStrings\(locale\)\)/, f);
  // The strings come from the Arabic / Russian asset (`loadDictionary`), never from the TypeScript
  // dictionaries imported into route code: that pushed the Worker over 64 MiB (ACA-2031).
  const index = src("lib/marketing/content/index.ts");
  assert.match(
    index,
    /export async function noticeStrings\(locale: Locale\)[^{]*\{[\s\S]*?return \(await loadDictionary\(locale\)\)\?\.strings \?\? \{\};/,
  );
  assert.doesNotMatch(index, /from "\.\/(ar|ru)(\/[^"]*)?"/);
});
