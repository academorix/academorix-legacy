import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  arabicGlossaryProblems,
  checkCatalogue,
  percentOf,
} from "../../../../../../packages/figentra/i18n/scripts/oversight-catalogs-lib.mjs";
import { APP_LOCALES } from "../locales.function.ts";

/*
 * The catalogue checker the i18n workspace and `check-strings` share: for each language file that
 * exists, its keys are a subset of English's, and every message keeps English's named values and
 * valid plural / select syntax. A language may hold any part of the catalogue.
 */

const file = (code: string) =>
  new URL(
    `../../../../../../packages/figentra/i18n/assets/lang/${code}/oversight.json`,
    import.meta.url,
  );
const en = JSON.parse(readFileSync(file("en"), "utf8")) as Record<string, string>;

for (const code of APP_LOCALES) {
  if (code === "en" || !existsSync(file(code))) continue;
  test(`the ${code} catalogue is a clean subset of English (same values, valid plurals)`, () => {
    const result = checkCatalogue(en, JSON.parse(readFileSync(file(code), "utf8")), code);
    assert.deepEqual(result.errors.slice(0, 10), []);
  });
}

const source = {
  "a.hello": "Hello {name}",
  "a.count": "{count, plural, one {# academy} other {# academies}}",
  "a.kind": "{kind, select, new {New} other {Other}}",
  "a.term": "Expiring {licences}",
};

test("a partial catalogue is fine and its coverage is counted", () => {
  const r = checkCatalogue(source, { "a.hello": "Bonjour {name}" }, "fr");
  assert.deepEqual(r.errors, []);
  assert.equal(r.covered, 1);
  assert.deepEqual(r.missing, ["a.count", "a.kind", "a.term"]);
  assert.equal(percentOf(1, 4), 25);
});

test("the checker names a stale key, a changed value, a bad plural category and a changed select", () => {
  const r = checkCatalogue(
    source,
    {
      "a.gone": "stale",
      "a.hello": "Bonjour {nom}",
      "a.count": "{count, plural, one {# 家} other {# 家}}",
      "a.kind": "{kind, select, new {Neu} old {Alt} other {Anderes}}",
    },
    "zh-Hans",
  );
  const text = r.errors.join("\n");
  assert.match(text, /a\.gone is not in English/);
  assert.match(text, /a\.hello uses \{nom\}/);
  assert.match(text, /a\.count plural \{count\} uses one, not a zh-Hans category/);
  assert.match(text, /a\.kind select \{kind\} has other options/);
});

test("a language may say a count without a plural, a term in its own form, and a plural of its own categories", () => {
  const r = checkCatalogue(
    { ...source, "a.n": "{n, plural, one {# day} other {# days}}" },
    {
      "a.count": "{count} academies",
      "a.term": "Expiring soon",
      "a.n": "{n, plural, one {# день} few {# дня} many {# дней} other {# дня}}",
    },
    "ru",
  );
  assert.deepEqual(r.errors, []);
});

test("invalid ICU is reported", () => {
  const r = checkCatalogue(source, { "a.hello": "Bonjour {name" }, "fr");
  assert.match(r.errors.join("\n"), /a\.hello is not valid ICU/);
});

test("the Arabic glossary: an athlete is رياضي, never لاعب, and Academorix is أكاديموريكس", () => {
  // A player word for an athlete, with and without a prefix.
  for (const bad of [
    "اللاعبون",
    "عدد اللاعبين",
    "٥ لاعبًا",
    "للاعبين",
    "اصطدم بلاعب آخر",
    "ولاعبو الأكاديمية",
  ])
    assert.equal(arabicGlossaryProblems(bad).length, 1, bad);
  // The product name misspelled, with and without a vowel mark, or in Latin script in Arabic text
  // (owner, 30 Nov 2026, ACA-2947).
  for (const bad of ["وليس أكاديموركس.", "داخل أكاديمورِكس", "داخل Academorix", "وAcademorix"])
    assert.equal(arabicGlossaryProblems(bad).length, 1, bad);
  // Words that only share the letters are other words: a pitch, a venue, manipulation.
  for (const fine of [
    "افتح الملاعب مبكرًا",
    "ملعب واحد",
    "ثلاثة ملاعب",
    "قواعد ضد التلاعب",
    "الرياضيون",
    "داخل أكاديموريكس",
    "ولأكاديموريكس",
    "بدعم من Academorix Oversight",
    "تفضّل بزيارة academorix.com",
  ])
    assert.deepEqual(arabicGlossaryProblems(fine), [], fine);
});

test("the Arabic catalogue follows the glossary", () => {
  const ar = JSON.parse(readFileSync(file("ar"), "utf8")) as Record<string, string>;
  const found = Object.entries(ar).flatMap(([key, message]) =>
    arabicGlossaryProblems(message).map((problem) => `${key} ${problem}`),
  );
  assert.deepEqual(found, []);
});
