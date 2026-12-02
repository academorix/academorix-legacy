/*
 * The onboarding journeys under the session lock (the verifier's round, 28 Nov 2026). The API
 * client holds every request refused with `session_locked` until the session is unlocked
 * (lib/live.ts → `holdUntilUnlocked`, lib/session-lock.ts). The onboarding gate had no lock gate,
 * so a journey locked by another tab or by the server waited on requests with no lock screen to
 * unlock from. Here the real `OnboardingGate` (app/root.tsx) is rendered on /onboarding/personal
 * (React DOM server through Vite's SSR module runner, as in onboarding-no-tenant.test.mjs):
 *
 *   - unlocked, the journey's step renders;
 *   - a request refused with `session_locked` locks the page: the gate shows the console's lock
 *     screen and nothing of the step, and the request waits;
 *   - once unlocked, the held request is sent again (and answers) and the step comes back;
 *   - a lock made in another tab of the console shows the lock screen here too.
 *
 * The console session is a ready member (a small stand-in for lib/console-session.tsx, whose
 * provider would load it from the server); HeroUI Pro is stubbed (a licensed package that is not
 * installed everywhere these tests run).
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
const SESSION_FILE = join(SRC, "components", "console-session", "console-session.tsx");
const SESSION_STUB = "\0onboarding-lock-session";
const SESSION_KEY = "__onboardingLockSession";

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
    name: "onboarding-lock-pro-stub",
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

/** The value names lib/console-session.tsx exports (the stand-in passes every other one through). */
function sessionExports() {
  const text = readFileSync(SESSION_FILE, "utf8");
  const names = new Set();
  for (const m of text.matchAll(
    /^export (?:async )?(?:function|const|let|class) ([A-Za-z_$][\w$]*)/gm,
  ))
    names.add(m[1]);
  for (const m of text.matchAll(/^export \{([^}]*)\}/gm))
    for (const part of m[1].split(",")) {
      const name = part
        .split(/\s+as\s+/)
        .pop()
        .trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  return [...names];
}

/** lib/console-session.tsx with its two hooks answering a ready member (set by the test). */
function sessionStub() {
  const own = ["useConsoleSession", "useOptionalConsoleSession"];
  return {
    name: "onboarding-lock-session-stub",
    enforce: "pre",
    async resolveId(id, importer, options) {
      if (importer === SESSION_STUB || !/console-session(\.tsx)?$/.test(id)) return undefined;
      const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
      return resolved?.id === SESSION_FILE ? SESSION_STUB : undefined;
    },
    load(id) {
      if (id !== SESSION_STUB) return undefined;
      const passed = sessionExports().filter((n) => !own.includes(n));
      return [
        `export { ${passed.join(", ")} } from ${JSON.stringify(SESSION_FILE)};`,
        `export function useConsoleSession() { return globalThis.${SESSION_KEY}; }`,
        `export function useOptionalConsoleSession() { return globalThis.${SESSION_KEY} ?? null; }`,
      ].join("\n");
    },
  };
}

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let Routes;
let Route;
let ApiProvider;
let ConsoleI18n;
let ThemeProvider;
let OnboardingGate;
let sessionLock;
let holdUntilUnlocked;
let stepUpFetch;
let createSessionLock;
let openLockChannel;

before(async () => {
  server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    plugins: [testStrings(), proStub(), sessionStub()],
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
  // Plain Node imports: the module runner leaves these external, so the sources share them.
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ QueryClient, QueryClientProvider } = await import("@tanstack/react-query"));
  ({ MemoryRouter, Routes, Route } = await import("react-router"));
  ({ ApiProvider } = await load("@academorix/api/react"));
  ({ stepUpFetch } = await load("@academorix/api/http"));
  ({ createSessionLock, openLockChannel } = await load("@academorix/web-ui/lock"));
  const i18n = await load("/src/components/i18n/i18n.tsx");
  ConsoleI18n = i18n.ConsoleI18n;
  // English loads on demand (bundle budget): fetched here, so the provider paints at once.
  await i18n.loadCatalog("en");
  ({ ThemeProvider } = await load("/src/components/theme/theme.tsx"));
  // The same module instances root.tsx uses (one module graph).
  ({ sessionLock, holdUntilUnlocked } = await load("/src/functions/session-lock.function.ts"));
  ({ OnboardingGate } = await load("/src/app/root.tsx"));
  Reflect.set(globalThis, SESSION_KEY, {
    status: "ready",
    ended: null,
    me: {
      user: { id: "usr_lock", firstName: "Lena", lastName: "Lock", email: "lena@example.test" },
      activeTenantId: null,
      memberships: [],
      consoleRole: null,
    },
    signIn: async () => ({ ok: false, reason: "unknown" }),
    completeTwoFactor: async () => ({ ok: false, reason: "unknown" }),
    completeDesktopSignIn: async () => ({ ok: false, reason: "unknown" }),
    signOut: async () => undefined,
  });
});

after(async () => {
  sessionLock?.dispose();
  Reflect.deleteProperty(globalThis, SESSION_KEY);
  await server?.close();
});

const h = (...a) => React.createElement(...a);

/** The onboarding routes as router.tsx mounts them (under the app's providers), on /onboarding/personal. */
function renderJourney() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The API client is never called: server rendering does not fetch.
  const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return renderToStaticMarkup(
    h(
      MemoryRouter,
      { initialEntries: ["/onboarding/personal"] },
      h(
        QueryClientProvider,
        { client: qc },
        h(
          ApiProvider,
          { client },
          h(
            ThemeProvider,
            { defaultTheme: "dark" },
            h(
              ConsoleI18n,
              null,
              h(
                Routes,
                null,
                h(
                  Route,
                  { path: "onboarding", element: h(OnboardingGate) },
                  h(Route, { path: "personal", element: h("p", null, "Tell us about you") }),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/** Wait (bounded) for a condition another task makes true: a channel message, a held request. */
async function until(check, what) {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const refusedLocked = () =>
  new Response(
    JSON.stringify({
      code: "permission_denied",
      message: "this session is locked: unlock it to continue",
      details: { fields: [{ field: "code", message: "session_locked" }] },
    }),
    { status: 403, headers: { "content-type": "application/json" } },
  );

test("unlocked, the onboarding route renders the journey's step", () => {
  assert.equal(sessionLock.locked(), false);
  const html = renderJourney();
  assert.match(html, /Tell us about you/);
  assert.doesNotMatch(html, /aria-label="Lock screen"/);
});

test("a request refused while locked shows the lock screen; once unlocked it goes again", async () => {
  const calls = [];
  const answers = [refusedLocked(), new Response(JSON.stringify({ ok: true }), { status: 200 })];
  const inner = async (input, init) => {
    calls.push([input, init?.method]);
    return answers.shift();
  };
  // The transport live.ts builds: the same step-up answer the console's client is given.
  const send = stepUpFetch(inner, { confirm: holdUntilUnlocked });
  let answered = false;
  const held = send("/identity/me/sign-in-history", { method: "GET" }).then((res) => {
    answered = true;
    return res;
  });

  await until(() => sessionLock.locked(), "the refused request to lock the page");
  const locked = renderJourney();
  assert.match(locked, /aria-label="Lock screen"/);
  assert.match(locked, /Lena Lock/);
  assert.doesNotMatch(locked, /Tell us about you/, "nothing of the journey behind the lock screen");

  // Still held: not answered, not sent again, while the page is locked.
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(answered, false);
  assert.equal(calls.length, 1);

  // Unlocked (here, or in another tab: the store says so either way).
  sessionLock.markUnlocked();
  const res = await held;
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [
    ["/identity/me/sign-in-history", "GET"],
    ["/identity/me/sign-in-history", "GET"],
  ]);
  assert.match(renderJourney(), /Tell us about you/);
});

test("a lock made in another console tab shows the lock screen on the onboarding route", async () => {
  const otherTab = createSessionLock({ channel: openLockChannel() });
  try {
    otherTab.lock("idle");
    await until(() => sessionLock.locked(), "the other tab's lock to arrive");
    const html = renderJourney();
    assert.match(html, /aria-label="Lock screen"/);
    assert.doesNotMatch(html, /Tell us about you/);

    otherTab.markUnlocked();
    await until(() => !sessionLock.locked(), "the other tab's unlock to arrive");
    assert.match(renderJourney(), /Tell us about you/);
  } finally {
    otherTab.dispose();
  }
});
