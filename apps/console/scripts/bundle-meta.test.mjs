/** Which chunks are one language's strings, as the bundle budget reads it (build/bundle-meta.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogChunk, catalogModule, describeBundle } from "../build/bundle-meta.ts";

const locales = "/repo/packages/figentra/i18n/locales";

test("catalogue modules are recognised by the id the catalogue plugins give them", () => {
  assert.deepEqual(catalogModule(`${locales}/en.json`), { lang: "en", kind: "catalog" });
  assert.deepEqual(catalogModule(`${locales}/pt-BR.json`), { lang: "pt-BR", kind: "catalog" });
  assert.deepEqual(catalogModule("\0virtual:console-catalog/zh-Hans"), {
    lang: "zh-Hans",
    kind: "catalog",
  });
  assert.deepEqual(catalogModule("\0virtual:console-i18n/help-ar"), { lang: "ar", kind: "help" });
  assert.deepEqual(catalogModule("\0virtual:console-i18n/story-ru"), { lang: "ru", kind: "story" });
  assert.deepEqual(catalogModule("\0virtual:catalog-part/website/ru"), {
    lang: "ru",
    kind: "part:website",
  });
});

test("code, other JSON and languages the console does not speak are not catalogues", () => {
  for (const id of [
    "/repo/apps/console/src/lib/i18n.tsx",
    "/repo/apps/console/src/ar.ts",
    `${locales}/xx.json`,
    "/repo/packages/figentra/i18n/definitions/en.json",
    "\0virtual:console-catalog/xx",
    "\0virtual:maplibre-worker-url",
  ])
    assert.equal(catalogModule(id), null, id);
});

test("a chunk is a catalogue only when every module in it is one language's strings", () => {
  assert.deepEqual(catalogChunk(["\0virtual:console-catalog/ar"]), {
    lang: "ar",
    kinds: ["catalog"],
  });
  assert.deepEqual(
    catalogChunk(["\0virtual:console-i18n/story-ar", "\0virtual:console-i18n/help-ar"]),
    { lang: "ar", kinds: ["help", "story"] },
  );
  assert.equal(catalogChunk(["\0virtual:console-catalog/ar", "/repo/src/x.ts"]), null);
  assert.equal(
    catalogChunk(["\0virtual:console-catalog/ar", "\0virtual:console-catalog/ru"]),
    null,
  );
  assert.equal(catalogChunk([]), null);
});

test("the metadata names the entry, each chunk's imports and its language", () => {
  const meta = describeBundle({
    "assets/index-A.js": {
      type: "chunk",
      isEntry: true,
      imports: ["assets/catalog-en-B.js"],
      dynamicImports: ["assets/ar-C.js"],
      moduleIds: ["/repo/apps/console/src/main.tsx"],
      viteMetadata: { importedCss: new Set(["assets/index-D.css"]) },
    },
    "assets/catalog-en-B.js": {
      type: "chunk",
      isEntry: false,
      imports: [],
      dynamicImports: [],
      moduleIds: [`${locales}/en.json`],
    },
    "assets/ar-C.js": {
      type: "chunk",
      isEntry: false,
      imports: ["assets/catalog-en-B.js"],
      dynamicImports: [],
      moduleIds: ["\0virtual:console-catalog/ar"],
    },
    "assets/index-D.css": { type: "asset" },
  });
  assert.equal(meta.version, 1);
  assert.equal(meta.entry, "assets/index-A.js");
  assert.deepEqual(Object.keys(meta.chunks).sort(), [
    "assets/ar-C.js",
    "assets/catalog-en-B.js",
    "assets/index-A.js",
  ]);
  assert.deepEqual(meta.chunks["assets/index-A.js"].css, ["assets/index-D.css"]);
  assert.equal(meta.chunks["assets/index-A.js"].catalog, null);
  assert.deepEqual(meta.chunks["assets/ar-C.js"].catalog, { lang: "ar", kinds: ["catalog"] });
  assert.deepEqual(meta.chunks["assets/ar-C.js"].imports, ["assets/catalog-en-B.js"]);
});
