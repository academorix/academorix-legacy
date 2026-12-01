/*
 * Every language catalogue loads on demand, English included (bundle budget, 27 Nov 2026;
 * packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs checks the built chunks). This checks the provider side:
 * `ConsoleI18n` keeps the page's boot splash up until English is in, then paints the console in
 * English; `loadCatalog` fetches a language once; and lib/i18n.tsx imports no catalogue statically
 * (a static import would put it back in the first load). React DOM server through Vite's SSR module
 * runner, as in onboarding-no-tenant.test.mjs; no effect runs there, so loading is explicit.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");

let server;
let React;
let renderToStaticMarkup;
let i18n;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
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
});

after(async () => {
  await server?.close();
});

function Label() {
  return React.createElement("p", null, i18n.useT()("console.state.loading"));
}

const render = () =>
  renderToStaticMarkup(React.createElement(i18n.ConsoleI18n, null, React.createElement(Label)));

test("lib/i18n.tsx imports no language catalogue statically (each loads on demand)", () => {
  const source = readFileSync(join(SRC, "components", "i18n", "i18n.tsx"), "utf8");
  assert.doesNotMatch(source, /^import\s[^;]*["']@academorix\/i18n\/locales\//m);
  assert.match(source, /en: \(\) => import\("@academorix\/i18n\/locales\/en\.json"\)/);
});

test("before English is in, the boot splash stays up and the console does not paint", () => {
  const html = render();
  assert.match(html, /class="boot-splash"/);
  assert.doesNotMatch(html, /<p>/);
});

test("once English is in, the console paints in English; a language is fetched once", async () => {
  const first = i18n.loadCatalog("en");
  assert.equal(i18n.loadCatalog("en"), first);
  const en = await first;
  assert.equal(en["console.state.loading"], "Loading");
  const html = render();
  assert.doesNotMatch(html, /boot-splash/);
  assert.match(html, /<p>Loading<\/p>/);
});

test("a language with no loader resolves to an empty catalogue (the fallbacks show)", async () => {
  assert.deepEqual(await i18n.loadCatalog("xx-none"), {});
});
