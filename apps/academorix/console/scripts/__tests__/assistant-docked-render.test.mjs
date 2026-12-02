/*
 * ACA-2436 (follow-up from the train 2 light review): the docked Sidekick panel (`AssistantDocked`,
 * the shell's panel slot) shows the settings gear, which opens a stacked drawer through
 * `useStackedOverlay`. Before 5ffb687dfb the panel was not inside any overlay host and the hook
 * threw, so the slot crashed as soon as the server turned the gear on. This renders the docked panel
 * with the gear on (React DOM server through Vite's SSR module runner, as in
 * onboarding-no-tenant.test.mjs) and checks that it renders and shows the gear.
 *
 * HeroUI Pro is stubbed (a licensed package that is not installed everywhere these tests run).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

import { testStrings } from "../strings-plugin.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const PRO = /^@heroui-pro\//;
const PRO_PREFIX = "\0pro-stub:";

/** Every name the console imports from a Pro entry point, so the stub can export each. */
function proNames(spec) {
  const names = new Set();
  const files = readdirSync(SRC, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules"));
  const quoted = spec.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const named = new RegExp(
    `import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s*from\\s*["']${quoted}["']`,
    "g",
  );
  for (const f of files) {
    const text = readFileSync(join(SRC, f), "utf8");
    if (!text.includes(spec)) continue;
    for (const m of text.matchAll(named))
      for (const part of m[1].split(",")) {
        const name = part
          .replace(/^\s*type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
      }
  }
  return [...names];
}

function proStub() {
  return {
    name: "aca-2436-pro-stub",
    enforce: "pre",
    resolveId(id) {
      return PRO.test(id) ? PRO_PREFIX + id : undefined;
    },
    load(id) {
      if (!id.startsWith(PRO_PREFIX)) return undefined;
      const spec = id.slice(PRO_PREFIX.length);
      const lines = [
        "const part = new Proxy(function ProStub(p) { return p?.children ?? null; }, {",
        "  get(t, k) { return k in t ? t[k] : typeof k === 'string' && /^[A-Z]/.test(k) ? part : undefined; },",
        "});",
        "export default part;",
      ];
      for (const n of proNames(spec))
        lines.push(
          /^use[A-Z]/.test(n)
            ? `export function ${n}() { return {}; }`
            : `export const ${n} = part;`,
        );
      return lines.join("\n");
    },
  };
}

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let assistantKeys;
let ConsoleI18n;
let AssistantProvider;
let AssistantDocked;
let AssistantPill;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    plugins: [testStrings(), proStub()],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: { "@": SRC },
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
    },
    ssr: {
      // Pro sub-path entries go through the stub too, not Node.
      noExternal: [/^@academorix\//, PRO],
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
  ({ ApiProvider, assistantKeys } = await load("@academorix/api/react"));
  const i18n = await load("/src/components/i18n/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  // English loads on demand (bundle budget): fetched here, so the provider paints at once.
  await i18n.loadCatalog("en");
  ({ AssistantProvider } = await load("/src/components/dashboard/assistant/assistant-context.tsx"));
  ({ AssistantDocked } = await load("/src/components/dashboard/assistant/assistant-panel.tsx"));
  ({ AssistantPill } = await load("/src/components/dashboard/assistant/assistant-pill.tsx"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

function render(el, qc, url = "/") {
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return renderToStaticMarkup(
    h(
      MemoryRouter,
      { initialEntries: [url] },
      h(
        QueryClientProvider,
        { client: qc },
        h(ApiProvider, { client }, h(ConsoleI18n, null, h(AssistantProvider, null, el))),
      ),
    ),
  );
}

test("the docked panel renders with the settings gear on (the 5ffb687dfb crash)", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The server turns the gear on; it does not enforce a first-open choice, so no consent gate.
  qc.setQueryData(assistantKeys.availability, {
    available: true,
    features: { settings: true, permissions: false },
  });
  let html = "";
  assert.doesNotThrow(() => {
    html = render(h(AssistantDocked), qc);
  });
  assert.match(html, /data-testid="assistant-docked"/);
  assert.match(html, /aria-label="Sidekick settings"/);
});

test("with a route drawer's layer in the address, the docked panel still renders", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(assistantKeys.availability, {
    available: true,
    features: { settings: true, permissions: false },
  });
  let html = "";
  assert.doesNotThrow(() => {
    html = render(h(AssistantDocked), qc, "/people?layer=guardian");
  });
  assert.match(html, /aria-label="Sidekick settings"/);
});

test("the docked host keeps its layers out of the URL (ACA-2436)", () => {
  const panel = readFileSync(
    join(SRC, "components", "dashboard", "assistant", "assistant-panel.tsx"),
    "utf8",
  );
  // A route drawer's stacked layers own `?layer=` slot 0: the docked host must not share it.
  assert.match(panel, /<StackedOverlayProvider\s+addressed=\{false\}/);
});

/*
 * ACA-906: the Assistant's opener (`AssistantPill`, ui.md "The Assistant's fixed places") and the
 * docked panel's "Looking at" chip naming the page.
 */

const docked = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(assistantKeys.availability, {
    available: true,
    features: { settings: false, permissions: false },
  });
  return qc;
};

test("the opener is an AI action in its edge that names the page (ACA-906)", () => {
  const html = render(
    h(AssistantPill, { isOpen: false, showWords: true, onPress: () => {} }),
    docked(),
    "/",
  );
  assert.match(html, /class="ai-edge[^"]*"/);
  assert.match(html, /data-testid="assistant-button"/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, /aria-label="Ask about Overview with Academorix AI"/);
  // One mark, beside the words (decorative), and the small "AI" tag: never a sparkle or a glow.
  assert.equal((html.match(/data-slot="ai-mark"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /glow|sparkle|shadow-ai/i);
});

test("open, the opener is pressed; narrow, the mark alone keeps the words in its name", () => {
  const html = render(
    h(AssistantPill, { isOpen: true, showWords: false, onPress: () => {} }),
    docked(),
    "/",
  );
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /aria-label="Ask about Overview with Academorix AI"/);
  assert.match(html, /min-h-11 min-w-11/);
});

test("on a closed page the opener never names it", () => {
  for (const url of ["/health/medical", "/health/safeguarding", "/settings/safeguarding"]) {
    const html = render(
      h(AssistantPill, { isOpen: false, showWords: true, onPress: () => {} }),
      docked(),
      url,
    );
    assert.match(html, /aria-label="Ask the Assistant with Academorix AI"/, url);
    assert.doesNotMatch(html, /Ask about/, url);
  }
});

test("the opener's keys reach the element: React Aria's Button drops aria-keyshortcuts", () => {
  const action = readFileSync(join(SRC, "components", "platform", "ai-action.tsx"), "utf8");
  assert.match(action, /el\.setAttribute\("aria-keyshortcuts", keyshortcuts\)/);
  const pill = readFileSync(
    join(SRC, "components", "dashboard", "assistant", "assistant-pill.tsx"),
    "utf8",
  );
  assert.match(pill, /keyshortcuts="Meta\+J Control\+J"/);
});

test("Looking at names the page when the page registered no record", () => {
  const html = render(h(AssistantDocked), docked(), "/");
  assert.match(html, /data-looking-at="page"/);
  assert.match(html, /Looking at/);
  assert.match(html, /aria-label="Stop looking at Overview"/);
});

test("Looking at names nothing on a closed page", () => {
  const html = render(h(AssistantDocked), docked(), "/health/medical");
  assert.doesNotMatch(html, /data-testid="assistant-context"/);
});
