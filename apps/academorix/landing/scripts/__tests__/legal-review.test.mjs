/**
 * The legal documents carry no Draft label and no "pending legal review" line (ACA-2326): the owner
 * approved them on 27 November 2026 (FIG-88).
 *
 *   1. the cookie policy, the delete-account page and the child safety standards are approved like
 *      terms, privacy and DPA: they open with the "English prevails" line, are indexed, carry no
 *      Draft badge on /legal and are final in English and Arabic;
 *   2. a locale whose translation is not final (Russian, the twelve JSON languages) shows the
 *      English text with "Translation pending. The English version prevails." — never the review
 *      notice; a document approved in English only still names a final language;
 *   3. the /legal intro names no Draft badge and no review, in English, Arabic and Russian;
 *   4. the review notice's words are gone from the sources and from every dictionary.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LEGAL, LEGAL_CONFIRMED, LEGAL_HUB_INTRO, legalDoc, legalHubIntro } = await import(
  `${C}/docs/legal.constant.ts`
);
const { LEGAL_V1 } = await import(`${C}/docs/legal-v1.generated.ts`);
const { isLegalDraft } = await import(`${C}/translate.constant.ts`);
const { noticeKind } = await import("../../src/functions/marketing/translation-notice.function.ts");
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const WRITTEN_HERE = ["cookies", "delete-account", "child-safety"];
const doc = (slug) => LEGAL.find((d) => d.slug === slug);
const firstBlock = (d) => d.sections.find((s) => s._type === "prose").blocks[0];
/** The words the draft notice used, and the Draft label / review wording of the /legal index. */
const REVIEW_WORDS =
  /Pending legal review|a draft prepared for review|to be set on approval|marked Draft|awaiting legal review/;
/**
 * The same, for a dictionary key: the site settings' own "Pending legal review" notice title
 * (Studio's `siteSettings.notices`, outside the legal pages) keeps its translations.
 */
const NOTICE_KEYS =
  /Pending legal review — English prevails|a draft prepared for review|to be set on approval|marked Draft|awaiting legal review/;

test("1: every legal document is approved: no draft notice, indexed, no Draft badge", () => {
  assert.equal(LEGAL.length, 6);
  for (const slug of WRITTEN_HERE) {
    assert.deepEqual(LEGAL_CONFIRMED[slug], { on: "2026-11-27", translations: ["ar"] }, slug);
    const d = doc(slug);
    assert.equal(d.seo.noIndex, undefined, slug);
    assert.equal(d.updated, "2026-11-27", slug);
    assert.deepEqual(d.translationFinal, ["en", "ar"], slug);
    assert.deepEqual(firstBlock(d), { paragraphs: [LEGAL_V1.terms.prevails] }, slug);
    assert.doesNotMatch(JSON.stringify(d), REVIEW_WORDS, slug);
  }
  for (const d of LEGAL) {
    assert.doesNotMatch(JSON.stringify(d), REVIEW_WORDS, d.slug);
    assert.ok(d.translationFinal?.length, `${d.slug}: names a final language`);
    assert.equal(d.seo.noIndex, undefined, d.slug);
  }
});

test("2: Arabic is final; any other locale shows English with the translation-pending notice", () => {
  for (const slug of WRITTEN_HERE) {
    const d = doc(slug);
    assert.equal(isLegalDraft(d, "ar"), false, slug);
    assert.equal(isLegalDraft(d, "ru"), true, slug);
    assert.equal(noticeKind(d), "legalTranslation", slug);
    // Approved in English only: no translation is final, the notice is still the translation one.
    const enOnly = legalDoc(slug, { on: "2026-11-27", translations: [] });
    assert.deepEqual(enOnly.translationFinal, ["en"], slug);
    assert.equal(isLegalDraft(enOnly, "ar"), true, slug);
    assert.equal(noticeKind(enOnly), "legalTranslation", slug);
    assert.equal(enOnly.seo.noIndex, undefined, slug);
  }
});

test("3: the /legal intro names no Draft badge and no review, in en, ar and ru", () => {
  assert.equal(legalHubIntro(), LEGAL_HUB_INTRO);
  assert.doesNotMatch(LEGAL_HUB_INTRO, /Draft|pending|awaiting/i);
  for (const [name, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    assert.ok(dict.strings[LEGAL_HUB_INTRO], `${name} translates the intro`);
    assert.ok(!dict.strings[LEGAL_HUB_INTRO].includes("مسوّدة"), name);
    assert.ok(!dict.strings[LEGAL_HUB_INTRO].includes("Черновик"), name);
  }
});

test("4: the review notice's words are gone from the sources and every dictionary", () => {
  const src = (f) => readFileSync(resolve(WEB, f), "utf8");
  assert.doesNotMatch(src("src/constants/marketing/content/docs/legal.constant.ts"), REVIEW_WORDS);
  for (const dict of [AR, RU])
    for (const key of Object.keys(dict.strings)) assert.doesNotMatch(key, NOTICE_KEYS, key);
  const I18N = resolve(WEB, "public/i18n");
  for (const f of readdirSync(I18N).filter((n) => n.endsWith(".json"))) {
    const { strings } = JSON.parse(readFileSync(resolve(I18N, f), "utf8"));
    for (const key of Object.keys(strings))
      assert.doesNotMatch(key, NOTICE_KEYS, `${f}: ${key.slice(0, 60)}`);
  }
});
