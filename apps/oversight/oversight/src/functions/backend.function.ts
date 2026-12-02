import {
  composeOversightApi,
  readOversightSwitches,
  type OversightApi,
  type SessionEndReason,
} from "@academorix/oversight-api";

import { failureBus } from "./failure-bus.function";
import { config, isDemo } from "./mode.function";
import { observeReplays } from "./replay.function";

/*
 * The one place the app builds its client, and the only file allowed to import an adapter
 * (scripts/check-no-fixtures.mjs). Screens use the hooks of `@academorix/oversight-api/react` and
 * never know which adapter answers.
 *
 *   VITE_OVERSIGHT_MODE=production     a real server only (`lib/mode.ts`): the data mode is `http` whatever the
 *                                      other variables say, and the fixture, the mock server and the per-domain
 *                                      switches are not reachable, so they are not in the build.
 *
 *   VITE_OVERSIGHT_DATA=fixture|http   fixture (default): the demo on sample data, the fixture adapter
 *                                      loaded by a dynamic import, so it is its own chunk. Each domain
 *                                      may still read `VITE_OVERSIGHT_DATA_<DOMAIN>=http` (package README).
 *                                      http: the real server, every call, and NO fixture code in the build.
 *   VITE_OVERSIGHT_API_URL             the API's base (default `/api`: the page's host proxies it).
 *   VITE_OVERSIGHT_MOCK=1              DEV ONLY, with `VITE_OVERSIGHT_DATA=http`: the page answers its own
 *                                      HTTP calls from the package's mock server (the fixture behind the
 *                                      wire protocol), so the HTTP adapter can be tried in a browser with
 *                                      no backend. Never the production path: `check-no-fixtures --dist`
 *                                      fails a build that has the fixture in it unless the mock is on.
 *
 *   VITE_OVERSIGHT_MOCK_SERVICES=oversight
 *                                      DEV / E2E ONLY, with `VITE_OVERSIGHT_DATA=http`: a hybrid. The routes of
 *                                      the `oversight` service are answered by the package's mock server
 *                                      (the fixture behind the wire protocol, in the page, signed in as the
 *                                      sample official), while the sign-in session's services (`identity`,
 *                                      `tenancy`) are the real ones through the host's `/api` proxy. It is
 *                                      how the Worker, the sign-in and the devices page are tried against a
 *                                      live backend before `services/oversight` exists
 *                                      (`tests/e2e-auth`). The mock is a dynamic import behind this flag, so a
 *                                      build without it holds no fixture, and `check-no-fixtures --dist`
 *                                      treats a build with it like `VITE_OVERSIGHT_MOCK=1`: never deploy one.
 *
 * Both read at build time: `import.meta.env` is replaced by Vite, so the branches of the other mode
 * (and the fixture or the mock server behind them) are not part of the bundle.
 */

export type DataMode = "fixture" | "http";

export const dataMode: DataMode =
  !isDemo || import.meta.env.VITE_OVERSIGHT_DATA === "http" ? "http" : "fixture";

/** The API's base (`VITE_OVERSIGHT_API_URL`, checked in `lib/config.ts`; default `/api`). */
const apiUrl: string = config.apiBaseUrl;

let unauthenticated: (reason: SessionEndReason | undefined) => void = () => undefined;

/**
 * What a 401 on any call does: the app registers it once (`app.tsx`) and the adapter calls it once
 * per burst of 401s. The call itself still rejects.
 */
export function setUnauthenticatedHandler(
  handler: (reason: SessionEndReason | undefined) => void,
): void {
  unauthenticated = handler;
}

function demoStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked storage: demo writes last for this page
  }
}

/** The screen's language for `Accept-Language`: the i18n provider keeps `<html lang>` in step with it. */
const language = () => document.documentElement.lang || undefined;

/** The HTTP adapter is a chunk of its own: a demo build with no domain on http never downloads it. */
const loadHttp = async () =>
  (await import("@academorix/oversight-api/http")).createHttpOversightApi;

/**
 * A `fetch` that also tells the app when the server answers a write with `Idempotency-Replayed: true`
 * (the same intent sent twice, done once: the app says "Already done", `lib/replay.ts`). No screen sees a
 * header: the response is returned untouched.
 */
const watched = (inner: typeof globalThis.fetch): typeof globalThis.fetch =>
  observeReplays(inner, () => failureBus.replayed());

/** The browser's own `fetch`, looked up at each call (a test may replace it). */
const browserFetch: typeof globalThis.fetch = (...args) =>
  Reflect.apply(globalThis.fetch, globalThis, args) as ReturnType<typeof globalThis.fetch>;

const httpOptions = {
  baseUrl: apiUrl,
  fetch: watched(browserFetch),

  language,
  onUnauthenticated: (reason: SessionEndReason | undefined) => unauthenticated(reason),
  // A field the route has no place for is a bug to see while building, not to drop in production.
  strict: import.meta.env.DEV,
};

/**
 * A real backend (also in the hybrid): the sign-in session's services answer in their own shapes
 * (`identity-wire.ts`), and `getSession` is first asked of identity, which owns whether a session exists
 * and why it ended. The package's mock server speaks the contract's own shapes: it has neither.
 */
const realOptions = { ...httpOptions, platformIdentity: true, principalFirst: true };

/**
 * The client of this build. Awaited once, before the first render (`main.tsx`). Production: the real server
 * and nothing else. `loadDemoApi` (the fixture, both mock servers, the per-domain switches) is referenced only
 * from the demo branch, so a production build drops it with the dynamic imports inside it.
 */
export async function loadApi(): Promise<OversightApi> {
  if (!isDemo) return (await loadHttp())(realOptions);
  return loadDemoApi();
}

async function loadDemoApi(): Promise<OversightApi> {
  if (dataMode === "http") {
    const createHttpOversightApi = await loadHttp();
    if (import.meta.env.VITE_OVERSIGHT_MOCK === "1") {
      const { createMockFetch } = await import("@academorix/oversight-api/http/mock-server");
      const mock = createMockFetch({
        basePath: apiUrl,
        fixture: { latencyMs: 120, storage: demoStorage(), idleTimeout: false },
      });
      // A handle for the developer's console: `__oversightMock.cookies.clear()` ends the session as a
      // cookie that expired would, `__oversightMock.server.inject(method, error)` makes a call fail.
      Object.assign(window, { __oversightMock: mock });
      return createHttpOversightApi({ ...httpOptions, fetch: watched(mock) });
    }
    if (import.meta.env.VITE_OVERSIGHT_MOCK_SERVICES === "oversight") {
      const { createMockFetch } = await import("@academorix/oversight-api/http/mock-server");
      const mock = createMockFetch({
        basePath: apiUrl,
        fixture: { latencyMs: 60, storage: null, idleTimeout: false },
      });
      // The sample official's session on the mock side: the real session is the identity service's.
      const officials = (await mock.server.api.demo?.listDemoOfficials()) ?? [];
      if (officials[0])
        await mock.server.api.demo?.signInAs({
          officialId: officials[0].id,
          idempotencyKey: "hybrid-sign-in",
        });
      const [name = "", value = ""] = mock.server.issueSession("official").split("=");
      mock.cookies.set(name, value);
      return createHttpOversightApi({
        ...realOptions,
        services: { oversight: watched(mock) },
      });
    }
    return createHttpOversightApi(realOptions);
  }
  const { createFixtureOversightApi } = await import("@academorix/oversight-api/fixture");
  const switches = readOversightSwitches(import.meta.env);
  const fixture = createFixtureOversightApi({ storage: demoStorage(), idleTimeout: false });
  // No domain on http (the demo): the fixture answers everything and the HTTP adapter is never loaded.
  if (!Object.values(switches).includes("http")) return fixture;
  const createHttpOversightApi = await loadHttp();
  // The idle lifetime is off for the demo until the shell sends the keep-alive on the person's
  // activity (`useExtendSession`, a later wave): a person reading the wall must not be signed
  // out. The absolute lifetime (12 hours) applies.
  return composeOversightApi({ fixture, http: createHttpOversightApi(realOptions) }, switches);
}
