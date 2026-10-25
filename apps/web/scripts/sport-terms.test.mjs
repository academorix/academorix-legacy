/**
 * The landing's copy of the sport words (`lib/marketing/sport-terms.ts`) matches the shared
 * catalog (`packages/figentra/i18n/locales/{ar,ru}.json`, `mobile.sport.terms.*`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { SPORT_NAMES, SPORT_TERMS, sportName, sportTerms } =
  await import("../lib/marketing/sport-terms.ts");

for (const locale of ["ar", "ru"]) {
  test(`${locale}: sport words match the shared catalog`, () => {
    const catalog = JSON.parse(
      readFileSync(
        new URL(`../../../packages/figentra/i18n/locales/${locale}.json`, import.meta.url),
      ),
    );
    const want = {};
    for (const [k, v] of Object.entries(catalog)) {
      const m = /^mobile\.sport\.terms\.(\w+)\.(\w+)$/.exec(k);
      if (m) (want[m[1]] ??= {})[m[2]] = v;
    }
    assert.deepEqual(SPORT_TERMS[locale], want);
    const names = {};
    for (const [k, v] of Object.entries(catalog)) {
      const m = /^mobile\.sport\.name\.(\w+)$/.exec(k);
      if (m) names[m[1]] = v;
    }
    assert.deepEqual(SPORT_NAMES[locale], names);
  });
}

test("sportTerms: locale words, registry English, generic for unknown sports", () => {
  assert.equal(sportTerms("football", "ru").venue, "Поле");
  assert.equal(sportTerms("football", "en").venue, "Pitch");
  assert.equal(sportName("volleyball", "ru"), "Волейбол");
  assert.equal(sportTerms(null, "ar").event, SPORT_TERMS.ar.generic.event);
});
