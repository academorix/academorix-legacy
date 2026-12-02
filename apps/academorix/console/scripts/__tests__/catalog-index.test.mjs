/** ar / ru ship their values in the English key order and rebuild the same catalogue on load. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  indexCatalog,
  indexedModule,
} from "../../../../../packages/figentra/i18n/src/core/strings/indexed.ts";

const asModule = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

const en = {
  "console.a": "A",
  "console.b": "B",
  "console.c": "C",
  "console.d": "D",
};
const enModule = asModule(`export default ${JSON.stringify(en)};`);

/** The translation module exactly as the bundle gets it, run against the English module. */
async function load(indexed) {
  return (await import(asModule(indexedModule(enModule, indexed)))).default;
}

test("a translation round-trips through the English key order", async () => {
  const ar = { "console.c": "ج", "console.a": "أ" };
  const indexed = indexCatalog(ar, Object.keys(en));
  // Missing keys are 0 (English fallback) and trailing ones are trimmed.
  assert.deepEqual(indexed, { values: ["أ", 0, "ج"], extra: {} });
  assert.deepEqual(await load(indexed), ar);
});

test("a key English doesn't have is kept as-is", async () => {
  const ru = { "console.b": "Б", "console.stale": "Старый" };
  const indexed = indexCatalog(ru, Object.keys(en));
  assert.deepEqual(indexed, { values: [0, "Б"], extra: { "console.stale": "Старый" } });
  assert.deepEqual(await load(indexed), ru);
});

test("an empty translation is an empty catalogue", async () => {
  assert.deepEqual(await load(indexCatalog({}, Object.keys(en))), {});
});

test("integer-like keys are refused: a JS object reorders them", () => {
  assert.throws(() => indexCatalog({}, ["console.a", "12"]), /integer-like/);
});

test("the module imports the English catalogue and is marked pure", () => {
  const code = indexedModule(
    "/abs/locales/en.json",
    indexCatalog({ "console.d": "Д" }, Object.keys(en)),
  );
  assert.match(code, /^import source from "\/abs\/locales\/en\.json";/);
  assert.match(code, /export default \/\* @__PURE__ \*\/ \(/);
  assert.match(code, /\(source, \[0,0,0,"Д"\], \{\}\);$/);
});
