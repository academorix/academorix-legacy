/*
 * ACA-2645: settings follow the header scope switcher, rendered with React DOM server through Vite's
 * SSR module runner (as branding-studio-render.test.mjs):
 *
 *   1. The Academy | You toggle is the library's segmented control with two short words and their
 *      icons (never the dropdown a longer label fell back to), and the boards' footnote.
 *   2. The scope line under a settings page title names the scope the page ACTUALLY edits, as the
 *      page declares it: the academy for a framework page at "All", the organization a page saving
 *      through `useScopeKey(…, "scope")` edits at "All" (saying it is that organization's only),
 *      with "Change", the shared arrow button that opens the header's switcher (a dialog), named by
 *      the words it shows. A page that saves academy-wide says "Applies to the whole academy." and
 *      draws no line, even at "All" in a two-organization academy (r3); an undeclared page names
 *      nothing, and there is never a bare "Change".
 *   3. Per-field branch overrides (board SettingsMessages): at the academy a key a branch may hold
 *      says so; at a branch an inherited value says where it comes from with "Set own value", and a
 *      stored one says "Own value for <branch>" with "Use the academy's" ("Use the value from
 *      <branch>" at a team). No Override switch there; no promise of a level the academy lacks.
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
let SettingsScopeContext;
let SettingsPageHeader;
let SETTINGS_ITEMS;
let NotificationSettingsPage;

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
  ({ SettingsScopeContext } = await load("/src/components/dashboard/settings/scope.tsx"));
  ({ SettingsPageHeader } = await load(
    "/src/components/dashboard/settings/settings-page-header.tsx",
  ));
  ({ SETTINGS_ITEMS } = await load("/src/components/dashboard/settings/registry.ts"));
  ({ NotificationSettingsPage } = await load(
    "/src/components/dashboard/notifications/settings-page.tsx",
  ));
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

/** The demo academy at "All": two organizations; the settings scope is the first (Elite Sport). */
const twoOrganizations = () => {
  const org = (id, name, path) => ({
    id,
    kind: "organization",
    name,
    path,
    organizationId: id,
    organizationName: name,
    ancestors: [],
    branch: null,
    region: null,
  });
  const sport = org("scp_sport", "Elite Sport", "elite.sport");
  return {
    structure: undefined,
    ready: true,
    scopes: [sport, org("scp_aq", "Elite Aquatics", "elite.aquatics")],
    scope: sport,
  };
};

describe("The scope line (2)", () => {
  const changeButton = (html) =>
    html.match(
      /<span\b[^>]*data-testid="settings-scope-change"[^>]*>\s*<button\b[^>]*>[\s\S]*?<\/button>/,
    )?.[0] ?? "";

  it("a framework page at All edits the academy and says so, with Change opening the header's switcher", () => {
    const html = render(h(ScopeEditingLine, { edited: { kind: "academy" } }));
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
    assert.match(html, /data-scope-line="all"/);
    const button = changeButton(html);
    assert.ok(button, "Change is a button inside the popover's anchor");
    assert.match(button, /aria-haspopup="dialog"/);
    assert.match(
      button,
      new RegExp(`aria-label="${esc(words("console.settings.scopeLine.changeA11y"))}"`),
    );
    assert.match(button, new RegExp(`>${esc(words("console.settings.scopeLine.change"))}<`));
    // The shared arrow button: its arrow, hidden from assistive technology.
    assert.match(button, /<svg\b[^>]*aria-hidden="true"/);
    // The visible word is inside the accessible name (WCAG 2.5.3).
    assert.ok(
      en["console.settings.scopeLine.changeA11y"].startsWith(
        en["console.settings.scopeLine.change"],
      ),
    );
  });

  const onlyLine = () =>
    words("console.settings.scopeLine.editingOnly", {
      name: "Elite Sport",
      level: "organization",
      whole: en["common.academy"],
    });

  it("a coded page at All in a two-organization academy names the organization it edits, its only", () => {
    const html = render(
      h(
        SettingsScopeContext.Provider,
        { value: twoOrganizations() },
        h(ScopeEditingLine, { edited: "settings-scope" }),
      ),
    );
    assert.match(html, /data-scope-line="only"/);
    // No tenancy snapshot: the level word is the level's key.
    assert.match(
      html,
      new RegExp(
        esc(
          words("console.settings.scopeLine.editingOnly", {
            name: "Elite Sport",
            level: "organization",
            whole: en["common.academy"],
          }),
        ),
      ),
    );
    assert.doesNotMatch(
      html,
      new RegExp(esc(en["console.settings.scopeLine.everywhere"])),
      "never 'all branches' for one organization's settings",
    );
  });

  it("an academy-level page is unchanged: the whole academy, and no scope line", () => {
    const item = SETTINGS_ITEMS.find((i) => i.level === "tenant" && !i.href);
    assert.ok(item, "the registry has an academy-level page");
    const html = render(
      h(SettingsPageHeader, { title: "T", itemId: item.id }),
      `/settings/${item.id}`,
    );
    assert.match(html, new RegExp(esc(words("console.settings.header.appliesAcademy"))));
    assert.doesNotMatch(html, /data-testid="settings-scope-line"/);
  });

  it("draws nothing while the edited scope is not known yet: never a bare Change", () => {
    for (const edited of [null, "settings-scope"]) {
      // "settings-scope" outside the settings shell: no settings scope resolved, nothing to name.
      const html = render(h(ScopeEditingLine, { edited }));
      assert.doesNotMatch(html, /data-testid="settings-scope-line"/);
      assert.equal(changeButton(html), "", "no Change without a sentence");
    }
  });

  it("a page that saves at the settings scope declares it, and its header names the organization", () => {
    const html = render(
      h(
        SettingsScopeContext.Provider,
        { value: twoOrganizations() },
        h(SettingsPageHeader, { title: "T", itemId: "general", editing: "settings-scope" }),
      ),
      "/settings/general",
    );
    assert.match(html, /data-scope-line="only"/);
    assert.match(html, new RegExp(esc(onlyLine())));
  });

  it("an academy-wide scope-level page at All (two organizations) says the whole academy, no line", () => {
    // Messages (`/settings/notifications`) saves `PATCH /notifications/admin/settings`: the academy's
    // defaults, whatever the header shows. The settings scope is Elite Sport, one of two.
    const item = SETTINGS_ITEMS.find((i) => i.id === "notifications");
    assert.equal(item?.level, "scope", "a scope-level registry item");
    const html = render(
      h(SettingsScopeContext.Provider, { value: twoOrganizations() }, h(NotificationSettingsPage)),
      "/settings/notifications",
    );
    assert.match(html, /data-testid="settings-applies-to"/);
    assert.match(html, new RegExp(esc(words("console.settings.header.appliesAcademy"))));
    assert.doesNotMatch(html, /data-testid="settings-scope-line"/);
    assert.doesNotMatch(html, new RegExp(esc(onlyLine())), "never 'this organisation only'");
    assert.doesNotMatch(html, /Elite Sport/);
    assert.equal(changeButton(html), "", "no Change: the header's scope does not change it");
  });

  it("a scope-level page that declares nothing names nothing (the guard test refuses it)", () => {
    const html = render(
      h(
        SettingsScopeContext.Provider,
        { value: twoOrganizations() },
        h(SettingsPageHeader, { title: "T", itemId: "policies" }),
      ),
      "/settings/policies",
    );
    assert.doesNotMatch(html, /data-testid="settings-scope-line"/);
    assert.doesNotMatch(html, /Elite Sport/);
    assert.equal(changeButton(html), "");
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
  const field = (scope, e, offered = scopes) =>
    render(
      h(SettingField, {
        meta: (meta ??= pick()),
        entry: e,
        scope,
        scopes: offered,
        sourceLabel: (source) => (source === "tenant" ? "Elite Sport" : "Marina"),
      }),
    );

  it("has a console switch key a branch may hold to draw", () => {
    assert.ok(pick(), "SETTINGS_FORM has a public console switch at the academy and the node");
  });

  it("at the academy: the key says each node of the level below can have its own", () => {
    const html = field("tenant", entry());
    assert.match(html, /data-inherit="academyMayDiffer"/);
    // No tenancy snapshot: the level word is the level's key, here the offered node's ("branch").
    assert.match(
      html,
      new RegExp(esc(words("settings.fw.inherit.academyMayDiffer", { level: "branch" }))),
    );
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.inherit.setOwn"))));
  });

  it("at the academy with no level below it: no promise of one", () => {
    const html = field("tenant", entry(), scopes.slice(0, 1));
    assert.doesNotMatch(html, /data-inherit=/);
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

  it("at a team, stored: the action names the branch it goes back to, not the academy", () => {
    const team = {
      kind: "node",
      selector: "node:scp_u12",
      id: "scp_u12",
      name: "U12",
      type: "team",
      path: "root.marina.u12",
      depth: 2,
      canEdit: true,
    };
    const html = field(
      "node:scp_u12",
      entry({ overridden: true, source: "node", sourceRef: "scp_u12", value: false }),
      [...scopes, team],
    );
    assert.match(html, new RegExp(esc(words("settings.fw.inherit.own", { name: "U12" }))));
    assert.match(
      html,
      new RegExp(`>${esc(words("settings.fw.inherit.useParent", { name: "Marina" }))}<`),
    );
    assert.doesNotMatch(html, new RegExp(esc(words("settings.fw.inherit.useAcademy"))));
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
