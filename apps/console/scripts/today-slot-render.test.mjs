/*
 * The Home Today card never shifts the page (CTO 27 Nov, owner report: it popped in above the
 * title after load and pushed everything down). Rendered with React DOM server through Vite's SSR
 * module runner (as in select-field-a11y.test.mjs): a server render IS the first render, so what
 * it returns is what the first paint holds, with the query cache seeded as the role home's wait
 * (`useTodayBoot`) leaves it.
 *
 *   1. While the runs load, the slot is the panel with a skeleton body of the final height.
 *   2. With the data known and nothing for today (or AI off), nothing renders from the first
 *      render: no placeholder that later disappears.
 *   3. The ready card has the same panel and the same fixed-height body, however many runs.
 *   Every body state (skeleton, card, nothing today, failed) shares the one height token.
 *
 * Together with the model tests (today-model.test.ts: presence is the first render's and is
 * kept), the card's layout-shift contribution is 0 by construction. A browser CLS measurement is
 * the owner's / Qossai's staging pass.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(ROOT, "src");

// The query keys behind the slot (checked against what the hooks build, below).
const KEY = {
  availability: ["assistant", "availability"],
  workflows: ["assistantWorkflows", "list", {}],
  jobs: ["assistant", "list", {}],
};

// Midday local time, so "today" is the same day in every time zone the tests run in.
const NOW = new Date(2026, 10, 27, 12, 0, 0);
const at = (day, hour = 9) => new Date(2026, 10, day, hour, 0, 0).toISOString();
const job = (id, kind, status, startedAt) => ({
  id,
  kind,
  status,
  startedAt,
  link: status === "sent" ? "/me/notifications" : null,
});
const WORKFLOWS = {
  workflows: ["coach_brief", "term_report", "attendance_followup"].map((kind) => ({
    kind,
    available: true,
    optedIn: true,
    locale: "en",
  })),
};

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let ConsoleI18n;
let TodaySlot;
let useTodaySlot;
let TODAY_BODY_HEIGHT;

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
  ({ ConsoleI18n } = await load("/src/lib/i18n.tsx"));
  ({ TodaySlot, useTodaySlot } = await load("/src/components/dashboard/assistant/today-queue.tsx"));
  ({ TODAY_BODY_HEIGHT } = await load("/src/components/dashboard/assistant/today-model.ts"));
});

after(async () => {
  await server?.close();
});

const h = (...a) => React.createElement(...a);

function newClient(seed = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (seed.availability) qc.setQueryData(KEY.availability, seed.availability);
  if (seed.workflows) qc.setQueryData(KEY.workflows, seed.workflows);
  if (seed.jobs) qc.setQueryData(KEY.jobs, { jobs: seed.jobs });
  return qc;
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

/** The slot exactly as the role home mounts it (hooks, first-render presence, view). */
function Slot() {
  return h(TodaySlot, useTodaySlot(NOW.getTime()));
}
const firstPaint = (seed) => render(newClient(seed), h(Slot));

/** The opening tag of the slot's body, and everything painted before it (the panel's header). */
function body(html) {
  const m = html.match(/<[a-z]+\b[^>]*data-testid="home-today-body"[^>]*>/);
  assert.ok(m, "the slot paints its body");
  const cls = m[0].match(/\sclass="([^"]*)"/)?.[1] ?? "";
  const view = m[0].match(/\sdata-view="([^"]*)"/)?.[1] ?? "";
  return { classes: cls.split(/\s+/), view, header: html.slice(0, m.index) };
}

const ON = { availability: { available: true, reason: null, features: {} } };

describe("Today slot, first paint", () => {
  it("reads the keys these tests seed", () => {
    const qc = newClient();
    render(qc, h(Slot));
    const keys = qc
      .getQueryCache()
      .getAll()
      .map((q) => JSON.stringify(q.queryKey));
    for (const k of Object.values(KEY)) assert.ok(keys.includes(JSON.stringify(k)), String(k));
  });

  it("(1) loading: the panel with a skeleton body at the final height", () => {
    const html = firstPaint({ ...ON });
    const b = body(html);
    assert.equal(b.view, "skeleton");
    assert.ok(b.classes.includes(TODAY_BODY_HEIGHT), b.classes.join(" "));
    assert.match(html, /aria-busy="true"/);
  });

  it("(2) known and nothing for today: nothing at all from the first render", () => {
    const earlier = [
      job("old", "term_report", "sent", at(26)),
      job("f", "coach_brief", "failed", at(27)),
    ];
    assert.equal(firstPaint({ ...ON, workflows: WORKFLOWS, jobs: earlier }), "");
    assert.equal(firstPaint({ ...ON, workflows: WORKFLOWS, jobs: [] }), "");
    // AI off for this member, or not answered: no box, never a placeholder.
    assert.equal(firstPaint({ availability: { available: false, reason: "role_excluded" } }), "");
    assert.equal(firstPaint({}), "");
  });

  it("(3) ready: the same panel and the same fixed-height body, however many runs", () => {
    const loading = body(firstPaint({ ...ON }));
    const one = firstPaint({
      ...ON,
      workflows: WORKFLOWS,
      jobs: [job("b", "coach_brief", "sent", at(27, 6))],
    });
    const many = firstPaint({
      ...ON,
      workflows: WORKFLOWS,
      jobs: [
        job("b", "coach_brief", "sent", at(27, 6)),
        ...Array.from({ length: 12 }, (_, i) =>
          job(`r${i}`, i % 2 ? "term_report" : "attendance_followup", "sent", at(27, 7 + (i % 4))),
        ),
      ],
    });
    for (const html of [one, many]) {
      const b = body(html);
      assert.equal(b.view, "card");
      assert.ok(b.classes.includes(TODAY_BODY_HEIGHT), b.classes.join(" "));
      // Rows past the box scroll inside it; the box does not grow.
      assert.ok(b.classes.includes("overflow-y-auto"), b.classes.join(" "));
      // Same title row as the skeleton it replaces.
      assert.equal(b.header, loading.header);
    }
    assert.match(one, /data-testid="home-today-brief"/);
  });

  it("gives every painted body state the same height token", () => {
    const qc = newClient();
    const state = { status: "known", brief: null, groups: [] };
    const views = ["skeleton", "empty", "error"].map((view) =>
      body(render(qc, h(TodaySlot, { view, state, error: new Error("x"), retry: () => {} }))),
    );
    const card = body(
      firstPaint({
        ...ON,
        workflows: WORKFLOWS,
        jobs: [job("b", "coach_brief", "sent", at(27, 6))],
      }),
    );
    for (const b of [...views, card]) {
      assert.ok(b.classes.includes(TODAY_BODY_HEIGHT), `${b.view}: ${b.classes.join(" ")}`);
      assert.equal(b.header, card.header, b.view);
    }
    assert.equal(
      render(qc, h(TodaySlot, { view: "none", state, error: null, retry: () => {} })),
      "",
    );
  });
});
