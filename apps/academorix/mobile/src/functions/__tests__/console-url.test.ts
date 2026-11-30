import { describe, expect, it, vi } from "vitest";

vi.mock("../config.function", () => ({ APP_ENV: "production" }));

const { CONSOLE_PATHS, consoleLink, consoleSignupUrl, handoffLink } =
  await import("../console-url.function");

describe("handoffLink", () => {
  it("puts the token and the record path in the fragment, never the query", () => {
    const url = new URL(handoffLink({ kind: "invoice", id: "inv_9" }, "tok-1")!);
    expect(url.origin + url.pathname).toBe("https://console.academorix.com/handoff");
    expect(url.search).toBe("");
    const hash = new URLSearchParams(url.hash.slice(1));
    expect(hash.get("token")).toBe("tok-1");
    expect(hash.get("to")).toBe("/finance/invoices?invoice=inv_9");
  });
});

describe("consoleLink", () => {
  it("puts the id in the path and appends the workspace hint", () => {
    expect(consoleLink({ kind: "athlete", id: "ath_01" }, "falcons")).toBe(
      "https://console.academorix.com/people/athletes/ath_01?workspace=falcons",
    );
  });

  it("keeps a path's own query next to the workspace hint", () => {
    expect(consoleLink({ kind: "invoice", id: "inv_9" }, "falcons")).toBe(
      "https://console.academorix.com/finance/invoices?invoice=inv_9&workspace=falcons",
    );
  });

  it("encodes the id and the slug", () => {
    const url = new URL(consoleLink({ kind: "order", id: "a/b?c" }, "x&y")!);
    expect(url.pathname).toBe("/commerce/orders/a%2Fb%3Fc");
    expect(url.searchParams.get("workspace")).toBe("x&y");
  });

  it("maps every target kind to a path with exactly one :id", () => {
    for (const path of Object.values(CONSOLE_PATHS)) expect(path.match(/:id/g)).toHaveLength(1);
  });
});

describe("consoleSignupUrl", () => {
  it("opens the console's sign-up page on the configured console origin", () => {
    expect(consoleSignupUrl()).toBe("https://console.academorix.com/sign-up");
  });

  it("follows EXPO_PUBLIC_CONSOLE_URL when the build sets one", async () => {
    vi.resetModules();
    vi.stubEnv("EXPO_PUBLIC_CONSOLE_URL", "https://staging.console.academorix.com");
    const fresh = await import("../console-url.function");
    expect(fresh.consoleSignupUrl()).toBe("https://staging.console.academorix.com/sign-up");
    vi.unstubAllEnvs();
  });
});
