/**
 * The Draft badges on /legal come off only with a written legal confirmation (ACA-2326).
 *
 *   1. today the cookie policy, the delete-account page and the child safety standards are
 *      drafts: review notice, noindex, the Draft badge, and the /legal intro names the badge;
 *      terms, privacy and DPA carry none;
 *   2. a confirmed document (`draftLegalDoc(slug, { on, translations })`, what setting its
 *      `LEGAL_CONFIRMED` entry does) opens with the "English prevails" line, is indexed, loses the
 *      badge and is final in the confirmed locales only;
 *   3. once no document is a draft, the intro drops its Draft sentence, in English, Arabic and
 *      Russian.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const C = "../lib/marketing/content";
const {
  LEGAL,
  LEGAL_CONFIRMED,
  LEGAL_HUB_INTRO,
  draftLegalDoc,
  isDraftLegal,
  legalCardBadge,
  legalHubIntro,
} = await import(`${C}/docs/legal.ts`);
const { LEGAL_V1 } = await import(`${C}/docs/legal-v1.generated.ts`);
const { isLegalDraft } = await import(`${C}/translate.ts`);
const { noticeKind } = await import("../lib/marketing/translation-notice.ts");
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const DRAFTS = ["cookies", "delete-account", "child-safety"];
const doc = (slug) => LEGAL.find((d) => d.slug === slug);
const firstBlock = (d) => d.sections.find((s) => s._type === "prose").blocks[0];

test("1: cookie policy, delete-account and child safety stay drafts until confirmed on ACA-2326", () => {
  for (const slug of DRAFTS) {
    assert.equal(LEGAL_CONFIRMED[slug], null, `${slug} must stay null until Qossai confirms`);
    const d = doc(slug);
    assert.equal(isDraftLegal(d), true, slug);
    assert.deepEqual(legalCardBadge(d), { badge: "Draft" }, slug);
    assert.equal(d.seo.noIndex, true, slug);
    assert.equal(firstBlock(d).heading, "Pending legal review — English prevails", slug);
  }
  for (const slug of ["terms", "privacy", "dpa"]) {
    assert.deepEqual(legalCardBadge(doc(slug)), {}, slug);
  }
  assert.equal(legalHubIntro(), LEGAL_HUB_INTRO.draft);
  assert.match(LEGAL_HUB_INTRO.draft, /marked Draft is still awaiting legal review/);
});

test("2: a confirmed document opens with English prevails, is indexed and loses its badge", () => {
  for (const slug of DRAFTS) {
    const d = draftLegalDoc(slug, { on: "2026-12-02", translations: ["ar"] });
    assert.equal(isDraftLegal(d), false, slug);
    assert.deepEqual(legalCardBadge(d), {}, slug);
    assert.equal(d.seo.noIndex, undefined, slug);
    assert.equal(d.updated, "2026-12-02", slug);
    assert.deepEqual(firstBlock(d), { paragraphs: [LEGAL_V1.terms.prevails] }, slug);
    assert.ok(!JSON.stringify(d).includes("Pending legal review"), slug);
    // Final in Arabic; Russian shows the English text with "Translation pending".
    assert.equal(isLegalDraft(d, "ar"), false, slug);
    assert.equal(isLegalDraft(d, "ru"), true, slug);
    assert.equal(noticeKind(d), "legalTranslation", slug);
    // English only: no locale is final, the notice still says the English prevails.
    const enOnly = draftLegalDoc(slug, { on: "2026-12-02", translations: [] });
    assert.equal(isLegalDraft(enOnly, "ar"), true, slug);
    assert.equal(noticeKind(enOnly), "legalTranslation", slug);
    // The same words as today after the opening: confirmation changes no clause.
    const today = doc(slug)
      .sections.find((s) => s._type === "prose")
      .blocks.slice(1);
    assert.deepEqual(d.sections.find((s) => s._type === "prose").blocks.slice(1), today, slug);
  }
});

test("3: with no draft left the intro drops its Draft sentence, in en, ar and ru", () => {
  const all = [
    ...LEGAL.filter((d) => !DRAFTS.includes(d.slug)),
    ...DRAFTS.map((slug) => draftLegalDoc(slug, { on: "2026-12-02", translations: [] })),
  ];
  assert.equal(legalHubIntro(all), LEGAL_HUB_INTRO.final);
  assert.ok(!/Draft|pending/i.test(LEGAL_HUB_INTRO.final));
  // One draft left keeps the draft intro.
  assert.equal(legalHubIntro([...all, doc("cookies")]), LEGAL_HUB_INTRO.draft);
  for (const [name, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const strings = dict.strings ?? dict;
    for (const key of ["draft", "final"]) {
      assert.ok(strings[LEGAL_HUB_INTRO[key]], `${name} translates the ${key} intro`);
    }
  }
  assert.ok(!AR.strings[LEGAL_HUB_INTRO.final].includes("مسوّدة"));
  assert.ok(!RU.strings[LEGAL_HUB_INTRO.final].includes("Черновик"));
});
