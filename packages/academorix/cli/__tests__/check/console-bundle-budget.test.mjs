#!/usr/bin/env node
/* Tests for the ratchet / lock rules in console-bundle-budget.mjs (node:test). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  CHUNK_META,
  catalogAccount,
  catalogProblems,
  effective,
  lock,
  metaProblem,
  productProblems,
  namespaceSizes,
  ratchet,
  staticGraph,
} from "../../src/core/scripts/check/console-bundle-budget.script.mjs";

const base = {
  version: "0.0.1",
  initialGzip: 1_000_000,
  totalGzip: 3_000_000,
  largestChunkGzip: 700_000,
  history: [],
};

test("ratchet leaves the budget alone while the version is unchanged", () => {
  assert.equal(ratchet(base, "0.0.1", "2026-10-18"), base);
});

test("ratchet lowers only the initial budget by 5% on a new version and records it", () => {
  const next = ratchet(base, "0.1.0", "2026-10-19");
  assert.equal(next.version, "0.1.0");
  assert.equal(next.initialGzip, 950_000);
  assert.equal(next.totalGzip, base.totalGzip);
  assert.equal(next.largestChunkGzip, base.largestChunkGzip);
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0].initialGzip, 950_000);
});

test("ratchet compounds across releases", () => {
  const twice = ratchet(ratchet(base, "0.1.0", "d"), "0.2.0", "d");
  assert.equal(twice.initialGzip, 902_500);
});

test("lock tightens to the measured size rounded up to a whole KiB", () => {
  const next = lock(base, 900_001, "d");
  assert.equal(next.initialGzip, 879 * 1024);
  assert.equal(next.history.length, 1);
});

test("lock never raises the budget", () => {
  assert.equal(lock(base, 1_200_000, "d"), base);
});

const temporary = {
  until: "2026-12-15",
  restore: { initialGzip: 900_000, totalGzip: 2_800_000 },
};

test("a temporary budget holds its limits through its end date, then the restore values return", () => {
  const b = { ...base, initialGzip: 1_100_000, totalGzip: 3_200_000, temporary };
  assert.equal(effective(b, "2026-11-17").initialGzip, 1_100_000);
  assert.equal(effective(b, "2026-12-15").totalGzip, 3_200_000);
  const after = effective(b, "2026-12-16");
  assert.equal(after.initialGzip, 900_000);
  assert.equal(after.totalGzip, 2_800_000);
  assert.equal(after.largestChunkGzip, 700_000);
});

test("a budget without a temporary block is unchanged", () => {
  assert.equal(effective(base, "2030-01-01"), base);
});

test("a temporary block without a valid end date or restore values fails closed (throws)", () => {
  const ok = { until: "2026-12-15", restore: { initialGzip: 900_000, totalGzip: 2_800_000 } };
  for (const t of [
    { ...ok, until: undefined },
    { ...ok, until: "15 Dec 2026" },
    { ...ok, until: "2026-13-40" },
    { ...ok, until: "2026-02-30" },
    { until: ok.until },
    { ...ok, restore: { initialGzip: 900_000 } },
    { ...ok, restore: { initialGzip: "900000", totalGzip: 2_800_000 } },
    { ...ok, restore: { initialGzip: 0, totalGzip: 2_800_000 } },
  ])
    assert.throws(() => effective({ ...base, temporary: t }, "2026-11-17"), /temporary budget/);
});

/* Language catalogues: one translation counts, and none loads first (27 Nov 2026). */

const cat = (lang, ...kinds) => ({ lang, kinds: kinds.length ? kinds : ["catalog"] });
const chunk = (imports = [], catalog = null, dynamicImports = []) => ({
  imports,
  dynamicImports,
  css: [],
  catalog,
});
// A build: the entry imports the vendor chunk; every language (English too), help and the lazy
// route load on demand. A translation's chunk imports English's (indexedCatalogs).
const meta = {
  version: 1,
  entry: "assets/index-AAAAAAAA.js",
  chunks: {
    "assets/index-AAAAAAAA.js": chunk(["assets/vendor-BBBBBBBB.js"], null, [
      "assets/catalog-en-CCCCCCCC.js",
      "assets/ar-DDDDDDDD.js",
      "assets/ru-EEEEEEEE.js",
      "assets/route-x-FFFFFFFF.js",
    ]),
    "assets/vendor-BBBBBBBB.js": chunk(),
    "assets/catalog-en-CCCCCCCC.js": chunk([], cat("en")),
    "assets/help-en-GGGGGGGG.js": chunk([], cat("en", "help")),
    "assets/ar-DDDDDDDD.js": chunk(["assets/catalog-en-CCCCCCCC.js"], cat("ar")),
    "assets/help-ar-HHHHHHHH.js": chunk([], cat("ar", "help")),
    "assets/ru-EEEEEEEE.js": chunk(["assets/catalog-en-CCCCCCCC.js"], cat("ru")),
    "assets/de-IIIIIIII.js": chunk(["assets/catalog-en-CCCCCCCC.js"], cat("de")),
    "assets/route-x-FFFFFFFF.js": chunk(["assets/vendor-BBBBBBBB.js"]),
  },
};
const sizes = {
  "index-AAAAAAAA.js": 100,
  "vendor-BBBBBBBB.js": 200,
  "catalog-en-CCCCCCCC.js": 300,
  "help-en-GGGGGGGG.js": 30,
  "ar-DDDDDDDD.js": 250,
  "help-ar-HHHHHHHH.js": 40,
  "ru-EEEEEEEE.js": 280,
  "de-IIIIIIII.js": 150,
  "route-x-FFFFFFFF.js": 50,
};
const gzipOf = (name) => sizes[name];
const first = new Set(["index-AAAAAAAA.js", "vendor-BBBBBBBB.js"]);

test("the static graph follows imports from the entry, not dynamic imports", () => {
  assert.deepEqual([...staticGraph(meta)].sort(), ["index-AAAAAAAA.js", "vendor-BBBBBBBB.js"]);
});

test("the total counts ONE language's download, the largest: its chunks plus English's, not the rest", () => {
  const a = catalogAccount(meta, gzipOf);
  assert.equal(a.source.lang, "en");
  assert.equal(a.source.gzip, 330); // main catalogue + help
  // Arabic (250 + 40 help = 290) outweighs Russian (280): the largest is by language, not by file.
  assert.equal(a.largest.lang, "ar");
  assert.equal(a.largest.gzip, 290);
  assert.deepEqual(
    a.leftOut.map((g) => g.lang),
    ["ru", "de"],
  );
  assert.equal(a.leftOutGzip, 430);
  assert.deepEqual([...a.leftOutFiles].sort(), ["de-IIIIIIII.js", "ru-EEEEEEEE.js"]);
});

test("a fifteenth language that is not the largest leaves the counted total unchanged", () => {
  const before = catalogAccount(meta, gzipOf);
  const more = structuredClone(meta);
  more.chunks["assets/tr-JJJJJJJJ.js"] = chunk([], cat("tr"));
  const after = catalogAccount(more, (n) => (n === "tr-JJJJJJJJ.js" ? 200 : gzipOf(n)));
  assert.equal(after.leftOutGzip - before.leftOutGzip, 200);
  assert.equal(after.largest.lang, before.largest.lang);
});

test("one language and no translation: nothing is left out", () => {
  const only = { ...meta, chunks: { "assets/catalog-en-CCCCCCCC.js": chunk([], cat("en")) } };
  const a = catalogAccount(only, gzipOf);
  assert.equal(a.largest, null);
  assert.equal(a.leftOutGzip, 0);
});

test("every catalogue loads on demand, English's main catalogue included", () => {
  assert.deepEqual(catalogProblems(meta, first), []);
});

test("English's main catalogue in the first load fails like any other language", () => {
  assert.deepEqual(catalogProblems(meta, new Set([...first, "catalog-en-CCCCCCCC.js"])), [
    "catalog-en-CCCCCCCC.js (en catalog) is in the first load",
  ]);
  const imported = structuredClone(meta);
  imported.chunks["assets/index-AAAAAAAA.js"].imports.push("assets/catalog-en-CCCCCCCC.js");
  assert.deepEqual(catalogProblems(imported, first), [
    "catalog-en-CCCCCCCC.js (en catalog) is in the first load",
  ]);
});

test("a translation the entry reaches through another chunk's static import fails too", () => {
  const deep = structuredClone(meta);
  deep.chunks["assets/vendor-BBBBBBBB.js"].imports.push("assets/ru-EEEEEEEE.js");
  // ru imports English's catalogue: both are now in the first load.
  assert.deepEqual(catalogProblems(deep, first).sort(), [
    "catalog-en-CCCCCCCC.js (en catalog) is in the first load",
    "ru-EEEEEEEE.js (ru catalog) is in the first load",
  ]);
});

test("a translation in the first load fails, whether index.html preloads it or the entry imports it", () => {
  const preloaded = new Set([...first, "ar-DDDDDDDD.js"]);
  assert.deepEqual(catalogProblems(meta, preloaded), [
    "ar-DDDDDDDD.js (ar catalog) is in the first load",
  ]);
  const imported = structuredClone(meta);
  imported.chunks["assets/vendor-BBBBBBBB.js"].imports.push("assets/help-en-GGGGGGGG.js");
  assert.deepEqual(catalogProblems(imported, first), [
    "help-en-GGGGGGGG.js (en help) is in the first load",
  ]);
});

test("metadata that names no catalogue at all fails (the build no longer recognises them)", () => {
  const none = { ...meta, chunks: { "assets/index-AAAAAAAA.js": chunk() } };
  assert.match(catalogProblems(none, first)[0], /no language catalogue chunk/);
});

test("metadata from another build, or none, is refused (the total then counts every language)", () => {
  const files = Object.keys(sizes);
  assert.equal(metaProblem(meta, files, first), null);
  assert.match(metaProblem(null, files, first), /no bundle metadata/);
  assert.match(metaProblem({ version: 2 }, files, first), /unreadable/);
  const other = { ...meta, entry: "assets/index-ZZZZZZZZ.js" };
  assert.match(metaProblem(other, files, first), /another build/);
  const gone = files.filter((f) => f !== "de-IIIIIIII.js");
  assert.match(metaProblem(meta, gone, first), /dist\/assets lacks \(de-IIIIIIII\.js\)/);
});

test("the console build writes the metadata where this script reads it", () => {
  const config = readFileSync(
    new URL("../../../../../apps/academorix/console/vite.config.ts", import.meta.url),
    "utf8",
  );
  const rel = CHUNK_META.replace(/^apps\/academorix\/console\//, "./");
  assert.ok(config.includes(`bundleMeta(`), "vite.config.ts uses bundleMeta");
  assert.ok(config.includes(`"${rel}"`), `vite.config.ts writes ${rel}`);
});

/* An asset only one language loads counts with that language (CTO ruling, 28 Nov 2026): the zh-Hans font stylesheet. */

const withFont = () => {
  const m = structuredClone(meta);
  m.chunks["assets/zh-Hans-KKKKKKKK.js"] = chunk(["assets/catalog-en-CCCCCCCC.js"], cat("zh-Hans"));
  // build/bundle-meta.ts lists the Noto Sans SC stylesheet with its language (`LANGUAGE_ASSETS`).
  m.chunks["assets/wght-LLLLLLLL.css"] = chunk([], cat("zh-Hans", "font"));
  return m;
};
const fontSizes = (name) =>
  ({ "zh-Hans-KKKKKKKK.js": 100, "wght-LLLLLLLL.css": 31 })[name] ?? gzipOf(name);

test("the zh-Hans font stylesheet is zh-Hans's download: left out with zh-Hans, never in the shared total", () => {
  const a = catalogAccount(withFont(), fontSizes);
  const zh = a.groups.find((g) => g.lang === "zh-Hans");
  assert.equal(zh.gzip, 131);
  assert.deepEqual(zh.files.sort(), ["wght-LLLLLLLL.css", "zh-Hans-KKKKKKKK.js"]);
  // zh-Hans is not the largest language, so its stylesheet leaves the counted total with its catalogue.
  assert.equal(a.largest.lang, "ar");
  assert.ok(a.leftOutFiles.has("wght-LLLLLLLL.css"));
  assert.equal(a.leftOutGzip, 430 + 131);
});

test("when zh-Hans is the largest language, its font stylesheet counts with it", () => {
  const a = catalogAccount(withFont(), (n) => (n === "wght-LLLLLLLL.css" ? 400 : fontSizes(n)));
  assert.equal(a.largest.lang, "zh-Hans");
  assert.equal(a.largest.gzip, 500);
  assert.ok(!a.leftOutFiles.has("wght-LLLLLLLL.css"));
});

test("the font stylesheet in the first load fails like a catalogue", () => {
  const m = withFont();
  assert.deepEqual(catalogProblems(m, first), []);
  assert.deepEqual(catalogProblems(m, new Set([...first, "wght-LLLLLLLL.css"])), [
    "wght-LLLLLLLL.css (zh-Hans font) is in the first load",
  ]);
  const files = [...Object.keys(sizes), "zh-Hans-KKKKKKKK.js", "wght-LLLLLLLL.css"];
  assert.equal(metaProblem(m, files, first), null);
});

test("a product app's modules in any console chunk fail the budget (ADR 0079 decision 6)", () => {
  assert.deepEqual(productProblems({ productModules: [] }), []);
  const found = productProblems({
    productModules: [
      "/repo/packages/venue/venue/src/core/scene/index.ts",
      "/repo/node_modules/three/build/three.module.js",
    ],
  });
  assert.equal(found.length, 2);
  assert.match(
    found[0],
    /product app's module is in the console bundle: \/repo\/packages\/venue\/venue/,
  );
});

test("a build that recorded no product modules cannot be called clean (fails closed)", () => {
  for (const broken of [
    null,
    {},
    { productModules: "none" },
    { version: 1, entry: "a.js", chunks: {} },
  ])
    assert.equal(productProblems(broken).length, 1, JSON.stringify(broken));
});

/* Strings by namespace: English's shell is the one catalogue chunk in the first load (2 Dec 2026, ACA-3042). */

// A build whose entry statically imports nothing catalogue-like; the shell namespace of English is
// preloaded by index.html; route namespaces and other languages load on demand.
const nsMeta = {
  version: 1,
  entry: "assets/index-AAAAAAAA.js",
  chunks: {
    "assets/index-AAAAAAAA.js": chunk([], null, ["assets/money-en-KKKKKKKK.js"]),
    "assets/shell-en-LLLLLLLL.js": chunk([], cat("en", "ns:shell")),
    "assets/money-en-KKKKKKKK.js": chunk([], cat("en", "ns:money")),
    "assets/shell-ar-MMMMMMMM.js": chunk(["assets/shell-en-LLLLLLLL.js"], cat("ar", "ns:shell")),
  },
};
const nsSizes = {
  "index-AAAAAAAA.js": 100,
  "shell-en-LLLLLLLL.js": 60,
  "money-en-KKKKKKKK.js": 30,
  "shell-ar-MMMMMMMM.js": 55,
};

test("English's shell namespace in the first load, preloaded, is the one allowed catalogue", () => {
  assert.deepEqual(
    catalogProblems(nsMeta, new Set(["index-AAAAAAAA.js", "shell-en-LLLLLLLL.js"])),
    [],
  );
});

test("English's shell namespace NOT preloaded fails: the first paint would wait", () => {
  assert.deepEqual(catalogProblems(nsMeta, new Set(["index-AAAAAAAA.js"])), [
    "shell-en-LLLLLLLL.js (en ns:shell) is not preloaded by index.html (English's first paint would wait)",
  ]);
});

test("a route namespace or another language's shell in the first load fails", () => {
  const initial = new Set([
    "index-AAAAAAAA.js",
    "shell-en-LLLLLLLL.js",
    "money-en-KKKKKKKK.js",
    "shell-ar-MMMMMMMM.js",
  ]);
  assert.deepEqual(catalogProblems(nsMeta, initial).sort(), [
    "money-en-KKKKKKKK.js (en ns:money) is in the first load",
    "shell-ar-MMMMMMMM.js (ar ns:shell) is in the first load",
  ]);
});

test("the report names English's shell and the largest route namespace", () => {
  const n = namespaceSizes(nsMeta, (name) => nsSizes[name]);
  assert.equal(n.count, 2);
  assert.equal(n.shell.gzip, 60);
  assert.equal(n.largestRoute.ns, "money");
});
