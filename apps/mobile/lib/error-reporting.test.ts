import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => {
  const scope = { setTag: vi.fn() };
  return {
    init: vi.fn(),
    captureException: vi.fn(),
    getGlobalScope: vi.fn(() => scope),
    withScope: vi.fn((fn: (s: typeof scope) => void) => fn(scope)),
    wrap: vi.fn((c: unknown) => c),
    scope,
  };
});
vi.mock("@sentry/react-native", () => sentry);
vi.mock("expo-updates", () => ({ updateId: "upd_1" }));
vi.mock("./config", () => ({ APP_ENV: "staging" }));

const DSN = "https://publickey@o1.ingest.sentry.io/2";

async function load(dsn: string) {
  vi.resetModules();
  vi.stubEnv("EXPO_PUBLIC_SENTRY_DSN", dsn);
  (globalThis as { __DEV__?: boolean }).__DEV__ = false;
  return import("./error-reporting");
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe("mobile error reporting (ADR 0008, 0012)", () => {
  it("reports nothing without a DSN", async () => {
    const m = await load("");
    expect(m.errorReportingConfigured).toBe(false);
    m.reportError(new Error("x"));
    m.reportRequestError(new TypeError("x"));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("initialises with no personal data and the shared scrub", async () => {
    await load(DSN);
    const opts = sentry.init.mock.calls[0]![0] as Record<string, any>;
    expect(opts.sendDefaultPii).toBe(false);
    expect(opts.attachScreenshot).toBe(false);
    expect(opts.tracesSampleRate).toBe(0);
    expect(opts.environment).toBe("staging");
    const e = opts.beforeSend({
      user: { id: "usr_1" },
      exception: { values: [{ value: "bad ann@example.com ath_7" }] },
    });
    expect(e.user).toBeUndefined();
    expect(e.exception.values[0].value).not.toMatch(/ann@|ath_7/);
    expect(opts.beforeBreadcrumb({ category: "http", message: "GET /x" })).toBeNull();
    expect(
      opts.beforeBreadcrumb({ category: "navigation", data: { to: "/players/ath_7" } }).data.to,
    ).not.toMatch(/ath_7/);
  });

  it("reports a request fault but not an answer the member can act on", async () => {
    const m = await load(DSN);
    const { HttpApiError } = await import("@academorix/api/http");
    m.reportRequestError(new HttpApiError("unavailable", "x", [], "internal", 500));
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect(sentry.scope.setTag).toHaveBeenCalledWith("area", "request");
    m.reportRequestError(new HttpApiError("not_found", "x", [], "not_found", 404));
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
