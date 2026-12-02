/*
 * ACA-2835: the web console's first-open welcome, rendered (React DOM server through Vite's SSR
 * module runner, as in assistant-docked-render.test.mjs). A screen reader meets a modal dialog
 * named "Welcome to Academorix" whose first control is Skip; the opening's picture is hidden from
 * it.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { createServer, defaultServerConditions } from "vite";

import { testStrings } from "../strings-plugin.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = fileURLToPath(new URL("../../src", import.meta.url));

let server;
let React;
let renderToStaticMarkup;
let ConsoleI18n;
let i18n;
let WebWelcome;

before(async () => {
  server = await createServer({
    plugins: [testStrings()],
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
    },
    ssr: {
      noExternal: [/^@academorix\//],
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        externalConditions: ["academorix-source"],
      },
    },
  });
  const load = (id) => server.ssrLoadModule(id);
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  i18n = await load("/src/components/i18n/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  await i18n.loadCatalog("en");
  ({ default: WebWelcome } = await load("/src/components/onboarding/web-welcome.tsx"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);
const render = (touch) =>
  renderToStaticMarkup(h(ConsoleI18n, null, h(WebWelcome, { onDone: () => undefined, touch })));

test("a named modal dialog whose first control is Skip", () => {
  const html = render();
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-labelledby="web-welcome-title"/);
  assert.match(html, /id="web-welcome-title"[^>]*>Welcome to Academorix</);
  const button = html.indexOf("<button");
  assert.ok(button > 0, "Skip is a real button");
  assert.match(html.slice(button), /^<button[^>]*>Skip<\/button>/);
  // Nothing focusable before it, and the picture is out of the accessibility tree.
  assert.equal(html.slice(0, button).match(/<(a|button|input|select|textarea)\b/g), null);
  assert.match(html, /aria-hidden="true" class="relative grid size-72/);
  assert.match(html, /Press any key to skip/);
});

test("the hint taps on a touch screen and presses a key elsewhere", () => {
  assert.match(render(true), /Tap to skip/);
  assert.doesNotMatch(render(true), /Press any key to skip/);
  assert.match(render(false), /Press any key to skip/);
  assert.doesNotMatch(render(false), /Tap to skip/);
  // Without a screen to ask (the server render), it is the keyboard's hint.
  assert.match(render(undefined), /Press any key to skip/);
});
