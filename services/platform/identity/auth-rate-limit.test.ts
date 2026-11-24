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

  it("the key comes from the route's own field: an extra phoneNumber never moves an email route out of its cap (ACA-2197)", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true);
    const email = `bypass-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    // Every attempt carries a DIFFERENT phoneNumber: before the fix each one opened a fresh bucket.
    for (let i = 0; i < rule.max; i++)
      expect(
        await run(
          plugin,
          post("/sign-in/email", { email, password: "x", phoneNumber: `+97150000${i}` }),
        ),
      ).toBeUndefined();
    const refused = await run(
      plugin,
      post("/sign-in/email", { email, password: "x", phoneNumber: "+971509999999" }),
    );
    expect((refused as { response: Response }).response.status).toBe(429);
    // The same on the other email routes: magic link, sign-up, reset, verification mail.
    for (const path of [
      "/sign-in/magic-link",
      "/sign-up/email",
      "/request-password-reset",
      "/send-verification-email",
    ]) {
      const r = AUTH_EMAIL_LIMITS[path]!;
      const who = `x-${path.replaceAll("/", "")}-${email}`;
      for (let i = 0; i < r.max; i++)
        expect(
          await run(plugin, post(path, { email: who, phoneNumber: `+9715${i}` })),
        ).toBeUndefined();
      const over = await run(plugin, post(path, { email: who, phoneNumber: "+971500000000" }));
      expect((over as { response: Response }).response.status, path).toBe(429);
    }
  });

  it("a phone route counts the number, formatting never opens a bucket, and an extra email never moves it", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true);
    const rule = AUTH_EMAIL_LIMITS["/phone-number/send-otp"]!;
    expect(rule.field).toBe("phoneNumber");
    for (let i = 0; i < rule.max; i++)
      expect(
        await run(
          plugin,
          post("/phone-number/send-otp", {
            phoneNumber: "+971 50-123 4567",
            email: `e${i}@example.test`,
          }),
        ),
      ).toBeUndefined();
    const refused = await run(
      plugin,
      post("/phone-number/send-otp", { phoneNumber: "+971(50)1234567" }),
    );
    expect((refused as { response: Response }).response.status).toBe(429);
    // Another number is its own bucket.
    expect(
      await run(plugin, post("/phone-number/send-otp", { phoneNumber: "+971509999999" })),
    ).toBeUndefined();
    // A phone route with no phoneNumber has no key, even with an email in the body.
    expect(
      await run(plugin, post("/phone-number/send-otp", { email: "a@example.test" })),
    ).toBeUndefined();
    // An email route with only a phoneNumber has no key either (Better Auth rejects the body).
    expect(
      await run(plugin, post("/sign-in/email", { phoneNumber: "+971500000001" })),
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
