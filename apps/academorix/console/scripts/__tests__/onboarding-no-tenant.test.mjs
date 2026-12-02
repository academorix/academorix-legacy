/*
 * ACA-2143: a member invited a moment ago lands on /onboarding/personal before any academy is
 * active. After the passkey step said "Passkey added", Continue opened the tour step, whose
 * `useActiveScope()` threw "Tenancy hooks must be used inside <TenantProvider>" and the page
 * showed "Something went wrong".
 *
 * The journey's own components are rendered here (React DOM server, through Vite's SSR module
 * runner so the console's TSX, `@/` imports and workspace sources load as in the app):
 *
 *   - the security step in its "enrolled" state (a passkey was just added), with no
 *     TenantProvider anywhere above it;
 *   - the tour step that follows it, with no TenantProvider (the old crash), and inside the
 *     onboarding gate's `ConsoleTenancy` while the tenancy snapshot is absent (no active academy);
 *   - a guard that the gate keeps providing tenancy and that no onboarding step goes back to a
 *     tenancy hook that throws without a provider.
 *
 * HeroUI Pro is stubbed (a licensed package that is not installed everywhere these tests run);
 * none of the parts under test needs its behaviour.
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
const ONBOARDING = join(SRC, "components", "onboarding");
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
    name: "aca-2143-pro-stub",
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
let ApiProvider;
let ConsoleI18n;
let ConsoleTenancy;
let journey;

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
  const load = (id) => server.ssrLoadModule(id);
  // Plain Node imports: the module runner leaves these external, so the sources share them.
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ QueryClient, QueryClientProvider } = await import("@tanstack/react-query"));
  ({ ApiProvider } = await load("@academorix/api/react"));
  const i18n = await load("/src/components/i18n/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  // English loads on demand (bundle budget): fetched here, so the provider paints at once.
  await i18n.loadCatalog("en");
  ({ ConsoleTenancy } = await load("/src/components/tenancy/tenancy.tsx"));
  journey = await load("/src/components/onboarding/personal-journey.tsx");
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

/** A step context that records what the step reports (the runner's part). */
function stepContext(stepId) {
  const calls = [];
  return {
    calls,
    ctx: {
      stepId,
      runId: "run_test",
      answers: null,
      setAnswers: () => {},
      complete: async (a) => void calls.push(["complete", a]),
      skip: async () => void calls.push(["skip"]),
      writeKey: (r) => `test:${stepId}:${r}`,
      journey: {},
    },
  };
}

/**
 * The providers above the onboarding routes, minus tenancy: a query client, the API client
 * (never called: server rendering does not fetch) and the console's language.
 */
function render(el, qc) {
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return renderToStaticMarkup(
    h(QueryClientProvider, { client: qc }, h(ApiProvider, { client }, h(ConsoleI18n, null, el))),
  );
}

/** Fill the cached answer of every query whose key mentions `word` (keys come from a first render). */
function seed(qc, word, data) {
  let hits = 0;
  for (const q of qc.getQueryCache().getAll())
    if (JSON.stringify(q.queryKey).toLowerCase().includes(word)) {
      qc.setQueryData(q.queryKey, data);
      hits += 1;
    }
  return hits;
}

test("the security step shows the added passkey with no TenantProvider above it", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { ctx } = stepContext("security");
  const step = h(journey.SecurityStep, { ctx });
  render(step, qc);
  const status = { requirement: "recommended", passkeys: 1, totp: false, graceEndsAt: null };
  assert.ok(seed(qc, "security", status) > 0, "the step reads the security status");
  const html = render(step, qc);
  // The enrolled state ("Passkey added" a moment ago): done, and Continue completes the step. The
  // subtitle says it once; no second success notice repeats it (ACA-2627).
  assert.match(html, /Your second sign-in step is set up/);
  assert.doesNotMatch(html, /Your account is protected\./);
  assert.match(html, /Save and continue/);
});

test("the tour step after the passkey renders with no TenantProvider (the ACA-2143 crash)", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { ctx, calls } = stepContext("tour");
  let html = "";
  assert.doesNotThrow(() => {
    html = render(h(journey.TourStep, { ctx }), qc);
  });
  // No academy yet: no scope switcher to point at, so the tour is search + help only.
  assert.match(html, /<ul[^>]*aria-label=/);
  assert.equal((html.match(/<li /g) ?? []).length, 2);
  assert.match(html, /Jump anywhere/);
  assert.match(html, /Help is one click away/);
  assert.doesNotMatch(html, /\btap\b|sparkles/i);
  assert.doesNotMatch(html, /Choose what you are looking at/);
  assert.deepEqual(calls, []);
});

test("inside the onboarding gate's tenancy, with no active academy, the tour step renders", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { ctx } = stepContext("tour");
  let html = "";
  assert.doesNotThrow(() => {
    html = render(h(ConsoleTenancy, null, h(journey.TourStep, { ctx })), qc);
  });
  assert.equal((html.match(/<li /g) ?? []).length, 2);
});

test("the onboarding gate provides tenancy, and no step uses a tenancy hook that throws", () => {
  const root = readFileSync(join(SRC, "app", "root.tsx"), "utf8");
  const gate = /export function OnboardingGate\(\)[\s\S]*?\n}\n/.exec(root)?.[0] ?? "";
  assert.match(gate, /<ConsoleTenancy>[\s\S]*<Outlet \/>[\s\S]*<\/ConsoleTenancy>/);

  const strict =
    /\b(useActiveScope|useTenant|useCan|useScopeLabel|useScopeLevels|useAllOfLevel|useTenancyContext)\b/;
  const offenders = [];
  for (const f of readdirSync(ONBOARDING).filter((n) => /\.tsx?$/.test(n))) {
    const text = readFileSync(join(ONBOARDING, f), "utf8");
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@academorix\/tenancy["']/g))
      if (strict.test(m[1])) offenders.push(`${f}: ${m[1].trim()}`);
  }
  // The welcome tour is the shell's floating tour (inside ConsoleGate), not a journey step.
  assert.deepEqual(
    offenders.filter((o) => !o.startsWith("welcome-tour.tsx")),
    [],
    "onboarding steps run before an academy may be active: use useOptionalActiveScope",
  );
});
