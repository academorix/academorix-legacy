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

const ROOT = fileURLToPath(new URL("../", import.meta.url));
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
        { find: /^@\/lib\/console-session$/, replacement: SESSION_STUB },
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
  ({ ConsoleI18n } = await load("/src/lib/i18n.tsx"));
  ({ TenantProvider } = await load("@academorix/tenancy"));
  ({ ACADEMORIX_SCOPE_TYPES } = await load("@academorix/domain"));
  ({ StripContext } = await load("/src/components/platform/shell/strip-context.ts"));
  ({ StripSlot } = await load("/src/components/platform/shell/strip-host.tsx"));
  ({ HomeSetupCard } = await load("/src/components/dashboard/setup/home-setup-card.tsx"));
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

/** The slot as the console paints it when the page visit decided `kind`. */
const slot = (kind) =>
  h(
    StripContext.Provider,
    { value: { kind, setup: kind === "setup", close: () => undefined } },
    h(StripSlot),
  );

/** Seeds the answers that make `kind` show, at the keys its first render asked for. */
function seed(qc, kind) {
  const keys = qc
    .getQueryCache()
    .getAll()
    .map((q) => q.queryKey);
  for (const [part, data] of ANSWERS[kind]) {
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
