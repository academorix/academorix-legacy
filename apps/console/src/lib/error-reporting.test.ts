import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => {
  const scope = { setTag: vi.fn() };
  return {
    init: vi.fn(),
    captureException: vi.fn(),
    reactErrorHandler: vi.fn(() => () => undefined),
    scope,
    withScope: vi.fn((fn: (s: typeof scope) => void) => fn(scope)),
  };
});
vi.mock("@sentry/react", () => sentry);

const DSN = "https://publickey@o1.ingest.sentry.io/2";

async function load(dsn: string | undefined) {
  vi.resetModules();
  if (dsn) vi.stubEnv("VITE_SENTRY_DSN", dsn);
  else vi.stubEnv("VITE_SENTRY_DSN", "");
  return import("./error-reporting");
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe("without a DSN", () => {
  it("initialises nothing and reports nothing", async () => {
    const m = await load(undefined);
    expect(m.errorReportingConfigured).toBe(false);
    m.initErrorReporting();
    m.reportError(new Error("x"), { area: "a" });
    m.reportRequestError(new TypeError("x"));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(m.reactRootErrorHandlers()).toEqual({});
  });
});

describe("with a DSN", () => {
  it("initialises with no personal data and scrubbed events", async () => {
    const m = await load(DSN);
    m.initErrorReporting();
    expect(sentry.init).toHaveBeenCalledTimes(1);
    const opts = sentry.init.mock.calls[0]![0] as Record<string, unknown> & {
      beforeSend: (e: unknown) => { user?: unknown };
    };
    expect(opts.dsn).toBe(DSN);
    expect(opts.sendDefaultPii).toBe(false);
    expect(opts.tracesSampleRate).toBe(0);
    expect(opts.replaysSessionSampleRate).toBeUndefined();
    expect(opts.beforeSend({ user: { email: "a@b.c" } }).user).toBeUndefined();
  });

  it("reports a handled error with value-free tags", async () => {
    const m = await load(DSN);
    const err = new Error("boom");
    m.reportError(err, { area: "router" });
    expect(sentry.scope.setTag).toHaveBeenCalledWith("area", "router");
    expect(sentry.captureException).toHaveBeenCalledWith(err);
  });

  it("hands React 19 the Sentry error handlers", async () => {
    const m = await load(DSN);
    const h = m.reactRootErrorHandlers();
    expect(Object.keys(h).sort()).toEqual([
      "onCaughtError",
      "onRecoverableError",
      "onUncaughtError",
    ]);
  });

  it("reports a request fault but not an answer the member can act on", async () => {
    const m = await load(DSN);
    const { HttpApiError } = await import("@academorix/api/http");
    m.reportRequestError(new HttpApiError("unavailable", "x", [], "internal", 500));
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    m.reportRequestError(new HttpApiError("not_found", "x", [], "not_found", 404));
    m.reportRequestError(new HttpApiError("unavailable", "x", [], "network", 0));
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
