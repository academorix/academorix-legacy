/*
 * The console's strings load by namespace (27 Nov 2026; src/build/catalog-namespaces.plugin.ts, functions/strings.function.ts,
 * the console-bundle-budget check reads the built chunks). The provider side, through Vite's
 * SSR module runner with the build's own string plugin (as in onboarding-no-tenant.test.mjs; no
 * effect runs there, so loading is explicit, and module state carries from one test to the next):
 *
 *   - `ConsoleI18n` keeps the page's boot splash up until the shell namespace is in;
 *   - with ONLY the shell namespace loaded, the shell paints: every key its files name renders as
 *     English, the sign-in step renders with no raw key, and nothing asks for another namespace;
 *   - a route waits for its namespace (the router's `import()`s are rewritten to wait);
 *   - a key outside the loaded namespaces shows nothing (never its raw id) and asks for every
 *     namespace; once all are in it shows, and a key no catalogue has shows as before.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { createServer, defaultServerConditions } from "vite";

import { withoutParts } from "../../src/build/catalog-parts.plugin.ts";
import { withoutDeferred } from "../../src/build/catalog-prune.plugin.ts";
import { referencedKeys } from "../../../../../packages/figentra/i18n/src/core/strings/scan.ts";
import { shellReach } from "../../src/build/shell-keys.plugin.ts";
import { inShellFamilies } from "../../src/build/shell-strings.plugin.ts";
import { proStub, REPO_ROOT, testStrings } from "../strings-plugin.mjs";

const ROOT = join(REPO_ROOT, "apps", "academorix", "console");
const SRC = join(ROOT, "src");
const en = JSON.parse(
  readFileSync(
    join(REPO_ROOT, "packages", "figentra", "i18n", "assets", "lang", "en.json"),
    "utf8",
  ),
);

let server;
let React;
let renderToStaticMarkup;
let MemoryRouter;
let i18n;
let strings;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    plugins: [proStub(), testStrings()],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react"],
    },
    ssr: {
      noExternal: [/^@academorix\//, /^@heroui-pro\//],
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        externalConditions: ["academorix-source"],
      },
    },
  });
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ MemoryRouter } = await import("react-router"));
  i18n = await server.ssrLoadModule("/src/components/i18n/i18n.tsx");
  ({ strings } = await server.ssrLoadModule("/src/functions/strings.function.ts"));
});

after(async () => {
  await server?.close();
});

const render = (child) => renderToStaticMarkup(React.createElement(i18n.ConsoleI18n, null, child));

function Lines({ keys }) {
  const t = i18n.useT();
  return React.createElement(
    "ul",
    null,
    ...keys.map((k) => React.createElement("li", { key: k }, t(k))),
  );
}

/** A raw catalogue id in text: a dotted key that names a key of the catalogue. */
const consoleKeys = Object.keys(withoutParts(withoutDeferred(en)));
let shellSet;
const shellNamed = () =>
  (shellSet ??= new Set(referencedKeys(shellReach(REPO_ROOT).refs, consoleKeys)));
const inShell = (k) => shellNamed().has(k) || inShellFamilies(k);
const rawKeys = (html) =>
  [...html.replace(/<[^>]+>/g, " ").matchAll(/\b[a-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+\b/g)]
    .map((m) => m[0])
    .filter((k) => k in en);

test("components/i18n/i18n.tsx and functions/strings.function.ts import no catalogue statically", () => {
  for (const file of [
    ["components", "i18n", "i18n.tsx"],
    ["functions", "strings.function.ts"],
  ]) {
    const source = readFileSync(join(SRC, ...file), "utf8");
    assert.doesNotMatch(source, /^import\s[^;]*["']@academorix\/i18n\/locales\//m, file.join("/"));
    assert.doesNotMatch(source, /^import\s[^;]*["']virtual:console-ns\//m, file.join("/"));
  }
  assert.match(
    readFileSync(join(SRC, "functions", "strings.function.ts"), "utf8"),
    /import\("virtual:console-ns\/loaders"\)/,
  );
});

test("before the shell namespace is in, the boot splash stays up and the console does not paint", () => {
  const html = render(React.createElement("p", null, "painted"));
  assert.match(html, /class="boot-splash"/);
  assert.doesNotMatch(html, /painted/);
});

test("with only the shell namespace loaded, the shell paints in English: no raw key, no other namespace", async () => {
  await strings.ensure(["shell"], ["en"]);
  // Every key the shell's files name, as the shell would render it.
  // (help / story and the Website editor part are their own deferred chunks, not namespaces.)
  const shellKeys = [...referencedKeys(shellReach(REPO_ROOT).refs, consoleKeys)];
  assert.ok(shellKeys.length > 1000, `${shellKeys.length} shell keys`);
  assert.ok(shellKeys.every(inShell));
  const html = render(React.createElement(Lines, { keys: shellKeys }));
  assert.doesNotMatch(html, /boot-splash/);
  const items = [...html.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => m[1]);
  assert.equal(items.length, shellKeys.length);
  const blank = shellKeys.filter((k, i) => items[i] === "" && en[k] !== "");
  assert.deepEqual(blank, [], "shell keys that rendered nothing");
  assert.deepEqual(rawKeys(html), []);
  // A real shell screen: the sign-in email step.
  const { EmailStep } = await server.ssrLoadModule("/src/components/auth/sign-in/email-step.tsx");
  const noop = () => undefined;
  const step = render(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(EmailStep, {
        email: "",
        onEmail: noop,
        error: null,
        busy: null,
        inputRef: { current: null },
        onSubmit: noop,
        quick: true,
        showGoogle: true,
        showApple: true,
        onSocial: noop,
        onPasskey: noop,
        noAccount: true,
        signupClosed: false,
        uaePassUpgrade: false,
        onFind: noop,
      }),
    ),
  );
  assert.ok(step.length > 200, "the step rendered");
  assert.deepEqual(rawKeys(step), []);
  // Nothing the shell rendered asked for a route namespace (a miss would have, by now).
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(strings.loaded("en"), ["shell"]);
});

test("a route waits for its namespace: the router's lazy imports are rewritten, and resolve after it", async () => {
  const router = await server.transformRequest("/src/app/router.tsx", { ssr: true });
  // (Vite's SSR transform then renames both: `(0, __vite_ssr_import_N__.withStrings)(
  // __vite_ssr_dynamic_import__("/src/routes/athletes.tsx"), [...])`.)
  const m =
    /withStrings\)?\(\s*(?:import|__vite_ssr_dynamic_import__)\(\s*"[^"]*\/routes\/athletes(?:\.tsx)?"[^)]*\),\s*(\[[^\]]*\])\)/.exec(
      router.code,
    );
  assert.ok(m, "the athletes route's import waits for its strings");
  const namespaces = JSON.parse(m[1]);
  assert.ok(namespaces.length > 0 && !namespaces.includes("shell"));
  assert.ok(
    namespaces.every((ns) => !strings.isLoaded("en", ns)),
    "not loaded yet",
  );
  let resolved = false;
  const route = strings
    .withStrings(Promise.resolve("the route"), namespaces)
    .then((x) => ((resolved = true), x));
  assert.equal(resolved, false);
  assert.equal(await route, "the route");
  assert.ok(
    namespaces.every((ns) => strings.isLoaded("en", ns)),
    "loaded with the route",
  );
});

test("a key outside the loaded namespaces shows nothing, asks for every namespace, then shows", async () => {
  const loaded = new Set(Object.keys(strings.catalog("en")));
  const key = Object.keys(en).find(
    (k) =>
      !inShell(k) &&
      !loaded.has(k) &&
      /^console\.[a-z]+\.[A-Za-z.]+$/.test(k) &&
      !/[{}<]/.test(en[k]),
  );
  assert.ok(key, "a route key that is not loaded yet");
  const first = render(React.createElement(Lines, { keys: [key] }));
  assert.match(first, /<li><\/li>/);
  assert.doesNotMatch(first, new RegExp(key.replace(/\./g, "\\.")));
  assert.equal(strings.complete("en"), false);
  // The miss asked for everything (the effect-free render can't wait: await it here).
  await i18n.loadCatalog("en");
  assert.equal(strings.complete("en"), true);
  const afterHtml = render(React.createElement(Lines, { keys: [key, "console.no.such.key"] }));
  assert.ok(afterHtml.includes(`<li>${en[key]}</li>`), afterHtml);
  // Everything is in: a key no catalogue has shows as before (the key).
  assert.match(afterHtml, /<li>console\.no\.such\.key<\/li>/);
});

test("loadCatalog resolves to the merged catalogue; a language with no loaders resolves empty", async () => {
  const all = await i18n.loadCatalog("en");
  assert.equal(all["console.state.loading"], "Loading");
  assert.deepEqual(await i18n.loadCatalog("xx-none"), {});
});
