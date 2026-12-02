import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  catalogueForMode,
  demoOnlyPhrases,
  isCatalogueFile,
  isDemoOnlyKey,
  modeCatalogueProblems,
  PRODUCTION_SUFFIX,
} from "../../../scripts/mode-catalogue.mjs";

const read = (code: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../../../packages/figentra/i18n/assets/lang/${code}/oversight.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  ) as Record<string, string>;

describe("the catalogue of a build mode", () => {
  const sample = {
    "oversight.a": "Added in this demo",
    "oversight.a@production": "Added",
    "oversight.b": "Plain",
    "oversight.demo.menu": "Demo",
    "oversight.academySide.title": "The academy's side · sample",
  };

  it("a production build puts the production wording under the key and drops the demo's own words", () => {
    assert.deepEqual(catalogueForMode(sample, "production"), {
      "oversight.a": "Added",
      "oversight.b": "Plain",
    });
  });

  it("a demo build drops the production keys and keeps everything else", () => {
    assert.deepEqual(catalogueForMode(sample, "demo"), {
      "oversight.a": "Added in this demo",
      "oversight.b": "Plain",
      "oversight.demo.menu": "Demo",
      "oversight.academySide.title": "The academy's side · sample",
    });
  });

  it("finds a production wording with no key, with other values, that is itself a demo word, or for a demo-only key", () => {
    assert.deepEqual(modeCatalogueProblems(sample), []);
    const problems = modeCatalogueProblems({
      "oversight.x@production": "orphan",
      "oversight.y": "Has {n}",
      "oversight.y@production": "Has {m}",
      "oversight.z": "z",
      "oversight.z@production": "z in the demo",
      "oversight.demo.q": "q",
      "oversight.demo.q@production": "q",
    });
    assert.equal(problems.length, 4);
    assert.match(problems.join("\n"), /no key oversight\.x/);
    assert.match(problems.join("\n"), /uses \{m\}/);
    assert.match(problems.join("\n"), /still says demo/);
    assert.match(problems.join("\n"), /demo-only/);
  });

  it("lists the sentences only the demo says: demo-only keys and the demo wording of a key with a production one", () => {
    const phrases = demoOnlyPhrases({
      "oversight.demo.reset": "Everything returns to the sample world",
      "oversight.demo.short": "Demo",
      "oversight.demo.quote": 'Say "demo" out loud, please',
      "oversight.pricing.accept": "Nothing is signed or sent in this demo",
      "oversight.pricing.accept@production": "The acceptance is recorded",
      "oversight.shared": "A phrase both modes say, word for word",
      "oversight.demo.shared": "A phrase both modes say, word for word",
      "oversight.plain": "Plain words, no production wording",
    });
    assert.deepEqual(phrases.sort(), [
      "Everything returns to the sample world",
      "Nothing is signed or sent in this demo",
    ]);
  });

  it("knows the demo's prefixes", () => {
    assert.equal(isDemoOnlyKey("oversight.demo.reset"), true);
    assert.equal(isDemoOnlyKey("oversight.academySide.title"), true);
    assert.equal(isDemoOnlyKey("oversight.settings.title"), false);
  });
});

describe("the real catalogues", () => {
  const en = read("en");
  const ar = read("ar");

  it("have sound production wordings, in English and in Arabic", () => {
    assert.deepEqual(modeCatalogueProblems(en), []);
    assert.deepEqual(modeCatalogueProblems(ar), []);
  });

  it("give Arabic a production wording for every key English has one for, and no other", () => {
    const keys = (c: Record<string, string>) =>
      Object.keys(c)
        .filter((k) => k.endsWith(PRODUCTION_SUFFIX))
        .sort();
    assert.deepEqual(keys(ar), keys(en));
  });

  it("leave a production build with no demo key and no word of the demo, beta or sample world", () => {
    for (const catalogue of [en, ar]) {
      const production = catalogueForMode(catalogue, "production");
      for (const key of Object.keys(production)) {
        assert.ok(!isDemoOnlyKey(key), key);
        assert.ok(!key.endsWith(PRODUCTION_SUFFIX), key);
        assert.ok(!key.startsWith("oversight.beta."), key);
      }
    }
    // The production English holds none of the sentences that say "this is a demo".
    for (const [key, value] of Object.entries(catalogueForMode(en, "production")))
      assert.ok(
        !/\b(this demo|the demo|demo data|sample world|beta preview|this beta)\b/i.test(value),
        `${key}: ${value}`,
      );
  });

  it("hold demo sentences that no production message contains, so the build check has something to find", () => {
    for (const catalogue of [en, ar]) assert.ok(demoOnlyPhrases(catalogue).length > 20);
  });

  it("keep every key of a production wording in the same places as the demo's", () => {
    // A production wording replaces a message the screens already ask for: it adds no key of its own.
    const production = catalogueForMode(en, "production");
    const demo = catalogueForMode(en, "demo");
    for (const key of Object.keys(production))
      assert.ok(key in en && (key in demo || isDemoOnlyKey(key)), key);
  });
});

describe("the files of the catalogue", () => {
  it("are found where the i18n package keeps them (assets/lang) and where it used to (locales)", () => {
    for (const id of [
      "/repo/packages/figentra/i18n/assets/lang/en/oversight.json",
      "/repo/packages/figentra/i18n/assets/lang/pt-BR/oversight.json?import",
      "C:\\repo\\packages\\figentra\\i18n\\assets\\lang\\ar\\oversight.json",
      "/repo/packages/academorix/i18n/locales/en/oversight.json",
    ])
      assert.ok(isCatalogueFile(id), id);
  });

  it("are not the other catalogues or the coverage list", () => {
    for (const id of [
      "/repo/packages/figentra/i18n/assets/lang/en.json",
      "/repo/packages/figentra/i18n/assets/lang/oversight-coverage.json",
      "/repo/packages/figentra/i18n/assets/lang/en/console.json",
      "/repo/apps/oversight/oversight/src/oversight.json",
    ])
      assert.ok(!isCatalogueFile(id), id);
  });
});
