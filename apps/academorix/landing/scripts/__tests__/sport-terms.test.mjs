/**
 * Guardrail for the Arabic and Russian sport words (`src/functions/marketing/sport-terms.function.ts`):
 *
 * - the SEO description of every sport page ends "Academorix speaks <sport>: <events>, <venue> and
 *   <squad>." and is translated by exact English text, so each Arabic and Russian description must
 *   exist in its dictionary and name the overlay's venue word;
 * - the universal demo card (`sportCard("generic", locale)`) prints the overlay's position word in
 *   `ar` and `ru` and the registry's English word in every other locale.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { siteTerminology } = await import("../../src/functions/marketing/sport-terms.function.ts");
const { sportCard } = await import("../../src/functions/marketing/sport-cards.function.ts");
const { SPORTS } = await import("@academorix/domain");

test("every sport description is translated and uses the overlay's venue word", () => {
  // Guard against a vacuous pass: the loop below must actually check some descriptions.
  const speaking = LOCAL_DOCS.sport.filter((doc) =>
    doc.seo.description.includes("Academorix speaks"),
  );
  assert.ok(
    speaking.length >= 5,
    `only ${speaking.length} sport pages carry the "Academorix speaks" description`,
  );
  for (const doc of speaking) {
    for (const [locale, dict] of [
      ["ar", AR],
      ["ru", RU],
    ]) {
      const text = dict.strings[doc.seo.description];
      assert.ok(
        typeof text === "string" && text.trim() !== "",
        `${locale} ${doc.slug}: no translation for the description`,
      );
      const venue = siteTerminology(doc.sport, locale).venue.toLowerCase();
      // the overlay may hold a longer form ("Беговая дорожка"); the sentence uses the last word
      const last = venue.split(" ").at(-1);
      assert.ok(last, `${locale} ${doc.slug}: the overlay has no venue word`);
      assert.ok(text.toLowerCase().includes(last), `${locale} ${doc.slug}: venue word "${venue}"`);
    }
  }
});

test("the universal card's position word follows the locale", () => {
  const english = SPORTS.generic.terminology.position;
  assert.ok(english, "the registry has no English position word for the generic sport");
  assert.equal(sportCard("generic").position, english);
  assert.equal(sportCard("generic", "de").position, english);
  for (const locale of ["ar", "ru"]) {
    const word = siteTerminology("generic", locale).position;
    assert.ok(word, `${locale}: the overlay has no position word for the generic sport`);
    assert.equal(sportCard("generic", locale).position, word);
    assert.notEqual(word, english, `${locale}: the overlay word is still the English one`);
  }
});
