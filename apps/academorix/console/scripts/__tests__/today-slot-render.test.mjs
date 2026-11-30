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
 *
 * The rest of the home's top section (the verifier's second pass):
 *   D1. Every Today body (not only the rows) is a region of the fixed height that scrolls what
 *       does not fit: a long error never spills over Needs you.
 *   D2. The brief Needs you leaves out is the first render's, kept.
 *   P1. The boot holds the header until the set-up read answers, so the set-up card and the
 *       band's height are final on first paint.
 *   P2. Needs you's body is one fixed height in every state, its "more" line inside.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");

// The query keys behind the slot (checked against what the hooks build, below).
const KEY = {
  availability: ["assistant", "availability"],
  workflows: ["assistantWorkflows", "list", {}],
  jobs: ["assistant", "list", {}],
};
// Needs you's reads (`notificationKeys.inbox` / `.counts`).
const NEEDS_KEY = {
  needsYou: ["notifications", "inbox", { tab: "needs-you", limit: 6 }],
  counts: ["notifications", "counts"],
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
let briefPeriod;
let useHomeBoot;
let homeBandRowClass;
let NEEDS_YOU_BODY_HEIGHT;
let NeedsYouCard;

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
  ({ ConsoleI18n } = await load("/src/components/i18n/i18n.tsx"));
  ({ TodaySlot, useTodaySlot } = await load("/src/components/dashboard/assistant/today-queue.tsx"));
  ({ TODAY_BODY_HEIGHT, briefPeriod } = await load(
    "/src/components/dashboard/assistant/today-model.ts",
  ));
  ({ useHomeBoot } = await load("/src/components/dashboard/studio/home-boot.ts"));
  ({ homeBandRowClass, NEEDS_YOU_BODY_HEIGHT } = await load(
    "/src/components/dashboard/studio/role-home-model.ts",
  ));
  ({ NeedsYouCard } = await load("/src/components/dashboard/studio/role-home.tsx"));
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
  if (seed.needsYou) qc.setQueryData(NEEDS_KEY.needsYou, seed.needsYou);
  if (seed.counts) qc.setQueryData(NEEDS_KEY.counts, seed.counts);
  return qc;
}

/** The whole element (opening tag to its matching close) that carries `data-testid`. */
function byTestId(html, testid) {
  const m = html.match(new RegExp(`<([a-z]+)\\b[^>]*data-testid="${testid}"[^>]*>`));
  assert.ok(m, `paints ${testid}`);
  const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
  tags.lastIndex = m.index;
  let depth = 0;
  for (let t = tags.exec(html); t; t = tags.exec(html)) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return { html: html.slice(m.index, tags.lastIndex), end: tags.lastIndex };
  }
  return assert.fail(`${testid} is closed`);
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

const tagOf = (html) => html.match(/^<[^>]*>/)[0];

describe("Today slot, every body scrolls what does not fit (D1)", () => {
  const state = { status: "known", brief: null, groups: [] };
  const paint = (view, error = null) =>
    byTestId(
      render(newClient(), h(TodaySlot, { view, state, error, retry: () => {} })),
      "home-today-body",
    ).html;

  it("the error body is a labelled region of the fixed height that scrolls a long message", () => {
    const long = new Error("A very long reason. ".repeat(40));
    const region = paint("error", long);
    const open = tagOf(region);
    for (const cls of [TODAY_BODY_HEIGHT, "overflow-y-auto"])
      assert.match(open, new RegExp(`\\b${cls}\\b`));
    assert.match(open, /role="region"/);
    assert.match(open, /aria-label="[^"]+"/);
    // Its content can outgrow the box, so the region takes focus (keyboard scrolling).
    assert.match(open, /tabindex="0"/);
    assert.match(region, /role="alert"/);
  });

  it("the skeleton and the empty line get the same box, and no focus stop they do not need", () => {
    for (const view of ["skeleton", "empty"]) {
      const open = tagOf(paint(view));
      for (const cls of [TODAY_BODY_HEIGHT, "overflow-y-auto"])
        assert.match(open, new RegExp(`\\b${cls}\\b`), view);
      assert.match(open, /role="region"/, view);
      assert.doesNotMatch(open, /tabindex=/, view);
    }
  });
});

describe("Needs you leaves out the brief the first render shows, and only then (D2)", () => {
  function Covered() {
    return h("output", null, String(useTodaySlot(NOW.getTime()).coveredBrief));
  }
  const covered = (seed) => render(newClient(seed), h(Covered)).replace(/<\/?output>/g, "");

  it("covers today's brief when the card paints it first", () => {
    const brief = job("b", "coach_brief", "sent", at(27, 6));
    assert.equal(covered({ ...ON, workflows: WORKFLOWS, jobs: [brief] }), briefPeriod(brief));
  });

  it("covers nothing when the first paint shows no brief (loading, AI off or unknown)", () => {
    assert.equal(covered({ ...ON }), "null");
    assert.equal(covered({ availability: { available: false, reason: "role_excluded" } }), "null");
    assert.equal(covered({}), "null");
  });
});

describe("the home's boot waits for set-up mode (P1)", () => {
  const OFF = { availability: { available: false, reason: "role_excluded" } };
  function Boot({ setup }) {
    return h("output", null, JSON.stringify(useHomeBoot({ enabled: true, band: true, setup })));
  }
  const boot = (seed, setup) =>
    JSON.parse(
      render(newClient(seed), h(Boot, { setup }))
        .replace(/<\/?output>/g, "")
        .replaceAll("&quot;", '"'),
    );

  it("first render in set-up mode: header, card and the tall band, in their final shape", () => {
    const first = boot(OFF, { settled: true, active: true });
    assert.deepEqual(first, { header: true, body: true, setupActive: true });
    assert.match(homeBandRowClass(first.setupActive), /\bmin-h-30\b/);
  });

  it("holds the header (and so the card above it) while the set-up read is out", () => {
    assert.deepEqual(boot(OFF, { settled: false, active: false }), {
      header: false,
      body: false,
      setupActive: false,
    });
  });

  it("holds the body while the Today reads are out, the header already final", () => {
    assert.deepEqual(boot({ ...ON }, { settled: true, active: false }), {
      header: true,
      body: false,
      setupActive: false,
    });
  });
});

describe("Needs you, first paint is its final shape (P2)", () => {
  const item = (id, extra = {}) => ({
    id,
    category: "payments",
    kind: "invoice_due",
    title: `Invoice ${id} is due`,
    body: "Pay before the end of the week.",
    createdAt: at(26),
    deadline: null,
    archivedAt: null,
    actedWith: null,
    readAt: null,
    actions: [],
    deepLink: null,
    data: {},
    ...extra,
  });
  const page = (items, needsYou = items.length) => ({
    items,
    nextCursor: null,
    counts: { unread: 0, read: 0, archived: 0, unreadByCategory: {}, needsYou },
  });
  const paint = (seed) => {
    const html = render(newClient(seed), h(NeedsYouCard, { coveredBrief: null }));
    const box = byTestId(html, "home-needs-you-body");
    return { html, box, open: tagOf(box.html) };
  };

  it("reads the keys these tests seed", () => {
    const qc = newClient();
    render(qc, h(NeedsYouCard, { coveredBrief: null }));
    const keys = qc
      .getQueryCache()
      .getAll()
      .map((q) => JSON.stringify(q.queryKey));
    for (const k of Object.values(NEEDS_KEY))
      assert.ok(keys.includes(JSON.stringify(k)), String(k));
  });

  it("loading, rows, nothing waiting and many: one box of the same fixed height", () => {
    const states = {
      skeleton: paint({}),
      rows: paint({ needsYou: page([item("a"), item("b")]) }),
      empty: paint({ needsYou: page([]) }),
      many: paint({
        needsYou: page(
          [1, 2, 3, 4, 5, 6].map((i) => item(`n${i}`)),
          9,
        ),
      }),
    };
    for (const [name, s] of Object.entries(states)) {
      assert.match(s.open, new RegExp(`\\b${NEEDS_YOU_BODY_HEIGHT}\\b`), name);
      assert.match(s.box.html, /role="region"/, name);
      assert.match(s.box.html, /overflow-y-auto/, name);
      // Nothing is painted after the box: the widgets below start at the same place.
      assert.equal(s.html.slice(s.box.end), "</section>", name);
    }
    assert.match(states.skeleton.open, /data-view="skeleton"/);
    assert.match(states.rows.open, /data-view="rows"/);
    assert.match(states.empty.open, /data-view="empty"/);
    // The "more" line lives inside the box.
    assert.match(states.many.box.html, /data-testid="home-needs-you-more"/);
    assert.doesNotMatch(states.rows.box.html, /data-testid="home-needs-you-more"/);
  });
});
