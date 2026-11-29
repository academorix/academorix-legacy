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

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    plugins: [proStub()],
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
