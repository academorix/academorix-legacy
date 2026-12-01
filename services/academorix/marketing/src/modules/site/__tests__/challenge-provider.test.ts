import { afterEach, describe, expect, it, vi } from "vitest";

import {
  challengeProvider,
  fakeChallenge,
  overrideChallengeProvider,
  restoreChallengeProviders,
  turnstile,
} from "../functions/challenge-provider.function";

/*
 * The visitor check's provider port (ADR 0017): the recording fake, the override seam, and the real
 * adapter against a stubbed network (no call to Cloudflare, no secret: the key here is a placeholder).
 */

afterEach(() => {
  restoreChallengeProviders();
  vi.unstubAllGlobals();
});

describe("the visitor check provider", () => {
  it("is none without a secret (the caller decides) and the real one with it", () => {
    expect(challengeProvider(null)).toBeNull();
    expect(challengeProvider("")).toBeNull();
    expect(challengeProvider("placeholder")?.id).toBe("turnstile");
  });

  it("the fake records every check, passes the token it is told to and fails the next on request", async () => {
    const c = fakeChallenge((t) => t === "good");
    const p = challengeProvider(null)!;
    expect(p.id).toBe("fake");
    c.assertNothingChecked();
    expect(await p.verify({ token: "good", ip: "203.0.113.7" })).toBe(true);
    expect(await p.verify({ token: "bad", ip: "203.0.113.8" })).toBe(false);
    c.failNext();
    expect(await p.verify({ token: "good", ip: "203.0.113.7" })).toBe(false);
    expect(await p.verify({ token: "good", ip: "203.0.113.7" })).toBe(true);
    expect(c.sent()).toHaveLength(4);
    c.assertChecked({ token: "bad", ip: "203.0.113.8" });
    expect(() => c.assertChecked({ token: "never" })).toThrow();
    c.restore();
    expect(challengeProvider(null)).toBeNull();
  });

  it("an installed provider wins and restore puts the real one back", async () => {
    overrideChallengeProvider({ id: "fake", verify: async () => true });
    expect(challengeProvider("placeholder")?.id).toBe("fake");
    restoreChallengeProviders();
    expect(challengeProvider("placeholder")?.id).toBe("turnstile");
  });

  it("the real adapter sends the secret and the token, never the address (ACA-2952), and fails closed", async () => {
    const calls: URLSearchParams[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: URLSearchParams }) => {
        calls.push(init.body);
        return { ok: true, json: async () => ({ success: init.body.get("response") === "ok" }) };
      }),
    );
    const real = turnstile("placeholder-secret");
    expect(await real.verify({ token: "ok", ip: "203.0.113.9" })).toBe(true);
    expect(calls[0]!.get("secret")).toBe("placeholder-secret");
    expect([...calls[0]!.keys()]).toEqual(["secret", "response"]);
    expect(calls[0]!.has("remoteip")).toBe(false);
    expect(calls[0]!.toString()).not.toContain("203.0.113.9");
    expect(await real.verify({ token: "ok", ip: "unknown" })).toBe(true);
    expect(calls[1]!.has("remoteip")).toBe(false);
    expect(await real.verify({ token: "nope", ip: "203.0.113.9" })).toBe(false);
    // No token, an oversized token, an error answer and a thrown network error all fail the visitor.
    expect(await real.verify({ token: "", ip: "203.0.113.9" })).toBe(false);
    expect(await real.verify({ token: "x".repeat(2049), ip: "203.0.113.9" })).toBe(false);
    expect(calls).toHaveLength(3);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    expect(await real.verify({ token: "ok", ip: "203.0.113.9" })).toBe(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("down"))),
    );
    expect(await real.verify({ token: "ok", ip: "203.0.113.9" })).toBe(false);
  });
});
