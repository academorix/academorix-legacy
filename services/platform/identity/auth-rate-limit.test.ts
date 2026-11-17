import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { hit, RATE_LIMITED, WORKER_EGRESS_FACTOR, type RateLimitKey } from "../../lib/rate-limit";
import {
  AUTH_EMAIL_LIMITS,
  authRateLimitStorage,
  CLIENT_IP_HEADER,
  emailRateLimitPlugin,
  emailRuleFor,
  mirrorRetryAfter,
  stampClientIp,
} from "./auth-rate-limit";
import { signupAttempts } from "./cache";
import { LOOKUP_LIMITS } from "./api";
import { PASSWORD_POLICY_LIMIT } from "./password-policy";

/*
 * Better Auth's `/auth/*` limiter on the shared cache, the address it is keyed on, and the
 * identity public limits that are not covered by signup.test.ts / password-reset.test.ts.
 */

function memoryCounter() {
  const store = new Map<string, number>();
  const id = (k: RateLimitKey) => `${k.bucket}/${k.key}/${k.window}`;
  return {
    async increment(k: RateLimitKey, by: number) {
      const n = (store.get(id(k)) ?? 0) + by;
      store.set(id(k), n);
      return n;
    },
  } as unknown as IntKeyspace<RateLimitKey>;
}

describe("authRateLimitStorage (Better Auth customStorage)", () => {
  it("allows rule.max requests per key and window, then answers retryAfter", async () => {
    const storage = authRateLimitStorage(memoryCounter());
    const rule = { window: 10, max: 3 };
    for (let i = 0; i < 3; i++)
      expect(await storage.consume("203.0.113.5|/sign-in/email", rule)).toEqual({
        allowed: true,
        retryAfter: null,
      });
    const refused = await storage.consume("203.0.113.5|/sign-in/email", rule);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfter).toBeGreaterThanOrEqual(1);
    expect(refused.retryAfter).toBeLessThanOrEqual(10);
    // another client address is its own bucket
    expect((await storage.consume("203.0.113.6|/sign-in/email", rule)).allowed).toBe(true);
  });

  it("counts in the shared cache keyspace", async () => {
    const storage = authRateLimitStorage(signupAttempts);
    const key = `198.51.100.${Math.floor(Math.random() * 250)}|/magic-link`;
    const rule = { window: 60, max: 2 };
    expect((await storage.consume(key, rule)).allowed).toBe(true);
    expect((await storage.consume(key, rule)).allowed).toBe(true);
    expect((await storage.consume(key, rule)).allowed).toBe(false);
  });
});

describe("authRateLimitStorage and the Worker egress address (E2)", () => {
  it("a key `<egress address>|<path>` gets the interim allowance, another address does not", async () => {
    const storage = authRateLimitStorage(memoryCounter());
    const rule = { window: 10, max: 2 };
    const egress = "2a06:98c0:3600::103|/get-session";
    for (let i = 0; i < rule.max * WORKER_EGRESS_FACTOR; i++)
      expect((await storage.consume(egress, rule)).allowed).toBe(true);
    expect((await storage.consume(egress, rule)).allowed).toBe(false);
    for (let i = 0; i < rule.max; i++)
      expect((await storage.consume("203.0.113.5|/get-session", rule)).allowed).toBe(true);
    expect((await storage.consume("203.0.113.5|/get-session", rule)).allowed).toBe(false);
  });
});

describe("stampClientIp", () => {
  it("overwrites a client-sent value with the resolved address", () => {
    const h: IncomingHttpHeaders = {
      "cf-connecting-ip": "203.0.113.20",
      "x-forwarded-for": "198.51.100.77, 10.1.2.3",
      [CLIENT_IP_HEADER]: "1.2.3.4",
    };
    stampClientIp(h);
    expect(h[CLIENT_IP_HEADER]).toBe("203.0.113.20");
  });

  it("drops a client-sent value when no address is known", () => {
    const h: IncomingHttpHeaders = { [CLIENT_IP_HEADER]: "1.2.3.4" };
    stampClientIp(h);
    expect(h[CLIENT_IP_HEADER]).toBeUndefined();
  });
});

describe("identity public limits", () => {
  const ip = () => `192.0.2.${Math.floor(Math.random() * 250)}`;

  it.each([
    ["lookup per address", LOOKUP_LIMITS.email],
    ["lookup per network", LOOKUP_LIMITS.ip],
    ["password policy per network", PASSWORD_POLICY_LIMIT],
  ])("%s: resource_exhausted past the allowance", async (_, rule) => {
    const value = ip();
    const now = Date.now();
    for (let i = 0; i < rule.max; i++) await hit(signupAttempts, rule, value, now);
    await expect(hit(signupAttempts, rule, value, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });

  it("lookup still answers the same shape (no enumeration)", async () => {
    const r = await identity.lookup({ email: `nobody-${Date.now()}@example.test` });
    expect(r.workspaces).toEqual([]);
    // No client secret is set under test: no social provider is offered.
    expect(r.socialProviders).toEqual([]);
  });
});

describe("Better Auth per-address limits (L.6)", () => {
  const post = (path: string, body: unknown) =>
    new Request(`http://api.local/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const run = (plugin: ReturnType<typeof emailRateLimitPlugin>, req: Request) =>
    plugin.onRequest!(req, {} as never);

  it("maps each email route to its rule; other routes are not counted per address", () => {
    expect(emailRuleFor("/auth/sign-in/email")?.bucket).toBe("auth-signin-email");
    expect(emailRuleFor("/auth/sign-in/magic-link")?.bucket).toBe("auth-magic-email");
    expect(emailRuleFor("/auth/request-password-reset")?.bucket).toBe("auth-reset-email");
    // The typed sign-in code is its own route and rule, never the password route's.
    expect(emailRuleFor("/auth/sign-in/email-otp")?.bucket).toBe("auth-code-email");
    expect(emailRuleFor("/auth/sign-in/email")?.bucket).toBe("auth-signin-email");
    expect(emailRuleFor("/auth/two-factor/verify-totp")).toBeNull();
    expect(emailRuleFor("/auth/get-session")).toBeNull();
  });

  it("refuses one address past its allowance with 429 + Retry-After, known or not", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true);
    const email = `stuffing-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    for (let i = 0; i < rule.max; i++)
      expect(await run(plugin, post("/sign-in/email", { email, password: "x" }))).toBeUndefined();
    // case and spacing don't open a new bucket
    const refused = await run(
      plugin,
      post("/sign-in/email", { email: ` ${email.toUpperCase()} ` }),
    );
    const res = (refused as { response: Response }).response;
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({
      code: "resource_exhausted",
      message: RATE_LIMITED,
      details: { fields: [{ field: "code", message: "rate_limited" }] },
    });
    // another address is unaffected
    expect(
      await run(plugin, post("/sign-in/email", { email: `other-${email}`, password: "x" })),
    ).toBeUndefined();
  });

  it("refuses one address past 10 sign-in code tries in 15 minutes, right or wrong", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true);
    const email = `code-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email-otp"]!;
    expect(rule.max).toBe(10);
    for (let i = 0; i < rule.max; i++)
      expect(
        await run(plugin, post("/sign-in/email-otp", { email, otp: String(100000 + i) })),
      ).toBeUndefined();
    const refused = await run(
      plugin,
      post("/sign-in/email-otp", { email: email.toUpperCase(), otp: "123456" }),
    );
    expect((refused as { response: Response }).response.status).toBe(429);
    // The magic-link request (which sends the mail) has its own, separate counter.
    expect(await run(plugin, post("/sign-in/magic-link", { email }))).toBeUndefined();
    // Another address is unaffected.
    expect(
      await run(plugin, post("/sign-in/email-otp", { email: `x-${email}`, otp: "123456" })),
    ).toBeUndefined();
  });

  it("is off when disabled (local dev) and ignores GETs and bodies without an email", async () => {
    const off = emailRateLimitPlugin(memoryCounter(), false);
    const on = emailRateLimitPlugin(memoryCounter(), true);
    for (let i = 0; i < 20; i++)
      expect(
        await run(off, post("/sign-in/magic-link", { email: "a@example.test" })),
      ).toBeUndefined();
    expect(await run(on, new Request("http://api.local/auth/sign-in/email"))).toBeUndefined();
    expect(await run(on, post("/sign-in/email", { token: "x" }))).toBeUndefined();
  });

  it("mirrors Better Auth's X-Retry-After as Retry-After", () => {
    const set: Record<string, unknown> = {};
    const resp = {
      setHeader(name: string, value: unknown) {
        set[name] = value;
        return resp;
      },
    };
    mirrorRetryAfter(resp as never);
    (resp as unknown as ServerResponse).setHeader("X-Retry-After", "12");
    (resp as unknown as ServerResponse).setHeader("content-type", "application/json");
    expect(set).toEqual({
      "Retry-After": "12",
      "X-Retry-After": "12",
      "content-type": "application/json",
    });
  });
});
