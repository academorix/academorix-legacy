/**
 * Guardrail for the Arabic and Russian sport words (`lib/marketing/sport-terms.ts`):
 *
 * - the SEO description of every sport page ends "Academorix speaks <sport>: <events>, <venue> and
 *   <squad>." and is translated by exact English text, so each Arabic and Russian description must
 *   exist in its dictionary and name the overlay's venue word;
 * - the universal demo card (`sportCard("generic", locale)`) prints the overlay's position word in
 *   `ar` and `ru` and the registry's English word in every other locale.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const C = "../lib/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { siteTerminology } = await import("../lib/marketing/sport-terms.ts");
const { sportCard } = await import("../lib/marketing/sport-cards.ts");
const { SPORTS } = await import("@academorix/domain");

test("every sport description is translated and uses the overlay's venue word", () => {
  for (const doc of LOCAL_DOCS.sport) {
    if (!doc.seo.description.includes("Academorix speaks")) continue;
    for (const [locale, dict] of [
      ["ar", AR],
      ["ru", RU],
    ]) {
      const text = dict.strings[doc.seo.description];
      assert.ok(text, `${locale} ${doc.slug}: no translation for the description`);
      const venue = siteTerminology(doc.sport, locale).venue.toLowerCase();
      // the overlay may hold a longer form ("Беговая дорожка"); the sentence uses the last word
      const last = venue.split(" ").at(-1);
      assert.ok(text.toLowerCase().includes(last), `${locale} ${doc.slug}: venue word "${venue}"`);
    }
  }
});

test("the universal card's position word follows the locale", () => {
  assert.equal(sportCard("generic").position, SPORTS.generic.terminology.position);
  assert.equal(sportCard("generic", "de").position, SPORTS.generic.terminology.position);
  for (const locale of ["ar", "ru"]) {
    assert.equal(
      sportCard("generic", locale).position,
      siteTerminology("generic", locale).position,
    );
    assert.notEqual(sportCard("generic", locale).position, SPORTS.generic.terminology.position);
  }
});
