/**
 * The catalogues ship as a trie of their keys and flatten back on load (src/build/catalog-trie.plugin.ts): every
 * key of every catalogue, in all fifteen languages, must resolve to the same string as before. The
 * checks run the modules exactly as the bundle gets them (English's trie module, a translation's
 * indexed module laid out against it), over the real catalogue files, never a hand-picked key list.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CONSOLE_LANGUAGES } from "../../src/build/aria-locales.plugin.ts";
import { indexCatalog, indexedModule } from "../../src/build/catalog-index.plugin.ts";
import { catalogPart, CATALOG_PARTS, withoutParts } from "../../src/build/catalog-parts.plugin.ts";
import {
  DEFERRED_NAMESPACES,
  dropSameAsSource,
  onlyDeferred,
  withoutDeferred,
} from "../../src/build/catalog-prune.plugin.ts";
import { fromTrie, toTrie, trieModule, trieOrder } from "../../src/build/catalog-trie.plugin.ts";

const asModule = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const run = async (code) => (await import(asModule(code))).default;
const locale = (lang) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../packages/figentra/i18n/assets/lang/${lang}.json`, import.meta.url),
    ),
  );

const CATALOGS = Object.fromEntries(CONSOLE_LANGUAGES.map((lang) => [lang, locale(lang)]));
const TRANSLATED = CONSOLE_LANGUAGES.filter((lang) => lang !== "en");

/** What a member sees for `key` in `lang`: the language's own string, else English's (the translator's fallback). */
const resolve = (own, en, key) => (Object.hasOwn(own, key) ? own[key] : en[key]);

/** Every key resolves to the same string from `after` as from `before` (both with their English fallback). */
function sameStrings(label, before, beforeEn, after, afterEn) {
  const keys = new Set([...Object.keys(before), ...Object.keys(beforeEn)]);
  for (const key of [...Object.keys(after), ...Object.keys(afterEn)])
    assert.ok(keys.has(key), `${label}: "${key}" appeared`);
  for (const key of keys)
    assert.equal(
      resolve(after, afterEn, key),
      resolve(before, beforeEn, key),
      `${label}: "${key}"`,
    );
}

test("the trie module and fromTrie agree with the catalogue on every key, value and order", async () => {
  for (const lang of CONSOLE_LANGUAGES) {
    const catalog = CATALOGS[lang];
    const flat = fromTrie(toTrie(catalog));
    assert.deepEqual(flat, catalog, lang);
    const loaded = await run(trieModule(catalog));
    assert.deepEqual(loaded, catalog, lang);
    // The order a translation is laid out against is the order the module really yields.
    assert.deepEqual(Object.keys(loaded), trieOrder(catalog), lang);
  }
});

test("main catalogue: every key resolves to the same string in all fifteen languages", async () => {
  const enMain = withoutParts(withoutDeferred(CATALOGS.en));
  const enUrl = asModule(trieModule(enMain));
  const en = (await import(enUrl)).default;
  sameStrings("en", enMain, enMain, en, en);
  const laidOut = trieOrder(enMain);
  for (const lang of TRANSLATED) {
    const before = withoutParts(dropSameAsSource(withoutDeferred(CATALOGS[lang]), CATALOGS.en));
    const after = await run(indexedModule(enUrl, indexCatalog(before, laidOut)));
    assert.deepEqual(after, before, lang);
    sameStrings(lang, before, enMain, after, en);
  }
});

test("help and story: every key resolves to the same string in all fifteen languages", async () => {
  for (const ns of Object.keys(DEFERRED_NAMESPACES)) {
    const enStrings = onlyDeferred(CATALOGS.en, ns);
    assert.ok(Object.keys(enStrings).length > 0, ns);
    const enUrl = asModule(trieModule(enStrings));
    const en = (await import(enUrl)).default;
    sameStrings(`${ns} en`, enStrings, enStrings, en, en);
    for (const lang of TRANSLATED) {
      const before = onlyDeferred(CATALOGS[lang], ns);
      const after = await run(indexedModule(enUrl, indexCatalog(before, trieOrder(enStrings))));
      assert.deepEqual(after, before, `${ns} ${lang}`);
      sameStrings(`${ns} ${lang}`, before, enStrings, after, en);
    }
  }
});

test("lazy parts (the Website editor's strings): every key resolves to the same string in all fifteen languages", async () => {
  for (const part of Object.keys(CATALOG_PARTS)) {
    const enPart = catalogPart(CATALOGS.en, part);
    assert.ok(Object.keys(enPart).length > 0, part);
    const en = await run(trieModule(enPart));
    for (const lang of CONSOLE_LANGUAGES) {
      const before = catalogPart(CATALOGS[lang], part);
      const after = await run(trieModule(before));
      assert.deepEqual(after, before, `${part} ${lang}`);
      sameStrings(`${part} ${lang}`, before, enPart, after, en);
    }
  }
});

test("a key that is also a prefix, integer-like segments and keys the trie can't nest", async () => {
  const catalog = {
    "a.b.c": "C",
    "a.b": "B",
    "help.x.overview.10": "ten",
    "help.x.overview.2": "two",
    "odd..key": "empty segment",
    "trailing.": "trailing dot",
    "x.__proto__.y": "prototype segment",
    plain: "P",
  };
  const { trie, extra } = toTrie(catalog);
  assert.deepEqual(trie.a, { b: { c: "C", "": "B" } });
  assert.deepEqual(extra, {
    "odd..key": "empty segment",
    "trailing.": "trailing dot",
    "x.__proto__.y": "prototype segment",
  });
  const loaded = await run(trieModule(catalog));
  assert.deepEqual(loaded, catalog);
  // Integer-like segments come first inside their branch: the order is the module's, not the file's.
  assert.deepEqual(Object.keys(loaded), trieOrder(catalog));
  assert.deepEqual(
    trieOrder(catalog).filter((k) => k.startsWith("help.")),
    ["help.x.overview.2", "help.x.overview.10"],
  );
});

test("a value that is not a string is refused", () => {
  assert.throws(() => toTrie({ "a.b": 1 }), /not a string/);
});

test("the module is marked pure and carries no flat key list", () => {
  const code = trieModule({ "console.settings.title": "Settings", "console.settings.body": "B" });
  assert.match(code, /^export default \/\* @__PURE__ \*\/ \(/);
  assert.doesNotMatch(code, /console\.settings\./);
});

test("the build ships English, help / story English and every lazy part as trie modules", () => {
  const config = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /if \(m\[2\] === "en"\) return trieModule\(strings\);/);
  assert.match(config, /const enKeys = trieOrder\(onlyDeferred\(readLocale\("en"\), ns\)\);/);
  assert.match(config, /laidOut \?\?= trieOrder\(final\("en"\)\);/);
  assert.match(config, /built = trieOrder\(catalog\);/);
  assert.match(config, /code: trieModule\(catalog\), map: null, moduleType: "js"/);
  const parts = readFileSync(
    new URL("../../src/build/catalog-parts.plugin.ts", import.meta.url),
    "utf8",
  );
  assert.match(parts, /return trieModule\(strings\);/);
});
