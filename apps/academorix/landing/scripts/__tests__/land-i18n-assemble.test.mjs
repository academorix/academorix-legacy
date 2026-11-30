/**
 * The assembler of the on-demand languages' dictionaries (`land-i18n-assemble.mjs`) and the
 * loader that reads them (`src/constants/marketing/content/dictionaries.constant.ts`): skip rules, shape of the
 * asset, and a missing or broken file meaning English (never an error).
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { LANGS, assemble, skipReason } = await import("../land-i18n-assemble.mjs");
const { loadDictionary, resetDictionaries, toDictionary } =
  await import("../../src/constants/marketing/content/dictionaries.constant.ts");
const { translate } = await import("../../src/constants/marketing/content/translate.constant.ts");
const { ASSET_LOCALES } = await import("../../src/functions/i18n/locale.function.ts");

test("a translation is kept only when placeholders, tags, links and numbers survive", () => {
  assert.equal(skipReason("Save {amount} a month", "Spare {amount} im Monat"), null);
  assert.equal(skipReason("Save {amount} a month", "Spare {betrag} im Monat"), "placeholders");
  assert.equal(skipReason("Save {amount} a month", "Spare im Monat"), "placeholders");
  // A price token ({{price:KEY}}, {{amount:KEY}}, {{currency}}) is a placeholder: the translation keeps it identical.
  const token = "{{price:addon.own_domain.starter}} a month";
  assert.equal(skipReason(token, "{{price:addon.own_domain.starter}} pro Monat"), null);
  assert.equal(skipReason(token, "29,00 AED pro Monat"), "placeholders");
  assert.equal(skipReason(token, "{{price:addon.own_domain.pro}} pro Monat"), "placeholders");
  assert.equal(skipReason(token, "{{amount:addon.own_domain.starter}} pro Monat"), "placeholders");
  assert.equal(skipReason("Prices in {{currency}}", "Preise in {{currency}}"), null);
  assert.equal(skipReason("Prices in {{currency}}", "Preise in USD"), "placeholders");
  assert.equal(skipReason("Read <b>this</b>", "Lies <b>das</b>"), null);
  assert.equal(skipReason("Read <b>this</b>", "Lies das"), "tags");
  assert.equal(skipReason("Mail hello@academorix.com", "Schreib an hello@academorix.com"), null);
  assert.equal(skipReason("Mail hello@academorix.com", "Schreib an hello@academorix.de"), "links");
  assert.equal(skipReason("15-day free trial", "15 Tage kostenlos testen"), null);
  assert.equal(skipReason("15-day free trial", "14 Tage kostenlos testen"), "numbers");
  assert.equal(skipReason("AED 249 / month", "249 AED pro Monat"), null);
  // Digits stay 0-9 in every language.
  assert.equal(skipReason("15-day trial", "१५ दिन का ट्रायल"), "numbers");
  assert.equal(skipReason("Trial", "ट्रायल ١٥"), "digits");
  assert.equal(skipReason("Plans", ""), "empty");
  assert.equal(skipReason("Plans", "   "), "empty");
  assert.equal(skipReason("Plans", undefined), "empty");
});

test("assemble: only translated entries, keyed by the English text, skips reported", () => {
  const master = {
    s00001: "Start your trial",
    s00002: "Save {amount} a month",
    s00003: "Pricing",
    s00004: "Not translated yet",
  };
  const r = assemble(master, [
    { s00001: "Testversion starten", s00002: "Spare {betrag} im Monat" },
    { s00003: "Preise" },
  ]);
  assert.deepEqual(r.dictionary, {
    strings: { "Start your trial": "Testversion starten", Pricing: "Preise" },
    marks: {},
  });
  assert.equal(r.translated, 2);
  assert.equal(r.total, 4);
  assert.deepEqual(r.skipped, [
    { id: "s00002", reason: "placeholders", english: "Save {amount} a month" },
  ]);
  // Chunk order does not matter: the same inputs give the same file.
  const again = assemble(master, [
    { s00003: "Preise" },
    { s00001: "Testversion starten", s00002: "Spare {betrag} im Monat" },
  ]);
  assert.equal(JSON.stringify(again.dictionary), JSON.stringify(r.dictionary));
});

test("the twelve languages are the run's folders; assets are named after the URL prefix", () => {
  assert.deepEqual(Object.values(LANGS).sort(), [...ASSET_LOCALES].sort());
  assert.equal(LANGS["zh-Hans"], "zh-hans");
  assert.equal(LANGS["pt-BR"], "pt-br");
});

test("generated assets have the dictionary shape (when assembled)", () => {
  for (const l of ASSET_LOCALES) {
    const file = join(WEB, "public", "i18n", `${l}.json`);
    if (!existsSync(file)) continue;
    const dict = toDictionary(JSON.parse(readFileSync(file, "utf8")));
    assert.ok(dict, l);
    for (const [en, tr] of Object.entries(dict.strings).slice(0, 200)) {
      assert.equal(typeof tr, "string", `${l}: ${en}`);
      assert.equal(skipReason(en, tr), null, `${l}: ${en}`);
    }
  }
});

test("loadDictionary reads public/i18n from disk, caches, and never throws", async () => {
  const cwd = process.cwd();
  try {
    resetDictionaries();
    // English has no dictionary.
    assert.equal(await loadDictionary("en"), null, "en");
    process.chdir(WEB);
    // Arabic and Russian are read from their generated assets too, never bundled (ACA-2031).
    for (const l of ["ar", "ru"]) {
      const dict = await loadDictionary(l);
      assert.ok(dict && Object.keys(dict.strings).length > 0, l);
    }
    if (existsSync(join(WEB, "public", "i18n", "de.json"))) {
      const de = await loadDictionary("de");
      assert.ok(de && Object.keys(de.strings).length > 0);
      assert.equal(await loadDictionary("de"), de, "the second read is the cached one");
    }
    // A missing file answers null (the page reads in English), without throwing.
    resetDictionaries();
    process.chdir(join(WEB, "scripts"));
    assert.equal(await loadDictionary("hi"), null);
  } finally {
    process.chdir(cwd);
    resetDictionaries();
  }
});

test("a failed read is tried again after a minute, not forever", async () => {
  const cwd = process.cwd();
  try {
    resetDictionaries();
    process.chdir(join(WEB, "scripts"));
    const t0 = 1_000_000;
    assert.equal(await loadDictionary("fr", t0), null);
    // Within the minute the failure is remembered: no new read.
    process.chdir(WEB);
    assert.equal(await loadDictionary("fr", t0 + 30_000), null);
    if (existsSync(join(WEB, "public", "i18n", "fr.json")))
      assert.ok(await loadDictionary("fr", t0 + 61_000), "after a minute the file is read");
  } finally {
    process.chdir(cwd);
    resetDictionaries();
  }
});

test("toDictionary refuses what is not a dictionary", () => {
  assert.equal(toDictionary(null), null);
  assert.equal(toDictionary("x"), null);
  assert.equal(toDictionary({}), null);
  assert.equal(toDictionary({ strings: 3 }), null);
  assert.deepEqual(toDictionary({ strings: { a: "b" } }), { strings: { a: "b" }, marks: {} });
});

test("translate with an asset dictionary: strings it lacks stay English", () => {
  const dict = { strings: { Pricing: "Preise" }, marks: {} };
  const { value } = translate(
    { title: "Pricing", titleMark: "Pricing", body: "Not translated yet", href: "/pricing" },
    dict,
  );
  assert.equal(value.title, "Preise");
  assert.equal(value.titleMark, "Preise");
  assert.equal(value.body, "Not translated yet");
  assert.equal(value.href, "/pricing");
});
