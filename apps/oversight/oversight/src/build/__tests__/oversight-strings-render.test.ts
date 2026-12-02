import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";

import type * as ReactNs from "react";
import type * as ReactServerNs from "react-dom/server";
import { createServer, defaultServerConditions, type ViteDevServer } from "vite";

import {
  catalogueLanguages,
  oversightStrings,
  planStrings,
  readCatalogue,
  REST,
  SHELL,
  splitCatalog,
} from "../catalogue-strings.plugin.ts";

/*
 * ACA-836: Oversight's strings load in two parts, and no slow catalogue ever shows a raw key. The provider side,
 * through Vite's SSR module runner with the build's own strings plugin (no effect runs there, so loading is
 * explicit, and module state carries from one test to the next):
 *
 *   - `OversightI18n` draws nothing until the core of English and of the language is in;
 *   - with ONLY the core loaded, the core paints: every key it names renders as English, and nothing asks for
 *     another part;
 *   - a key of the rest shows nothing (never its raw id) and asks for every part; once all are in it shows, and
 *     a key no catalogue has shows as before;
 *   - a lazy screen's `import()` resolves only once the rest is in, for English and the active language;
 *   - a slow Arabic catalogue draws nothing (no English flash, no raw key) until its parts are in.
 */

const ROOT = new URL("../../../../../../", import.meta.url).pathname;
const APP = join(ROOT, "apps", "oversight", "oversight");
const SRC = join(APP, "src");
const en = readCatalogue(ROOT, "en", "production");
const ar = readCatalogue(ROOT, "ar", "production");

type Mod = Record<string, any>;
let server: ViteDevServer;
let React: typeof ReactNs;
let renderToStaticMarkup: typeof ReactServerNs.renderToStaticMarkup;
let i18n: Mod;
let strings: Mod;
let catalogues: Mod;

before(async () => {
  server = await createServer({
    configFile: false,
    root: APP,
    logLevel: "error",
    appType: "custom",
    plugins: [oversightStrings({ root: ROOT, mode: "production" })],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react"],
    },
    ssr: {
      noExternal: [/^@academorix\//],
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        externalConditions: ["academorix-source"],
      },
    },
  });
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  i18n = await server.ssrLoadModule("/src/components/i18n/i18n.tsx");
  strings = (await server.ssrLoadModule("/src/functions/strings.function.ts")).strings;
  catalogues = await server.ssrLoadModule("/src/functions/catalogues.function.ts");
});

after(async () => {
  await server?.close();
});

const render = (child: unknown) =>
  renderToStaticMarkup(React.createElement(i18n.OversightI18n, { profile: null }, child as never));

function Lines({ keys }: { keys: string[] }) {
  const t = i18n.useT();
  return React.createElement(
    "ul",
    null,
    ...keys.map((k) => React.createElement("li", { key: k }, t(k))),
  );
}

const plan = planStrings(ROOT, Object.keys(en));
const inShell = (k: string) => plan.namespaceOf(k) === SHELL;
/** A raw catalogue id in text: a dotted key that names a key of the catalogue. */
const rawKeys = (html: string) =>
  [...html.replace(/<[^>]+>/g, " ").matchAll(/\b[a-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+\b/g)]
    .map((m) => m[0])
    .filter((k) => k in en);
/** A plain-text message of the rest (no values, no markup) to render and look for. */
const restKey = Object.keys(en).find(
  (k) =>
    !inShell(k) &&
    /^oversight\.[a-z]+\.[A-Za-z]+$/.test(k) &&
    /^[A-Za-z][A-Za-z ,'-]+$/.test(en[k]!),
)!;

test("the provider and the store import no catalogue file statically", () => {
  for (const file of [
    ["components", "i18n", "i18n.tsx"],
    ["functions", "strings.function.ts"],
    ["functions", "catalogues.function.ts"],
  ]) {
    const source = readFileSync(join(SRC, ...file), "utf8");
    assert.doesNotMatch(
      source,
      /^import\s(?!type\s)[^;]*["']@academorix\/i18n\/locales\/[a-z-]+\/oversight\.json["']/m,
      file.join("/"),
    );
    assert.doesNotMatch(source, /^import\s[^;]*["']virtual:oversight-ns\//m, file.join("/"));
    assert.doesNotMatch(source, /import\.meta\.glob/, file.join("/"));
  }
  assert.match(
    readFileSync(join(SRC, "functions", "strings.function.ts"), "utf8"),
    /import\("virtual:oversight-ns\/loaders"\)/,
  );
});

test("every part the build serves decodes to its source part, key for key, in every language", async () => {
  // English is a trie flattened on load and a translation is values in English's key order: the encodings
  // lose nothing (a translation's stale key and a blank value included).
  for (const lang of catalogueLanguages(ROOT)) {
    const parts = splitCatalog(readCatalogue(ROOT, lang, "production"), plan.namespaceOf);
    for (const ns of [SHELL, REST]) {
      const served = (await server.ssrLoadModule(`virtual:oversight-ns/${ns}-${lang}`)).default;
      assert.deepEqual({ ...served }, parts.get(ns) ?? {}, `${lang} ${ns}`);
    }
  }
});

test("before the core is in, Oversight draws nothing (no raw key, no English flash)", () => {
  assert.equal(render(React.createElement("p", null, "painted")), "");
});

test("with only the core loaded, the core paints in English: no raw key, no other part asked for", async () => {
  await strings.ensure([SHELL], ["en"]);
  const shellKeys = Object.keys(en).filter(inShell);
  assert.ok(shellKeys.length > 100, `${shellKeys.length} core keys`);
  const html = render(React.createElement(Lines, { keys: shellKeys }));
  const items = [...html.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => m[1]);
  assert.equal(items.length, shellKeys.length);
  assert.deepEqual(
    shellKeys.filter((k, i) => items[i] === "" && en[k] !== ""),
    [],
    "core keys that rendered nothing",
  );
  assert.deepEqual(rawKeys(html), []);
  // Nothing the core rendered asked for the rest (a miss would have, by now).
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(strings.loaded("en"), [SHELL]);
});

test("a key of the rest shows nothing (never its raw id) while the rest is out, asks for it, then shows", async () => {
  assert.ok(restKey, "a plain key of the rest");
  assert.equal(strings.isLoaded("en", REST), false);
  const first = render(React.createElement(Lines, { keys: [restKey] }));
  assert.match(first, /<li><\/li>/);
  assert.ok(!first.includes(restKey), "the raw key never shows");
  assert.equal(strings.complete("en"), false);
  // The miss asked for everything (the effect-free render can't wait: await it here).
  await catalogues.loadCatalogue("en");
  assert.equal(strings.complete("en"), true);
  const done = render(React.createElement(Lines, { keys: [restKey, "oversight.no.such.key"] }));
  assert.ok(done.includes(`<li>${en[restKey]}</li>`), done);
  // Everything is in: a key no catalogue has shows as before (the key).
  assert.match(done, /<li>oversight\.no\.such\.key<\/li>/);
});

test("a lazy screen's import resolves only once the rest is in, for English and the active language", async () => {
  const app = await server.transformRequest("/src/app.tsx", { ssr: true });
  const m =
    /withStrings\)?\(\s*(?:import|__vite_ssr_dynamic_import__)\(\s*"[^"]*\/screens\/cases(?:\.tsx)?"[^)]*\),\s*(\[[^\]]*\])\)/.exec(
      app!.code,
    );
  assert.ok(m, "the cases screen's import waits for its strings");
  assert.deepEqual(JSON.parse(m[1]!), [REST]);
  // A language whose parts are not in yet: the screen's import waits for them.
  strings.setActiveCatalog("ar");
  assert.equal(strings.isLoaded("ar", REST), false);
  let resolved = false;
  const route = strings
    .withStrings(Promise.resolve("the route"), [REST])
    .then((x: string) => ((resolved = true), x));
  assert.equal(resolved, false);
  assert.equal(await route, "the route");
  assert.ok(strings.isLoaded("ar", REST) && strings.isLoaded("en", REST), "loaded with the route");
  strings.setActiveCatalog("en");
});

test("a slow Arabic catalogue draws nothing, then Arabic: never a raw key, never English", async (t) => {
  const globals = globalThis as { window?: unknown };
  globals.window = { localStorage: { getItem: () => "ar", setItem: () => undefined } };
  t.after(() => {
    delete globals.window;
  });
  const shellKey = Object.keys(ar).find(
    (k) =>
      inShell(k) &&
      k in en &&
      /^oversight\.[a-z]+\.[A-Za-z]+$/.test(k) &&
      !/[{}<]/.test(ar[k]!) &&
      ar[k] !== en[k],
  )!;
  assert.ok(shellKey, "a core key with an Arabic text of its own");
  // Arabic's core is out (a slow catalogue): the page draws nothing, as on the first paint.
  assert.equal(strings.isLoaded("ar", SHELL), false);
  const slow = render(React.createElement(Lines, { keys: [shellKey] }));
  assert.equal(slow, "");
  // The language overlay brings the core, then the rest, for English and Arabic.
  await strings.ensureLanguage("ar");
  assert.ok(strings.isLoaded("ar", SHELL) && strings.isLoaded("ar", REST));
  const done = render(React.createElement(Lines, { keys: [shellKey] }));
  assert.ok(done.includes(`<li>${ar[shellKey]}</li>`), done);
  assert.ok(!done.includes(en[shellKey]!), "no English where Arabic has the text");
  assert.deepEqual(rawKeys(done), []);
});
