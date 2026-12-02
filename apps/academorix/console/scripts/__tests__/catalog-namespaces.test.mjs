/*
 * The console's strings by namespace (src/build/catalog-namespaces.plugin.ts, src/build/shell-strings.plugin.ts; ACA-3042).
 *
 * The shell is derived: every catalogue key the shell's files name (the static import graph of
 * SHELL_ENTRIES, workspace packages included) is the shell's, plus the families the shell builds from a
 * variable (SHELL_FAMILIES). The first tests guard that and the shell's size; the rest check the plan
 * on this repo and the pieces the Vite plugin is made of.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CONSOLE_LANGUAGES } from "../../src/build/aria-locales.plugin.ts";
import {
  COMMON,
  SHELL,
  entrySection,
  loadersModule,
  namespaceId,
  parseNamespaceId,
  planStrings,
  preloadFiles,
  rewriteImports,
  splitCatalog,
} from "../../src/build/catalog-namespaces.plugin.ts";
import { withoutParts } from "../../src/build/catalog-parts.plugin.ts";
import { withoutDeferred } from "../../src/build/catalog-prune.plugin.ts";
import { referencedKeys } from "../../../../../packages/figentra/i18n/src/core/strings/scan.ts";
import { resolverFor, shellReach } from "../../src/build/shell-keys.plugin.ts";
import {
  inShellFamilies,
  SHELL_ENTRIES,
  SHELL_FAMILIES,
} from "../../src/build/shell-strings.plugin.ts";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const SRC = join(ROOT, "apps", "academorix", "console", "src");
const en = JSON.parse(
  readFileSync(join(ROOT, "packages", "figentra", "i18n", "assets", "lang", "en.json"), "utf8"),
);
const keys = Object.keys(withoutParts(withoutDeferred(en)));
// The keys the console's namespaces are cut from: no help / story (their own deferred chunks) and no
// Website editor part; the Dev tools strings stay (staging and preview builds carry them).
const consoleKeys = keys;

let planned = null;
const plan = () => (planned ??= planStrings(ROOT, keys));

const shellNamed = new Set(referencedKeys(shellReach(ROOT).refs, consoleKeys));
const inShell = (k) => shellNamed.has(k) || inShellFamilies(k);

test("the shell is what its files name: derived from SHELL_ENTRIES' static graph, never hand-listed", () => {
  const p = plan();
  const shell = keys.filter((k) => p.namespaceOf(k) === SHELL);
  assert.ok(shell.length > 1000, `${shell.length} shell keys`);
  for (const k of shellNamed) assert.equal(p.namespaceOf(k), SHELL, k);
  for (const k of keys.filter(inShellFamilies)) assert.equal(p.namespaceOf(k), SHELL, k);
});

test("the shell stays small: well under a third of the console's English keys", () => {
  const p = plan();
  const shell = keys.filter((k) => p.namespaceOf(k) === SHELL).length;
  assert.ok(shell < keys.length / 3, `${shell} of ${keys.length} keys are the shell's`);
});

test("the shell config names real files and real families", () => {
  for (const e of SHELL_ENTRIES) assert.ok(readFileSync(join(ROOT, e), "utf8").length > 0, e);
  assert.ok(SHELL_ENTRIES.includes("apps/academorix/console/src/main.tsx"));
  for (const e of SHELL_FAMILIES)
    assert.ok(e.endsWith(".") && keys.some((k) => k.startsWith(e)), `${e} names no English key`);
});

test("every key is in exactly one namespace: the shell's by the config, the rest by who reads them", () => {
  const p = plan();
  assert.equal(p.namespaces[0], SHELL);
  assert.equal(p.namespaces[1], COMMON);
  assert.equal(new Set(p.namespaces).size, p.namespaces.length);
  for (const k of keys) {
    const ns = p.namespaceOf(k);
    assert.ok(p.namespaces.includes(ns), `${k} -> ${ns}`);
    assert.equal(ns === SHELL, inShell(k), k);
  }
  // What the loading screen says is in the shell: its files name it.
  assert.equal(p.namespaceOf("console.state.loading"), SHELL);
});

test("lazy modules wait for their route namespaces, never the shell's", () => {
  const p = plan();
  for (const [file, list] of p.entries) {
    assert.ok(!list.includes(SHELL), file);
    assert.ok(list.length > 0, file);
  }
  const athletes = p.entries.get(join(SRC, "routes", "athletes.tsx"));
  assert.ok(athletes?.length, "the athletes route reads route strings");
  // Sign-in is a shell entry: its strings are the shell's, it waits for nothing.
  assert.equal(p.entries.get(join(SRC, "routes", "sign-in.tsx")), undefined);
  // Each namespace is worth its chunks (MIN_NAMESPACE_KEYS); common catches the rest.
  const counts = new Map();
  for (const k of keys) counts.set(p.namespaceOf(k), (counts.get(p.namespaceOf(k)) ?? 0) + 1);
  for (const ns of p.namespaces.slice(2)) assert.ok(counts.get(ns) >= 150, ns);
});

test("a lazy file's namespace is its route section, else its feature folder", () => {
  const at = (rel) => join(SRC, ...rel.split("/"));
  assert.equal(entrySection(at("components/dashboard/finance-view.tsx"), ROOT), "money");
  assert.equal(entrySection(at("components/dashboard/commerce/orders-view.tsx"), ROOT), "money");
  assert.equal(entrySection(at("routes/athletes.tsx"), ROOT), "routes");
  assert.equal(entrySection(at("components/studio/board-editor.tsx"), ROOT), "studio");
  assert.equal(
    entrySection(at("components/dashboard/venue/editor/venue-editor-view.tsx"), ROOT),
    "dashboard-venue",
  );
  assert.equal(entrySection(join(ROOT, "packages", "x", "y", "z.ts"), ROOT), "packages");
});

test("a catalogue splits into its namespaces, each in the catalogue's key order", () => {
  const catalog = { "a.1": "A1", "b.1": "B1", "a.2": "A2", "c.1": "C1" };
  const split = splitCatalog(catalog, (k) => (k.startsWith("a.") ? "x" : "y"));
  assert.deepEqual([...split.keys()], ["x", "y"]);
  assert.deepEqual(Object.keys(split.get("x")), ["a.1", "a.2"]);
  assert.deepEqual(Object.keys(split.get("y")), ["b.1", "c.1"]);
});

test("namespace ids carry a dashed namespace and a dashed language", () => {
  assert.equal(namespaceId("money", "pt-BR"), "virtual:console-ns/money-pt-BR");
  assert.deepEqual(parseNamespaceId("\0virtual:console-ns/dashboard-reports-zh-Hans"), {
    ns: "dashboard-reports",
    lang: "zh-Hans",
  });
  assert.deepEqual(parseNamespaceId("virtual:console-ns/shell-en"), { ns: "shell", lang: "en" });
  assert.equal(parseNamespaceId("virtual:console-ns/loaders"), null);
  assert.equal(parseNamespaceId("virtual:console-ns/shell-xx"), null);
});

test("the loaders module names a loader per namespace and language", () => {
  const code = loadersModule(["shell", "common"], ["en", "ar"]);
  assert.match(code, /export const NAMESPACES = \["shell","common"\];/);
  assert.match(code, /"ar": \{\n {4}"shell": \(\) => import\("virtual:console-ns\/shell-ar"\),/);
  assert.equal(code.match(/import\(/g).length, 4);
});

test("an import() of a module that reads route strings waits for them; nothing else changes", () => {
  const file = join(SRC, "app", "router.tsx");
  const resolve = (spec) => (spec.startsWith("@/") ? join(SRC, `${spec.slice(2)}.tsx`) : null);
  const entries = new Map([[join(SRC, "a.tsx"), ["common", "money"]]]);
  const code = [
    'const A = lazy(() => import("@/a"));',
    'const B = lazy(() => import("@/b"));',
    'type M = typeof import("@/a");',
    'void import("react");',
  ].join("\n");
  const out = rewriteImports(code, file, resolve, entries, "/repo/strings.ts");
  const lines = out.split("\n");
  assert.equal(lines[0], 'const A = lazy(() => __withStrings(import("@/a"), ["common","money"]));');
  assert.deepEqual(lines.slice(1, 4), code.split("\n").slice(1));
  assert.equal(lines[4], ';import { withStrings as __withStrings } from "/repo/strings.ts";');
  assert.equal(rewriteImports('import("@/b")', file, resolve, entries, "/r.ts"), null);
});

test("the router's lazy routes are rewritten on this repo", () => {
  const file = join(SRC, "app", "router.tsx");
  const code = readFileSync(file, "utf8");
  const out = rewriteImports(code, file, resolverFor(ROOT), plan().entries, "/repo/strings.ts");
  assert.ok(out, "router.tsx has lazy routes that read route strings");
  assert.match(out, /__withStrings\(import\("@\/routes\/athletes"\), \["[a-z-]+"/);
  // Lines stay where they were (source maps), but for the appended runtime import.
  assert.equal(out.split("\n").length, code.split("\n").length + 2);
});

test("index.html preloads English's shell and the loaders, with their static imports", () => {
  const bundle = {
    "assets/index-A.js": { type: "chunk", facadeModuleId: "/src/main.tsx", imports: [] },
    "assets/shell-en-B.js": {
      type: "chunk",
      facadeModuleId: "\0virtual:console-ns/shell-en",
      imports: [],
    },
    "assets/shell-ar-C.js": {
      type: "chunk",
      facadeModuleId: "\0virtual:console-ns/shell-ar",
      imports: ["assets/shell-en-B.js"],
    },
    "assets/loaders-D.js": {
      type: "chunk",
      facadeModuleId: "\0virtual:console-ns/loaders",
      imports: ["assets/preload-E.js"],
    },
    "assets/preload-E.js": { type: "chunk", facadeModuleId: null, imports: [] },
    "assets/x.css": { type: "asset" },
  };
  const wanted = new Set(["\0virtual:console-ns/loaders", "\0virtual:console-ns/shell-en"]);
  assert.deepEqual(preloadFiles(bundle, wanted), [
    "assets/loaders-D.js",
    "assets/preload-E.js",
    "assets/shell-en-B.js",
  ]);
});

test("no key is lost: for each of the fifteen languages the namespaces' union is the catalogue, key for key", () => {
  const p = plan();
  const langs = [...CONSOLE_LANGUAGES];
  assert.equal(langs.length, 15);
  for (const lang of langs) {
    const full = withoutParts(
      withoutDeferred(
        JSON.parse(
          readFileSync(
            join(ROOT, "packages", "figentra", "i18n", "assets", "lang", `${lang}.json`),
            "utf8",
          ),
        ),
      ),
    );
    const split = splitCatalog(full, p.namespaceOf);
    const union = {};
    let count = 0;
    for (const [ns, part] of split) {
      assert.ok(p.namespaces.includes(ns), `${lang}: ${ns} is a planned namespace`);
      for (const [k, v] of Object.entries(part)) {
        assert.ok(!(k in union), `${lang}: ${k} is in two namespaces`);
        union[k] = v;
        count++;
      }
    }
    assert.equal(count, Object.keys(full).length, `${lang}: key count`);
    assert.deepEqual(union, full, `${lang}: union equals the catalogue`);
  }
});
