/** Which chunks are one language's strings, as the bundle budget reads it (src/build/bundle-meta.plugin.ts). */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildRecord,
  bundleMeta,
  catalogChunk,
  catalogModule,
  deployEnvNames,
  describeBundle,
  LANGUAGE_ASSETS,
  languageStylesheets,
} from "../../src/build/bundle-meta.plugin.ts";

const locales = "/repo/packages/figentra/i18n/assets/lang";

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
    "/repo/apps/academorix/console/src/components/i18n/i18n.tsx",
    "/repo/apps/academorix/console/src/ar.ts",
    `${locales}/xx.json`,
    "/repo/packages/figentra/i18n/src/core/definitions/en.json",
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
      moduleIds: ["/repo/apps/academorix/console/src/main.tsx"],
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

/* An asset only one language loads is that language's download (CTO ruling, 28 Nov 2026). */

const notoSc =
  "/repo/node_modules/.pnpm/@fontsource-variable+noto-sans-sc@5.2.10/node_modules/@fontsource-variable/noto-sans-sc/wght.css";

/** A build with the zh-Hans font stylesheet as a CSS-only chunk, as Vite has it before its generateBundle. */
const fontBundle = () => ({
  "assets/index-A.js": {
    type: "chunk",
    isEntry: true,
    imports: [],
    dynamicImports: ["assets/zh-Hans-B.js", "assets/wght-C.js"],
    moduleIds: ["/repo/apps/academorix/console/src/main.tsx"],
    viteMetadata: { importedCss: new Set(["assets/index-D.css"]) },
  },
  "assets/zh-Hans-B.js": {
    type: "chunk",
    isEntry: false,
    imports: [],
    dynamicImports: [],
    moduleIds: ["\0virtual:console-catalog/zh-Hans"],
  },
  "assets/wght-C.js": {
    type: "chunk",
    isEntry: false,
    imports: [],
    dynamicImports: [],
    moduleIds: [notoSc],
    viteMetadata: { importedCss: new Set(["assets/wght-E.css"]) },
  },
  "assets/index-D.css": { type: "asset" },
  "assets/wght-E.css": { type: "asset" },
});

test("the Noto Sans SC faces are zh-Hans's, and no other font is a language's", () => {
  assert.deepEqual(catalogModule(notoSc), { lang: "zh-Hans", kind: "font" });
  assert.deepEqual(
    LANGUAGE_ASSETS.map((a) => a.lang),
    ["zh-Hans"],
  );
  for (const id of [
    "/repo/node_modules/.pnpm/@fontsource-variable+noto-sans-arabic@5/node_modules/@fontsource-variable/noto-sans-arabic/wght.css",
    "/repo/apps/academorix/console/src/styles/styles.css",
  ])
    assert.equal(catalogModule(id), null, id);
});

test("a language's stylesheet is listed with that language, even after Vite drops its empty script", () => {
  const bundle = fontBundle();
  const sheets = languageStylesheets(bundle);
  assert.deepEqual(sheets, { "assets/wght-E.css": { lang: "zh-Hans", kinds: ["font"] } });
  // What Vite's own generateBundle does to a CSS-only chunk: its script is gone by writeBundle.
  delete bundle["assets/wght-C.js"];
  const meta = describeBundle(bundle, sheets);
  assert.deepEqual(meta.chunks["assets/wght-E.css"], {
    imports: [],
    dynamicImports: [],
    css: [],
    catalog: { lang: "zh-Hans", kinds: ["font"] },
  });
  assert.equal(meta.chunks["assets/index-D.css"], undefined);
  // A stylesheet the bundle no longer has is not listed.
  delete bundle["assets/wght-E.css"];
  assert.equal(describeBundle(bundle, sheets).chunks["assets/wght-E.css"], undefined);
});

test("the plugin reads the stylesheets before Vite's generateBundle and writes them to the metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundle-meta-"));
  try {
    const file = join(dir, "chunks.json");
    const plugin = bundleMeta(file);
    assert.equal(plugin.generateBundle.order, "pre");
    const bundle = fontBundle();
    plugin.generateBundle.handler({}, bundle);
    delete bundle["assets/wght-C.js"];
    plugin.writeBundle({}, bundle);
    const meta = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(meta.chunks["assets/wght-E.css"].catalog, {
      lang: "zh-Hans",
      kinds: ["font"],
    });
    assert.deepEqual(meta.chunks["assets/zh-Hans-B.js"].catalog, {
      lang: "zh-Hans",
      kinds: ["catalog"],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* Whether the build was deploy-like: which listed public build variables it had, as booleans (gate fix). */

const deployEnvFile = fileURLToPath(
  new URL(
    "../../../../../packages/academorix/cli/src/config/ci/console-deploy-env.json",
    import.meta.url,
  ),
);

test("the names come from packages/academorix/cli/src/config/ci/console-deploy-env.json (build and notSet), names only", () => {
  const names = deployEnvNames(deployEnvFile);
  const list = JSON.parse(readFileSync(deployEnvFile, "utf8"));
  assert.deepEqual(names, [...new Set([...Object.keys(list.build), ...list.notSet])].sort());
  for (const k of ["VITE_POSTHOG_KEY", "VITE_APP_ENV", "VITE_MODULES_OFF"])
    assert.ok(names.includes(k), k);
});

test("the record says which names were set, as booleans, never a value", () => {
  const record = buildRecord(
    {
      VITE_APP_ENV: " production ",
      VITE_POSTHOG_KEY: "phc_inert_not_a_key",
      VITE_SENTRY_DSN: "  ",
    },
    ["VITE_POSTHOG_KEY", "VITE_SENTRY_DSN", "VITE_TURNSTILE_SITE_KEY"],
  );
  assert.deepEqual(record, {
    appEnv: "production",
    set: { VITE_POSTHOG_KEY: true, VITE_SENTRY_DSN: false, VITE_TURNSTILE_SITE_KEY: false },
  });
  assert.doesNotMatch(JSON.stringify(record), /phc_/);
});

test("the plugin writes the record into the metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundle-meta-"));
  try {
    const file = join(dir, "chunks.json");
    const build = buildRecord({ VITE_APP_ENV: "production", VITE_POSTHOG_KEY: "x" }, [
      "VITE_POSTHOG_KEY",
    ]);
    const plugin = bundleMeta(file, build);
    const bundle = fontBundle();
    plugin.generateBundle.handler({}, bundle);
    plugin.writeBundle({}, bundle);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).build, {
      appEnv: "production",
      set: { VITE_POSTHOG_KEY: true },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a malformed list fails the build instead of recording nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundle-meta-"));
  try {
    const file = join(dir, "list.json");
    writeFileSync(file, JSON.stringify({ build: [] }));
    assert.throws(() => deployEnvNames(file), /not the console deploy env list/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
