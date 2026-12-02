/*
 * The app strip's banners paint at their full height from the first paint (CTO 27 Nov, ui.md
 * "The app strip: one slot, most severe first" and 5g.13). On a repeat visit the slot holds the
 * kept answer at once, but the query cache is not kept between visits, so every banner's own read
 * is still out on that paint. Each banner the slot can hold therefore paints a pending shape in its
 * final box (the same Notice frame, the same controls, its text's lines under a skeleton) until its
 * read answers, and keeps that box (empty) for the visit if the answer is that it should not show.
 * The set-up card above the role home's header does the same while readiness is out.
 *
 * Rendered with React DOM server through Vite's SSR module runner (as in home-children-render.test.mjs):
 * a server render IS the first render, so what it returns is what the first paint holds. The
 * console's session is a stub (a member who manages the academy and its billing); the query
 * cache is empty for the first paint and seeded with the answer for the painted banner. A browser
 * CLS measurement is the owner's / Qossai's staging pass.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

import { testStrings } from "../strings-plugin.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const SESSION_STUB = "virtual:strip-test-session";

// The banners read `me` only; this member manages the academy (and billing).
const ME = {
  user: { id: "usr_strip_test" },
  activeTenantId: "ten_strip_test",
  consoleRole: "owner",
};

/**
 * The banners in the slot that a repeat visit paints from the kept answer (never a support session)
 * and that wait for their own read. Set-up mode's strip reads the visit's decision, so it paints
 * itself at once.
 */
const KEPT = ["billing", "factor", "sandbox", "supportAccess", "sample", "trial", "openInApp"];

/** Banners whose words do not depend on their read: the pending box holds the very same text. */
const SAME_TEXT = new Set(["sandbox", "sample", "setup", "openInApp"]);

const SOON = "2030-01-15T10:00:00.000Z";

/** The answers that make each banner show, matched to the read's key by a part of it. */
const ANSWERS = {
  billing: [["academyPlan", { status: "read_only", billingStatus: null, canManageBilling: true }]],
  trial: [
    [
      "academyPlan",
      {
        status: "trialing",
        billingStatus: null,
        trialKind: "trial",
        trialEndsAt: SOON,
        daysLeft: 9,
        canManageBilling: true,
      },
    ],
  ],
  factor: [
    [
      "ecurity",
      {
        requirement: "required",
        passkeys: 0,
        totp: false,
        enrolmentDue: false,
        graceEndsAt: SOON,
      },
    ],
  ],
  sandbox: [["sandbox", { isSandbox: true, live: { tenantId: "ten_live" } }]],
  supportAccess: [
    [
      "grants",
      [
        {
          id: "grant_1",
          scope: "academy",
          status: "active",
          grantor: { name: "Sara Haddad" },
          expiresAt: SOON,
          reason: "Help with the invoice import",
        },
      ],
    ],
    ["settings-fw", { entries: [] }],
  ],
  sample: [["sample", { status: "loaded", size: "small" }]],
  openInApp: [
    [
      '"history"',
      { pages: [{ items: [{ browser: "Academorix desktop app" }] }], pageParams: [null] },
    ],
    ["settings-fw", { entries: [] }],
  ],
};

/** The person's own running sample-data load (row 20.3), as the jobs read answers it. */
const JOB = {
  id: "job_strip_test",
  kind: "sample_data",
  label: "Sample data (small)",
  status: "running",
  done: 3,
  total: 10,
  step: null,
  link: null,
  fileId: null,
  error: null,
  startedAt: SOON,
  finishedAt: null,
  attempts: 1,
  retryable: false,
};

const plan = (over) => [
  ["academyPlan", { status: "read_only", billingStatus: null, canManageBilling: true, ...over }],
];
const SAMPLE_LOADING = ["sample", { status: "loading", size: "small" }];

/**
 * Round 6: every look a banner can take (`STRIP_VARIANTS` in strip-model.ts), the answers that make
 * it, in the order the reads answer (each step is one render after the slot's first paint). Billing
 * manager or not is the server's `canManageBilling`; the session stub is an owner throughout, so a
 * client role check would get the non-manager looks wrong.
 */
const LOOKS = {
  billing: {
    readOnly: [plan({})],
    readOnlyOther: [plan({ canManageBilling: false })],
    pastDue: [plan({ status: "active", billingStatus: "past_due" })],
    pastDueOther: [plan({ status: "active", billingStatus: "past_due", canManageBilling: false })],
  },
  trial: {
    trial: [ANSWERS.trial],
    founding: [
      plan({
        status: "trialing",
        trialKind: "founding",
        trialEndsAt: SOON,
        daysLeft: 300,
      }),
    ],
  },
  sandbox: {
    live: [ANSWERS.sandbox],
    noLive: [[["sandbox", { isSandbox: true, live: null }]]],
  },
  sample: {
    loaded: [ANSWERS.sample],
    // The sample read answers first, the jobs read after it: the row must not arrive late.
    loading: [[SAMPLE_LOADING], [['"jobs"', { items: [] }]]],
    loadingJob: [[SAMPLE_LOADING], [['"jobs"', { items: [JOB] }]]],
  },
};

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let ConsoleI18n;
let TenantProvider;
let ACADEMORIX_SCOPE_TYPES;
let StripContext;
let StripSlot;
let HomeSetupCard;
let usePlanStripReads;
let useSandboxStripRead;
let useSampleStripRead;

before(async () => {
  // "Open in the app" is for a computer's browser: this render is one on a Mac.
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", language: "en" },
  });
  globalThis.__stripTestSession = { me: ME };
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [
      testStrings(),
      {
        name: "strip-test-session",
        resolveId: (id) => (id === SESSION_STUB ? `\0${SESSION_STUB}` : null),
        load: (id) =>
          id === `\0${SESSION_STUB}`
            ? [
                "export const useConsoleSession = () => globalThis.__stripTestSession;",
                "export const useOptionalConsoleSession = () => globalThis.__stripTestSession;",
              ].join("\n")
            : null,
      },
    ],
    resolve: {
      conditions: ["academorix-source", ...defaultServerConditions],
      alias: [
        { find: /^@\/components\/console-session\/console-session$/, replacement: SESSION_STUB },
        { find: "@", replacement: SRC },
      ],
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
  const i18n = await load("/src/components/i18n/i18n.tsx");
  ({ ConsoleI18n } = i18n);
  // Catalogues load on demand (f27340497b): fetch English first, or the first paint is the boot splash.
  await i18n.loadCatalog("en");
  ({ TenantProvider } = await load("@academorix/tenancy"));
  ({ ACADEMORIX_SCOPE_TYPES } = await load("@academorix/domain"));
  ({ StripContext } = await load("/src/components/platform/shell/strip-context.ts"));
  ({ StripSlot } = await load("/src/components/platform/shell/strip-host.tsx"));
  ({ HomeSetupCard } = await load("/src/components/dashboard/setup/home-setup-card.tsx"));
  ({ usePlanStripReads } = await load("/src/components/dashboard/plan/plan-banner.tsx"));
  ({ useSandboxStripRead } = await load("/src/components/dashboard/sandbox/sandbox-banner.tsx"));
  ({ useSampleStripRead } = await load("/src/components/onboarding/sample-banner.tsx"));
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
      h(
        ApiProvider,
        { client },
        h(
          ConsoleI18n,
          null,
          h(
            MemoryRouter,
            null,
            h(TenantProvider, { scopeTypes: ACADEMORIX_SCOPE_TYPES, snapshot: undefined }, element),
          ),
        ),
      ),
    ),
  );
}

/** The slot as the console paints it when the page visit decided `kind` (in the look `variant`). */
const slot = (kind, variant = null) =>
  h(
    StripContext.Provider,
    { value: { kind, variant, setup: kind === "setup", close: () => undefined } },
    h(StripSlot),
  );

/** Seeds the answers that make `kind` show, at the keys its first render asked for. */
function seed(qc, kind, answers = ANSWERS[kind]) {
  const keys = qc
    .getQueryCache()
    .getAll()
    .map((q) => q.queryKey);
  for (const [part, data] of answers) {
    const key = keys.find((k) => JSON.stringify(k).includes(part));
    assert.ok(
      key,
      `${kind} reads a key with "${part}": ${keys.map((k) => JSON.stringify(k)).join(" ")}`,
    );
    qc.setQueryData(key, data);
  }
}

/** What is inside the slot's element. */
function inner(html) {
  const m = html.match(/^<div data-slot="app-strip"[^>]*>([\s\S]*)<\/div>$/);
  assert.ok(m, `one app-strip slot: ${html.slice(0, 120)}`);
  return m[1];
}

/** The banner's frame: the Notice's root (or the open-in-app bar), its class list. */
function frame(html) {
  const m = html.match(/<(?:div\b[^>]*data-feedback="[^"]*"|aside\b)[^>]*>/);
  assert.ok(m, `a banner frame in: ${html.slice(0, 200)}`);
  return m[0].match(/\sclass="([^"]*)"/)?.[1] ?? "";
}

/** The banner's icon: the first svg (the Notice's own; a hold adds none). */
function icon(html) {
  const m = html.match(/<svg\b[\s\S]*?<\/svg>/);
  assert.ok(m, `an icon in: ${html.slice(0, 200)}`);
  return m[0];
}

/** Progress rows: a held row is a real one, invisible, so the two count the same. */
const rows = (html) => (html.match(/role="progressbar"/g) ?? []).length;

/** Buttons and links: the controls that set the banner's rows. */
const controls = (html) => (html.match(/<(?:button|a)\b/g) ?? []).length;

/** The words the banner's box holds (shown, or kept invisible under a skeleton). */
const words = (html) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

describe("a kept banner paints its full box before its read answers (round 5, item 1)", () => {
  for (const kind of KEPT) {
    it(`${kind}: the pending shape is the banner's frame, controls and lines`, () => {
      const qc = newClient();
      const first = inner(render(qc, slot(kind)));
      assert.notEqual(first, "", `${kind} paints something on the first paint`);
      assert.match(first, /data-strip-shape="pending"/, `${kind} paints its pending shape`);
      assert.match(first, /aria-busy="true"/);
      assert.match(first, /\binert=""/, "nothing in the pending shape can be reached");
      seed(qc, kind);
      const loaded = inner(render(qc, slot(kind)));
      assert.doesNotMatch(
        loaded,
        /data-strip-shape/,
        `${kind} shows itself once its read answered`,
      );
      assert.equal(frame(first), frame(loaded), `${kind}: the same frame`);
      assert.equal(controls(first), controls(loaded), `${kind}: the same controls`);
      if (SAME_TEXT.has(kind)) assert.equal(words(first), words(loaded), `${kind}: the same lines`);
    });
  }

  it("setup: the set-up strip paints itself from the first paint, before the held count", () => {
    const qc = newClient();
    const first = inner(render(qc, slot("setup")));
    assert.match(first, /data-testid="setup-banner"/);
    assert.doesNotMatch(first, /data-strip-shape/);
    const key = qc
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
      .find((k) => JSON.stringify(k).includes("held-count"));
    assert.ok(key, "the strip reads the held invites");
    qc.setQueryData(key, { canSend: true, held: 3 });
    const counted = inner(render(qc, slot("setup")));
    assert.equal(frame(counted), frame(first));
    assert.equal(controls(counted), controls(first));
  });

  it("a read that answers 'not shown' keeps the box for the visit, empty and hidden", () => {
    const qc = newClient();
    const first = inner(render(qc, slot("sandbox")));
    const key = qc
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
      .find((k) => JSON.stringify(k).includes("sandbox"));
    qc.setQueryData(key, { isSandbox: false, live: null });
    const answered = inner(render(qc, slot("sandbox")));
    assert.match(answered, /data-strip-shape="kept"/);
    assert.match(answered, /aria-hidden="true"/);
    assert.match(answered, /\binvisible\b/);
    assert.equal(frame(answered), frame(first));
    assert.equal(controls(answered), controls(first));
  });
});

describe("the set-up card paints its final rows before readiness answers (round 5, item 2)", () => {
  const STEPS = [
    { id: "branch", state: "done", required: true, link: "/branches" },
    { id: "staff", state: "todo", required: true, link: "/staff" },
  ];

  it("reserves the Next line and Continue while readiness is out", () => {
    const qc = newClient();
    const first = render(qc, h(HomeSetupCard));
    assert.match(first, /data-testid="home-setup-card"/);
    assert.match(first, /aria-busy="true"/);
    const key = qc
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
      .find((k) => JSON.stringify(k).includes("readiness"));
    assert.ok(key, "the card reads readiness");
    qc.setQueryData(key, { live: false, steps: STEPS });
    const loaded = render(qc, h(HomeSetupCard));
    assert.doesNotMatch(loaded, /aria-busy="true"/);
    assert.equal(controls(first), controls(loaded), "Continue and Go live in both");
    for (const html of [first, loaded])
      assert.match(
        html,
        /data-slot="home-setup-next"[^>]*>(?!<\/div>)/,
        "the Next line holds a line",
      );
    assert.match(first, /Continue set-up/);
    assert.match(loaded, /Continue set-up/);
  });
});

describe("the pending shape is the look the banner will show (round 6)", () => {
  for (const [kind, looks] of Object.entries(LOOKS))
    for (const [variant, steps] of Object.entries(looks))
      it(`${kind}/${variant}: pending, then each read answering, never shifts or flips the look`, () => {
        const qc = newClient();
        const paints = [inner(render(qc, slot(kind, variant)))];
        assert.match(paints[0], /data-strip-shape="pending"/, `${kind}/${variant} paints pending`);
        for (const answers of steps) {
          seed(qc, kind, answers);
          paints.push(inner(render(qc, slot(kind, variant))));
        }
        const last = paints.at(-1);
        assert.doesNotMatch(last, /data-strip-shape/, `${kind}/${variant} shows itself at the end`);
        for (const [i, paint] of paints.entries()) {
          const at = `${kind}/${variant}, paint ${i} of ${paints.length - 1}`;
          assert.equal(frame(paint), frame(last), `${at}: the same frame (tone)`);
          assert.equal(icon(paint), icon(last), `${at}: the same icon`);
          assert.equal(controls(paint), controls(last), `${at}: the same controls`);
          assert.equal(rows(paint), rows(last), `${at}: the same progress rows`);
        }
      });

  it("sample/loadingJob: the row keeps its box while the job read is out, then holds the job", () => {
    const qc = newClient();
    render(qc, slot("sample", "loadingJob"));
    seed(qc, "sample", [SAMPLE_LOADING]);
    const waiting = inner(render(qc, slot("sample", "loadingJob")));
    assert.match(waiting, /data-testid="sample-banner-loading"/);
    assert.match(waiting, /data-job-shape="pending"/);
    assert.match(waiting, /aria-busy="true"/);
    seed(qc, "sample", [['"jobs"', { items: [JOB] }]]);
    const loaded = inner(render(qc, slot("sample", "loadingJob")));
    assert.doesNotMatch(loaded, /data-job-shape/);
    assert.match(loaded, /Sample data \(small\)/);
  });

  it("sample/loadingJob: a job read with no job of the person's keeps the row's box, empty", () => {
    const qc = newClient();
    render(qc, slot("sample", "loadingJob"));
    seed(qc, "sample", [SAMPLE_LOADING]);
    render(qc, slot("sample", "loadingJob"));
    seed(qc, "sample", [['"jobs"', { items: [] }]]);
    const answered = inner(render(qc, slot("sample", "loadingJob")));
    assert.match(answered, /data-job-shape="kept"/);
    assert.equal(rows(answered), 1);
  });

  it("sample: loading is info and loaded a warning, in the pending shape as when loaded", () => {
    const loading = inner(render(newClient(), slot("sample", "loading")));
    const loaded = inner(render(newClient(), slot("sample", "loaded")));
    assert.notEqual(frame(loading), frame(loaded));
    assert.match(words(loading), /Loading sample data/);
    assert.equal(controls(loading), 0, "loading offers no Remove");
    assert.equal(controls(loaded), 1, "loaded offers Remove to an owner");
  });

  it("without the kept look the default shape would flip: the look is what keeps it", () => {
    // The pre-round-6 shape (a manager's) against a non-manager's loaded banner.
    const qc = newClient();
    const fallback = inner(render(qc, slot("billing")));
    seed(qc, "billing", LOOKS.billing.readOnlyOther[0]);
    const loaded = inner(render(qc, slot("billing")));
    assert.notEqual(controls(fallback), controls(loaded));
  });
});

describe("the strip reads decide the look with the banner (round 6)", () => {
  /** What a read hook returns on this render. */
  function probe(qc, hook) {
    const html = render(
      qc,
      h(() => h("pre", null, JSON.stringify(hook()))),
    );
    const m = html.match(/<pre>([\s\S]*)<\/pre>/);
    assert.ok(m, html);
    return JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
  }

  it("billing: manager or not comes from the server's canManageBilling", () => {
    const qc = newClient();
    assert.deepEqual(probe(qc, usePlanStripReads).billing, { settled: false, show: false });
    seed(qc, "billing", LOOKS.billing.pastDueOther[0]);
    assert.deepEqual(probe(qc, usePlanStripReads), {
      billing: { settled: true, show: true, variant: "pastDueOther" },
      trial: { settled: true, show: false },
    });
  });

  it("trial: the founding countdown is its own look", () => {
    const qc = newClient();
    probe(qc, usePlanStripReads);
    seed(qc, "trial", LOOKS.trial.founding[0]);
    assert.deepEqual(probe(qc, usePlanStripReads).trial, {
      settled: true,
      show: true,
      variant: "founding",
    });
  });

  it("sandbox: with or without a live academy to go to", () => {
    const qc = newClient();
    probe(qc, useSandboxStripRead);
    seed(qc, "sandbox", LOOKS.sandbox.noLive[0]);
    assert.deepEqual(probe(qc, useSandboxStripRead), {
      settled: true,
      show: true,
      variant: "noLive",
    });
  });

  it("sample: while a load runs the read waits for the jobs read, then names the row", () => {
    const qc = newClient();
    probe(qc, useSampleStripRead);
    seed(qc, "sample", [SAMPLE_LOADING]);
    assert.equal(probe(qc, useSampleStripRead).settled, false, "waits for the jobs read");
    seed(qc, "sample", [['"jobs"', { items: [JOB] }]]);
    assert.deepEqual(probe(qc, useSampleStripRead), {
      settled: true,
      show: true,
      variant: "loadingJob",
    });
    seed(qc, "sample", [['"jobs"', { items: [] }]]);
    assert.equal(probe(qc, useSampleStripRead).variant, "loading");
    seed(qc, "sample", [["sample", { status: "loaded", size: "small" }]]);
    assert.deepEqual(probe(qc, useSampleStripRead), {
      settled: true,
      show: true,
      variant: "loaded",
    });
  });
});
