#!/usr/bin/env node
/*
 * Coach Studio on the approved canvas (StudioMap2, CoachStudioMap; ui.md "Coach Studio on the
 * approved canvas"): the Studio sections and their addresses, which section an address belongs
 * to, the access answer read from the server's refusal (never a role name), and the hub frame
 * rendered with React DOM server through Vite's SSR module runner: the section tabs as links with
 * the current one selected, and the viewer's no-access state naming who can give access.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

import {
  STUDIO_EDITOR_KINDS,
  STUDIO_SECTIONS,
  studioAccessOf,
  studioSectionHref,
  studioSectionOf,
} from "../src/components/studio/studio-sections.ts";
import { openThreadCount } from "../src/components/studio/board-operations.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");
const read = (p) => readFileSync(join(SRC, p), "utf8");

test("the Studio sections, in the canvas order, each with its own address", () => {
  assert.deepEqual(
    [...STUDIO_SECTIONS],
    ["home", "drills", "curricula", "season", "formations", "eventMap"],
  );
  assert.deepEqual(
    STUDIO_SECTIONS.map((s) => studioSectionHref(s)),
    [
      "/studio",
      "/studio/drills",
      "/studio/curricula",
      "/studio/season",
      "/studio/formations",
      "/studio/event-map",
    ],
  );
  // The season plan is per team once one is known; the id is in the path, encoded.
  assert.equal(studioSectionHref("season", "tea_1"), "/studio/season/tea_1");
  assert.equal(studioSectionHref("drills", "tea_1"), "/studio/drills");
});

test("an address belongs to one section; the editors belong to Studio home", () => {
  assert.equal(studioSectionOf("/studio"), "home");
  assert.equal(studioSectionOf("/studio/"), "home");
  assert.equal(studioSectionOf("/studio/drills"), "drills");
  assert.equal(studioSectionOf("/studio/curricula"), "curricula");
  assert.equal(studioSectionOf("/studio/season"), "season");
  assert.equal(studioSectionOf("/studio/season/tea_1"), "season");
  assert.equal(studioSectionOf("/studio/formations"), "formations");
  assert.equal(studioSectionOf("/studio/event-map"), "eventMap");
  for (const k of STUDIO_EDITOR_KINDS) assert.equal(studioSectionOf(`/studio/${k}/x_1`), "home");
  assert.equal(studioSectionOf("/development/drills"), null);
  assert.equal(studioSectionOf("/studio-other"), null);
});

test("access comes from the server's refusal of the teams read, never a role", () => {
  const permission = (e) => e?.code === "permission_denied";
  assert.equal(studioAccessOf({ isLoading: true, error: null }, permission), "loading");
  assert.equal(studioAccessOf({ isLoading: false, error: null }, permission), "allowed");
  assert.equal(
    studioAccessOf({ isLoading: false, error: { code: "permission_denied" } }, permission),
    "denied",
  );
  assert.equal(
    studioAccessOf({ isLoading: false, error: { code: "unavailable" } }, permission),
    "failed",
  );
  const page = read("components/studio/studio-page.tsx");
  assert.doesNotMatch(page, /consoleRole|role ===|"viewer"/, "no role name decides access");
});

test("every hub page uses the one frame; the hand-made pill nav is gone", () => {
  for (const f of [
    "studio-home.tsx",
    "drill-library.tsx",
    "curricula.tsx",
    "season-plan.tsx",
    "formations-page.tsx",
    "event-map.tsx",
  ]) {
    const src = read(`components/studio/${f}`);
    assert.match(src, /<StudioPage\b/, `${f} renders StudioPage`);
    assert.doesNotMatch(src, /StudioNav|<PageHeader\b/, `${f} has no second header or pill nav`);
  }
  assert.doesNotMatch(read("components/studio/studio-kit.tsx"), /export function StudioNav/);
});

test("the editors are child routes of /studio, opened in the focus modal behind the flag", () => {
  const router = read("app/router.tsx");
  const studio = router.slice(
    router.indexOf('path: "studio",'),
    router.indexOf('path: "studio/drills"'),
  );
  for (const [path, kind] of [
    ["boards/:id", "boards"],
    ["plans/:id", "plans"],
    ["lineups/:id", "lineups"],
  ]) {
    assert.match(studio, new RegExp(`path: "${path.replace("/", "\\/")}"`), `${path} is a child`);
    assert.match(studio, new RegExp(`<StudioEditorFrame kind="${kind}">`));
  }
  const page = read("components/studio/studio-page.tsx");
  assert.match(page, /const v2 = useFlag\("studio\.layout\.v2"\);\n\s+if \(!v2\) return children;/);
  // Escape belongs to the editor; Close and Back leave through the router (the editor asks first).
  assert.match(page, /<Modal\.Backdrop isKeyboardDismissDisabled isOpen isDismissable=\{false\}>/);
  assert.match(page, /navigate\("\/studio"\)/);
  // Flag off: Studio home steps aside so the old full-page editor renders alone.
  assert.match(read("components/studio/studio-home.tsx"), /if \(editorOpen && !v2\) return null;/);
});

test("the Comments tab counts open threads once: top-level, not deleted, not resolved", () => {
  const c = (id, extra = {}) => ({
    id,
    deleted: false,
    parentId: null,
    resolvedAt: null,
    ...extra,
  });
  const pages = [
    { pinned: [c("a")], comments: [c("a"), c("b"), c("r", { parentId: "a" })] },
    { pinned: [], comments: [c("d", { deleted: true }), c("e", { resolvedAt: "2026-11-28" })] },
  ];
  assert.equal(openThreadCount(pages), 2);
  assert.equal(openThreadCount([]), 0);
});

test("the board header on the canvas: Present, the More menu, Focus, offline and a reader's rail", () => {
  const editor = read("components/studio/board-editor.tsx");
  assert.match(editor, /aria-keyshortcuts="Shift\+P"/);
  assert.match(editor, /present=\{presentButton\}/);
  for (const id of ["duplicate", "focus", "shortcuts", "archive"])
    assert.match(editor, new RegExp(`<Dropdown\\.Item[^>]*id="${id}"`), `More has ${id}`);
  // Archive is last and only for an editor; Duplicate only for an editor.
  const more = editor.slice(
    editor.indexOf("const moreMenu = ("),
    editor.indexOf("const presentButton"),
  );
  assert.ok(more.indexOf('id="archive"') > more.indexOf('id="shortcuts"'), "Archive comes last");
  assert.match(more, /\{!readOnly \? \(\s*<Dropdown\.Item\s+className="text-danger"/);
  assert.match(editor, /archiveItem\.mutateAsync\(\{ kind: "board", id: board\.id \}\)/);
  // Focus hides the side panel; F and Shift+P are single-key shortcuts like the others.
  assert.match(editor, /focus=\{mode === "focus"\}/);
  assert.match(editor, /if \(v2 && e\.shiftKey && k === "p"\)/);
  // Offline: the chip counts changes made since the drop; the notice names the time.
  assert.match(editor, /console\.studio\.v2\.offlineChanges/);
  assert.match(
    editor,
    /offlineChanges = offline \? Math\.max\(0, history\.revision - offline\.revision\) : 0/,
  );
  // A reader's rail is cut down to Select and Pan.
  assert.match(
    editor,
    /groups=\{readOnly \? railGroupsV2\.filter\(\(g\) => g\.id === "select"\) : railGroupsV2\}/,
  );
  // The comments count on the side panel tab.
  assert.match(editor, /panelCounts=\{\{ comments: openThreadCount\(/);
});

test("zoom is one HeroUI ButtonGroup: out, the percentage that fits, in, Fit", () => {
  const overlay = read("components/studio/v2/board-overlay.tsx");
  assert.match(overlay, /<ButtonGroup\b/);
  const order = ["zoomOut", "zoomFitPercent", "zoomIn", "console.studio.board.fit"].map((k) =>
    overlay.indexOf(k),
  );
  assert.ok(
    order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])),
    "in canvas order",
  );
});

test("the frame: mode tabs are HeroUI Tabs links, the panel is a resizable split, focus hides it", () => {
  const shell = read("components/studio/v2/studio-shell-v2.tsx");
  assert.match(shell, /<PageTabs<V2Mode>/);
  assert.doesNotMatch(shell, /<ul\b/, "no hand-made pill list");
  assert.match(shell, /<Resizable autoSaveId="academorix\.studio\.panel"/);
  assert.match(shell, /const tabs = focus\s*\?\s*\[\]/);
});

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let ConsoleI18n;
let StudioSectionTabs;
let StudioNoAccess;
let StudioModeTabs;

describe("the hub frame, server-rendered", () => {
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
    ({ QueryClient, QueryClientProvider } = await import("@tanstack/react-query"));
    ({ MemoryRouter } = await import("react-router"));
    ({ ApiProvider } = await load("@academorix/api/react"));
    const i18n = await load("/src/lib/i18n.tsx");
    ConsoleI18n = i18n.ConsoleI18n;
    // The catalogues load on demand; English first, as the console does before it paints.
    await i18n.loadCatalog("en");
    ({ StudioSectionTabs, StudioNoAccess } = await load("/src/components/studio/studio-page.tsx"));
    ({ StudioModeTabs } = await load("/src/components/studio/v2/studio-shell-v2.tsx"));
  });

  after(async () => {
    await server?.close();
  });

  const h = (...a) => React.createElement(...a);
  const render = (node, path = "/studio") => {
    const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return renderToStaticMarkup(
      h(
        QueryClientProvider,
        { client: qc },
        h(
          ApiProvider,
          { client },
          h(ConsoleI18n, null, h(MemoryRouter, { initialEntries: [path] }, node)),
        ),
      ),
    ).replace(/<template[\s\S]*?<\/template>/g, "");
  };
  const tabs = (html) =>
    [...html.matchAll(/<[a-z]+\b[^>]*role="tab"[^>]*>([\s\S]*?)<\/[a-z]+>/g)].map((m) => ({
      tag: m[0],
      text: m[1].replace(/<[^>]*>/g, "").trim(),
    }));

  it("draws the six section tabs in order, the current one selected", () => {
    const html = render(h(StudioSectionTabs, {}), "/studio/drills");
    const list = tabs(html);
    assert.deepEqual(
      list.map((t) => t.text),
      ["Boards and plans", "Drill library", "Curricula", "Season plan", "Formations", "Event maps"],
    );
    const selected = list.filter((t) => /aria-selected="true"/.test(t.tag));
    assert.equal(selected.length, 1);
    assert.equal(selected[0].text, "Drill library");
    const tablist = html.match(/<[a-z]+\b[^>]*role="tablist"[^>]*>/)?.[0] ?? "";
    assert.match(tablist, /aria-label="Coach Studio"/);
  });

  it("marks Season plan current on a team's season plan, and home under an editor", () => {
    const season = tabs(render(h(StudioSectionTabs, {}), "/studio/season/tea_1"));
    assert.equal(season.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Season plan");
    const editor = tabs(render(h(StudioSectionTabs, {}), "/studio/boards/brd_1"));
    assert.equal(editor.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Boards and plans");
  });

  it("tells a viewer who can give access, by the academy's name, never an empty list", () => {
    const html = render(h(StudioNoAccess, { academy: "Elite Sports Academy" }));
    assert.match(html, /data-testid="studio-no-access"/);
    assert.match(html, /Coach Studio is for coaches and academy staff/);
    assert.match(html, /Ask an owner or admin of Elite Sports Academy for Studio access\./);
    const plain = render(h(StudioNoAccess, { academy: null }));
    assert.match(plain, /Ask an owner or admin of your academy for Studio access\./);
  });
  it("draws the mode tabs as tabs, the current mode selected, a mode without a link left out", () => {
    const html = render(
      h(StudioModeTabs, {
        activeMode: "board",
        modeLinks: { plan: "/studio#plans", replay: "/studio/event-map" },
      }),
      "/studio/boards/brd_1",
    );
    const list = tabs(html);
    assert.deepEqual(
      list.map((t) => t.text),
      ["Board", "Plan", "Replay"],
    );
    assert.equal(list.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Board");
  });
});
