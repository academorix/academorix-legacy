/*
 * Owner test round, 27 Nov 2026 (ui.md 5e Overlays, "The page behind an overlay does not move"):
 *
 *   4. The settings window opens over the CURRENT page. Its first open drew a route skeleton behind
 *      the dialog while the window's code loaded; now the page behind is drawn as it was while the
 *      code loads, and the code is fetched at idle and on intent.
 *   5. The page behind the dialog narrowed: the backdrop drew its own frame (max-w-7xl, its own
 *      padding) instead of the shell's page frame. Now the shell draws one frame for every page,
 *      from the page's chrome only, and the backdrop draws no box; the document reserves the
 *      scrollbar's gutter, so the dialog's scroll lock never shifts the page.
 *
 * Rendered with React DOM server through Vite's SSR module runner (as home-children-render.test.mjs).
 * A browser look is the owner's / Qossai's staging pass.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const read = (p) => readFileSync(join(SRC, p), "utf8");

let server;
let React;
let renderToStaticMarkup;
let SettingsBackdropFrame;
let pageFrameClass;
let PAGE_FRAME;
let CANVAS_FRAME;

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
      dedupe: ["react", "react-dom"],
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
  ({ SettingsBackdropFrame } = await load("/src/components/platform/settings-window/backdrop.tsx"));
  ({ pageFrameClass, PAGE_FRAME, CANVAS_FRAME } = await load(
    "/src/components/platform/shell/page-frame.ts",
  ));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);
const page = () => h("section", { "data-testid": "the-page" }, "Calendar");
/** The shell's page frame around a child, as console-shell-v2 draws it. */
const frame = (chrome, child) =>
  h(
    "div",
    {
      className: pageFrameClass({ canvas: chrome === "canvas", hideCanvasHeader: false }),
      "data-testid": "page-frame",
    },
    child,
  );
const frameClassOf = (html) =>
  /data-testid="page-frame"/.test(html) && html.match(/class="([^"]*)"/)?.[1];

describe("the page behind the settings window keeps its frame (item 5)", () => {
  it("the frame is the same with the dialog open as without it, for a page and a canvas", () => {
    for (const chrome of ["page", "canvas"]) {
      const closed = renderToStaticMarkup(frame(chrome, page()));
      const open = renderToStaticMarkup(frame(chrome, h(SettingsBackdropFrame, null, page())));
      assert.equal(frameClassOf(open), frameClassOf(closed), chrome);
      assert.equal(frameClassOf(closed), chrome === "canvas" ? CANVAS_FRAME : PAGE_FRAME);
    }
  });

  it("the backdrop draws no box: no width, centring or padding of its own; inert and hidden", () => {
    const html = renderToStaticMarkup(h(SettingsBackdropFrame, null, page()));
    const tag = html.slice(0, html.indexOf(">") + 1);
    assert.match(tag, /class="contents"/);
    assert.match(tag, /aria-hidden="true"/);
    assert.match(tag, /\binert=""/);
    assert.doesNotMatch(tag, /\b(max-w-|mx-auto|w-full|px-|py-|p-)/);
    assert.match(html, /data-testid="the-page"/);
  });

  it("the frame depends on the page's chrome only, never on the address", () => {
    assert.equal(pageFrameClass.length, 1);
    const shell = read("components/platform/shell/console-shell-v2.tsx");
    assert.doesNotMatch(shell, /inSettings|startsWith\("\/settings/);
    assert.equal(shell.match(/pageFrameClass\(/g)?.length, 1);
    assert.match(shell, /const canvas = layout\.chrome === "canvas";/);
    const window = read("components/platform/settings-window/settings-window.tsx");
    assert.doesNotMatch(window, /max-w-7xl/);
    assert.match(window, /const Backdrop = SettingsBackdropFrame;/);
  });

  it("the document reserves the scrollbar's gutter, so the scroll lock never shifts the page", () => {
    const css = read("styles/styles.css");
    assert.match(css, /html \{\s*scrollbar-gutter: stable;\s*\}/);
  });
});

describe("the settings window opens over the current page (item 4)", () => {
  const router = read("app/router.tsx");

  it("while the window's code loads, the page behind is drawn, never a route skeleton", () => {
    const route = router.slice(
      router.indexOf("function SettingsWindowRoute()"),
      router.indexOf("/** /settings/*: the window under the new shell"),
    );
    assert.match(route, /fallback=\{\s*<SettingsBackdropFrame>\s*<SettingsBackdrop \/>/);
    assert.doesNotMatch(route, /PageSkeleton/);
  });

  it("the window's code is fetched early: on intent through the route, and at idle", () => {
    assert.match(
      router,
      /const SettingsFrame: Preloadable = Object\.assign\([\s\S]*?\{ preload: settingsWindow \}/,
    );
    assert.match(
      router,
      /const ByShell: Preloadable = Object\.assign\([\s\S]*?\{ preload: settingsWindow \}/,
    );
    const main = read("main.tsx");
    assert.match(main, /idle\(\(\) => \{[\s\S]*?prefetchRoute\("\/settings"\);/);
  });
});
