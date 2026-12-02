import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { catalogueLanguages } from "../../build/catalogue-strings.plugin.ts";
import { catalogueCodeOf } from "../catalogue-loaders.function.ts";
import { APP_LOCALES } from "../locales.function.ts";

/*
 * ACA-3044: the glob that listed the catalogue files climbed one level too few, matched no file, and no language
 * but English loaded. The build now lists the languages from the folder (`catalogueLanguages`, which the
 * strings plugin serves a loader per language from); this test holds that list to the real files, so a folder
 * that matches nothing fails a test instead of silently shipping English only.
 */

const ROOT = new URL("../../../../../../", import.meta.url).pathname;
const LANG = new URL("packages/figentra/i18n/assets/lang/", `file://${ROOT}`);

const shipped = readdirSync(LANG, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/oversight.json`, LANG)))
  .map((d) => d.name)
  .sort();

test("the build lists every language that has a file, English first, Arabic and Russian among them", () => {
  const languages = catalogueLanguages(ROOT);
  assert.equal(languages[0], "en");
  assert.ok(languages.includes("ar"), "the Arabic catalogue is served");
  assert.ok(languages.includes("ru"), "the Russian catalogue is served");
  assert.deepEqual([...languages].sort(), shipped);
  for (const code of languages) assert.ok((APP_LOCALES as readonly string[]).includes(code), code);
});

test("a folder with no catalogue lists English only (a path that matches nothing ships English only)", () => {
  assert.deepEqual(catalogueLanguages("/nonexistent/root"), ["en"]);
});

test("a catalogue path gives its language, in the assets/lang folder and the older locales one", () => {
  assert.equal(catalogueCodeOf("../../packages/figentra/i18n/assets/lang/ar/oversight.json"), "ar");
  assert.equal(catalogueCodeOf("/i18n/assets/lang/zh-Hans/oversight.json"), "zh-Hans");
  assert.equal(catalogueCodeOf("/i18n/locales/pt-BR/oversight.json"), "pt-BR");
  assert.equal(catalogueCodeOf("/i18n/assets/lang/ar.json"), null);
  assert.equal(catalogueCodeOf("/i18n/assets/lang/ar/console.json"), null);
});
