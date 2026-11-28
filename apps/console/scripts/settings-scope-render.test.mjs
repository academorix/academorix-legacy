/*
 * ACA-2645: settings follow the header scope switcher, rendered with React DOM server through Vite's
 * SSR module runner (as branding-studio-render.test.mjs):
 *
 *   1. The Academy | You toggle is the library's segmented control with two short words and their
 *      icons (never the dropdown a longer label fell back to), and the boards' footnote.
 *   2. The scope line under a settings page title: "Editing <academy> · …" with "Change", a button
 *      that opens the header's switcher (a dialog), named by the words it shows.
 *   3. Per-field branch overrides (board SettingsMessages): at the academy a key a branch may hold
 *      says so; at a branch an inherited value says where it comes from with "Set own value", and a
 *      stored one says "Own value for <branch>" with "Use the academy's". No Override switch there.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let createMemoryRouter;
let RouterProvider;
let ApiProvider;
let ConsoleI18n;
let ThemeProvider;
let TenantProvider;
let ACADEMORIX_SCOPE_TYPES;
let en;
let SETTINGS_FORM;
let SettingField;
let WindowSwitch;
let WindowSwitchNote;
let ScopeEditingLine;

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
  ({ createMemoryRouter, RouterProvider } = await import("react-router"));
  ({ ApiProvider } = await load("@academorix/api/react"));
  const i18n = await load("/src/lib/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  // Server rendering runs no effects: the English catalogue is fetched first, as the console does.
  en = await i18n.loadCatalog("en");
  ({ ThemeProvider } = await load("/src/lib/theme.tsx"));
  ({ TenantProvider } = await load("@academorix/tenancy"));
  ({ ACADEMORIX_SCOPE_TYPES } = await load("@academorix/domain"));
  ({ SETTINGS_FORM } = await load("@academorix/api"));
  ({ SettingField } = await load("/src/components/dashboard/settings/framework/setting-field.tsx"));
  ({ WindowSwitch, WindowSwitchNote } = await load(
    "/src/components/platform/settings-window/window-switch.tsx",
  ));
  ({ ScopeEditingLine } = await load("/src/components/dashboard/settings/scope-line.tsx"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

function render(element, path = "/settings/payments") {
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    h(
      QueryClientProvider,
      { client: qc },
      h(
        ApiProvider,
        { client },
        h(
          ConsoleI18n,
          null,
          h(
            ThemeProvider,
            { defaultTheme: "light" },
            h(
              TenantProvider,
              { scopeTypes: ACADEMORIX_SCOPE_TYPES, snapshot: undefined },
              // A data router, as the console's: the save bar guards leaving with `useBlocker`.
              h(RouterProvider, {
                router: createMemoryRouter([{ path: "*", element }], { initialEntries: [path] }),
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

const words = (key, values = {}) => {
  let v = en[key];
  assert.ok(v, `the catalogue has ${key}`);
  for (const [k, x] of Object.entries(values)) v = v.replaceAll(`{${k}}`, x);
  return v.replaceAll("'", "&#x27;");
};
/** The chosen segment items, whole (opening tag to its close). */
const chosenItems = (html) =>
  [...html.matchAll(/<button\b[^>]*aria-checked="true"[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("Academy | You (1)", () => {
  it("is one segmented control with the two short words, never a dropdown", () => {
    const html = render(h(WindowSwitch, { value: "academy", onChange: () => undefined }));
    assert.doesNotMatch(html, /role="combobox"/, "never the picker a longer label fell back to");
    assert.match(html, new RegExp(`aria-label="${esc(words("settingsWindow.switch.label"))}"`));
    assert.match(html, new RegExp(`>${esc(words("settingsWindow.switch.academyShort"))}<`));
    assert.match(html, new RegExp(`>${esc(words("settingsWindow.switch.youShort"))}<`));
    assert.equal(html.match(/<svg\b/g)?.length, 2, "each word with its icon");
    // A radio group of two: exactly one chosen, and it is Academy.
    assert.equal(html.match(/role="radio"/g)?.length, 2);
    const chosen = chosenItems(html);
    assert.equal(chosen.length, 1);
    assert.match(chosen[0], new RegExp(`>${esc(words("settingsWindow.switch.academyShort"))}<`));
  });

  it("chooses You when the window shows the member's own settings", () => {
    const html = render(h(WindowSwitch, { value: "you", onChange: () => undefined }));
    const chosen = chosenItems(html);
    assert.equal(chosen.length, 1);
    assert.match(chosen[0], new RegExp(`>${esc(words("settingsWindow.switch.youShort"))}<`));
  });

  it("keeps the boards' footnote", () => {
    const html = render(h(WindowSwitchNote));
    assert.match(html, /Owners and admins only\. Other roles see/);
  });
});

describe("The scope line (2)", () => {
  it("says what the page edits, with Change opening the header's switcher", () => {
    const html = render(h(ScopeEditingLine));
    // No tenancy snapshot here: the academy's generic name and the fallback for "all branches".
    assert.match(
      html,
      new RegExp(
        esc(
          words("console.settings.scopeLine.editingAll", {
            academy: en["common.academy"],
            all: en["console.settings.scopeLine.everywhere"],
          }),
        ),
      ),
    );
    const button =
      html.match(
        /<button\b[^>]*data-testid="settings-scope-change"[^>]*>[\s\S]*?<\/button>/,
      )?.[0] ?? "";
    assert.match(button, /aria-haspopup="dialog"/);
    assert.match(
      button,
      new RegExp(`aria-label="${esc(words("console.settings.scopeLine.changeA11y"))}"`),
    );
    assert.match(button, new RegExp(`>${esc(words("console.settings.scopeLine.change"))}<`));
    // The visible word is inside the accessible name (WCAG 2.5.3).
    assert.ok(
      en["console.settings.scopeLine.changeA11y"].startsWith(
        en["console.settings.scopeLine.change"],
      ),
    );
  });
});

describe("Per-field branch overrides (3)", () => {
  // Read once the module runner has loaded the Form Metadata (describe bodies run before `before`).
  let meta;
  const pick = () =>
    Object.values(SETTINGS_FORM).find(
      (m) =>
        m.control === "switch" &&
        m.surfaces.includes("console") &&
        m.scopes.includes("tenant") &&
        m.scopes.includes("node") &&
        m.sensitivity === "public" &&
        !m.customPage &&
        !m.operatorOnly,
    );
  const scopes = [
    {
      kind: "tenant",
      selector: "tenant",
      id: null,
      name: null,
      type: null,
      path: null,
      depth: 0,
      canEdit: true,
    },
    {
      kind: "node",
      selector: "node:scp_marina",
      id: "scp_marina",
      name: "Marina",
      type: "branch",
      path: "root.marina",
      depth: 1,
      canEdit: true,
    },
  ];
  const entry = (over = {}) => ({
    key: (meta ??= pick()).key,
    value: true,
    source: "tenant",
    sourceRef: null,
    locked: null,
    clamped: false,
    planBlocked: false,
    planGate: null,
    editable: true,
    overridden: false,
    enforced: false,
    inherited: true,
    rowVersion: 0,
    secret: null,
    redacted: false,
    ...over,
  });
  const field = (scope, e) =>
    render(
      h(SettingField, {
        meta: (meta ??= pick()),
        entry: e,
        scope,
        scopes,
        sourceLabel: (source) => (source === "tenant" ? "Elite Sport" : "Marina"),
      }),
    );

  it("has a console switch key a branch may hold to draw", () => {
    assert.ok(pick(), "SETTINGS_FORM has a public console switch at the academy and the node");
  });

  it("at the academy: the key says a branch can have its own", () => {
    const html = field("tenant", entry());
    assert.match(html, /data-inherit="academyMayDiffer"/);
    // No tenancy snapshot: the level word is the level's key, "branch".
    assert.match(
      html,
      new RegExp(esc(words("settings.fw.inherit.academyMayDiffer", { level: "branch" }))),
    );
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.inherit.setOwn"))));
  });

  it("at a branch, inherited: From <academy>, the control held, Set own value; no Override switch", () => {
    const html = field("node:scp_marina", entry());
    assert.match(html, /data-inherit="inherited"/);
    assert.match(
      html,
      new RegExp(esc(words("settings.fw.inherit.from", { source: "Elite Sport" }))),
    );
    assert.match(html, /<fieldset[^>]*disabled/, "the control is held until Set own value");
    assert.match(html, new RegExp(`>${esc(words("settings.fw.inherit.setOwn"))}<`));
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.overrideDefault"))));
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.reset"))));
  });

  it("at a branch, stored: Own value for <branch> with Use the academy's (and no second reset)", () => {
    const html = field(
      "node:scp_marina",
      entry({ overridden: true, source: "node", sourceRef: "scp_marina", value: false }),
    );
    assert.match(html, /data-inherit="own"/);
    assert.doesNotMatch(html, /<fieldset[^>]*disabled/, "its own value is editable");
    assert.match(html, new RegExp(esc(words("settings.fw.inherit.own", { name: "Marina" }))));
    assert.match(html, new RegExp(`>${esc(words("settings.fw.inherit.useAcademy"))}<`));
    assert.doesNotMatch(html, new RegExp(`>${esc(words("settings.fw.reset"))}<`));
  });

  it("a locked value offers no action", () => {
    const html = field(
      "node:scp_marina",
      entry({ editable: false, locked: { scope: "tenant", ref: null } }),
    );
    assert.match(html, /data-inherit="inherited"/);
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.inherit.setOwn"))));
  });
});
