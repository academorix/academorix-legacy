/*
 * The Overview's top section, the verifier's third pass: what sits between Needs you and the
 * widgets, the Assistant prompt and the page header's description paint in their final shape
 * (CTO 27 Nov, ui.md 5g.13). Rendered with React DOM server through Vite's SSR module runner (as in
 * today-slot-render.test.mjs): a server render IS the first render, so what it returns is what the
 * first paint holds.
 *
 *   1. First-run cards (`useFirstRunDecision`): the body is held while any card's read or the
 *      person's layout setting is out (within the boot wait); then every card is decided from the
 *      first render it opens on. A card whose read is still out when the wait runs out is absent,
 *      so no card ever paints a skeleton that later collapses or pops in after paint.
 *   4. The Assistant prompt is one box of the same classes (and fixed height) while availability
 *      is out, as the ask field and as "not available for this role".
 *   5. The header's description is one truncated line from the session's tenancy: the same with
 *      or without the overview read.
 *
 * That the decisions are kept after the first render is the model tests' (first-run-model,
 * role-home-model decidePrompt, strip-model for the app strip and set-up mode). A browser CLS
 * measurement is the owner's / Qossai's staging pass.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");

const AVAILABILITY = ["assistant", "availability"];

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let ConsoleI18n;
let AssistantProvider;
let AssistantPrompt;
let RoleHomeProvider;
let useFirstRunDecision;
let ASSISTANT_PROMPT_BODY_HEIGHT;
let OverviewDescription;
let TenantProvider;
let ACADEMORIX_SCOPE_TYPES;
let useAnalyticsOverview;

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
  ({ ApiProvider, useAnalyticsOverview } = await load("@academorix/api/react"));
  ({ ConsoleI18n } = await load("/src/components/i18n/i18n.tsx"));
  ({ AssistantProvider } = await load("/src/components/dashboard/assistant/assistant-context.tsx"));
  ({ AssistantPrompt, RoleHomeProvider, useFirstRunDecision } = await load(
    "/src/components/dashboard/studio/role-home.tsx",
  ));
  ({ ASSISTANT_PROMPT_BODY_HEIGHT } = await load(
    "/src/components/dashboard/studio/role-home-model.ts",
  ));
  ({ OverviewDescription } = await load(
    "/src/components/dashboard/analytics/academy-dashboard.tsx",
  ));
  ({ TenantProvider } = await load("@academorix/tenancy"));
  ({ ACADEMORIX_SCOPE_TYPES } = await load("@academorix/domain"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function render(qc, element) {
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return renderToStaticMarkup(
    h(
      QueryClientProvider,
      { client: qc },
      h(ApiProvider, { client }, h(ConsoleI18n, null, h(MemoryRouter, null, element))),
    ),
  );
}

/** The opening tag of the element that carries `data-testid`. */
function openTag(html, testid) {
  const m = html.match(new RegExp(`<[a-z]+\\b[^>]*data-testid="${testid}"[^>]*>`));
  assert.ok(m, `paints ${testid}`);
  return m[0];
}
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;

// --- 1. first-run cards ----------------------------------------------------------------------

describe("first-run cards: decided from the first render the body opens on (1, 2)", () => {
  const OUT = { settled: false, show: false };
  const YES = { settled: true, show: true };
  const NO = { settled: true, show: false };
  const card = (id, read) => ({ id, read, render: () => null });
  const home = (over = {}) => ({
    kind: "overview",
    mine: "overview",
    preview: false,
    canPick: false,
    ready: true,
    waited: false,
    setupActive: false,
    pick: () => {},
    ...over,
  });
  function Decision({ cards, settings }) {
    return h("output", null, JSON.stringify(useFirstRunDecision(cards, settings)));
  }
  const decide = (value, cards, settings = true) =>
    JSON.parse(
      render(
        newClient(),
        value
          ? h(RoleHomeProvider, { value }, h(Decision, { cards, settings }))
          : h(Decision, { cards, settings }),
      )
        .replace(/<\/?output>/g, "")
        .replaceAll("&quot;", '"'),
    );

  it("holds the body (no card, no skeleton of one) while the role home's boot holds it", () => {
    assert.equal(decide(home({ ready: false }), [card("apps", YES)]), null);
  });

  it("holds it while a card's read or the person's layout is out, within the wait", () => {
    assert.equal(decide(home(), [card("chase", YES), card("apps", OUT)]), null);
    assert.equal(decide(home(), [card("chase", YES)], false), null);
  });

  it("all answered: each card in its final presence from the first render", () => {
    assert.deepEqual(decide(home(), [card("chase", YES), card("apps", NO)]), {
      chase: true,
      apps: false,
    });
  });

  it("the wait ran out: a card still out is absent for the visit, the rest decided", () => {
    assert.deepEqual(
      decide(home({ waited: true }), [card("checklist", OUT), card("resume", YES)], false),
      { checklist: false, resume: true },
    );
  });

  it("outside a role home it decides the same way", () => {
    assert.deepEqual(decide(null, [card("apps", YES)]), { apps: true });
    assert.equal(decide(null, [card("apps", OUT)]), null);
  });
});

// --- 4. the Assistant prompt -----------------------------------------------------------------

describe("the Assistant prompt: one box for both forms and while the answer is out (4)", () => {
  const paint = (availability) => {
    const qc = newClient();
    if (availability) qc.setQueryData(AVAILABILITY, availability);
    const html = render(qc, h(AssistantProvider, null, h(AssistantPrompt, { kind: "overview" })));
    return { html, open: openTag(html, "home-assistant-prompt") };
  };

  it("reads the key these tests seed", () => {
    const qc = newClient();
    render(qc, h(AssistantProvider, null, h(AssistantPrompt, { kind: "overview" })));
    const keys = qc
      .getQueryCache()
      .getAll()
      .map((q) => JSON.stringify(q.queryKey));
    assert.ok(keys.includes(JSON.stringify(AVAILABILITY)), keys.join(" "));
  });

  it("loading, ask and not-for-role share the same box classes and fixed height", () => {
    const states = {
      skeleton: paint(null),
      ask: paint({ available: true, reason: null, features: {} }),
      notForRole: paint({ available: false, reason: "role_excluded" }),
    };
    const classes = attr(states.ask.open, "class");
    assert.match(classes, new RegExp(`\\b${ASSISTANT_PROMPT_BODY_HEIGHT}\\b`));
    assert.match(classes, /\boverflow-y-auto\b/);
    for (const [view, s] of Object.entries(states)) {
      assert.equal(attr(s.open, "data-view"), view);
      assert.equal(attr(s.open, "class"), classes, view);
    }
    assert.match(states.skeleton.html, /aria-busy="true"/);
    assert.match(states.ask.html, /<form\b/);
    assert.doesNotMatch(states.notForRole.html, /<form\b/);
    assert.match(states.notForRole.html, /data-slot="ai-not-for-role"/);
  });
});

// --- 5. the header's description -------------------------------------------------------------

describe("the Overview header's description is final on the first paint (5)", () => {
  const paint = (qc) =>
    render(
      qc,
      h(
        TenantProvider,
        { scopeTypes: ACADEMORIX_SCOPE_TYPES, snapshot: undefined },
        h(OverviewDescription),
      ),
    );
  function OverviewKey() {
    useAnalyticsOverview({});
    return null;
  }

  it("is one truncated line, the same with or without the overview read", () => {
    const keyed = newClient();
    render(keyed, h(OverviewKey));
    const [query] = keyed.getQueryCache().getAll();
    assert.ok(query, "the overview read has a key");
    const loaded = newClient();
    loaded.setQueryData(query.queryKey, { scopeLabel: "Downtown", branches: [], kpis: null });
    const first = paint(newClient());
    const withRead = paint(loaded);
    assert.equal(withRead, first);
    const span = first.match(/^<span\b[^>]*>/)?.[0] ?? "";
    assert.match(attr(span, "class") ?? "", /\bblock\b.*\btruncate\b/);
    assert.ok(attr(span, "title"), "the full text is in its title");
    assert.doesNotMatch(first, /Downtown/);
  });
});
