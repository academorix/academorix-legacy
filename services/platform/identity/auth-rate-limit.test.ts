import { readFileSync } from "node:fs";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import {
  hit,
  RATE_LIMITED,
  rateLimitKey,
  WORKER_EGRESS_FACTOR,
  type RateLimitKey,
} from "../../lib/rate-limit";
import {
  AUTH_EMAIL_LIMITS,
  authRateLimitStorage,
  CLIENT_IP_HEADER,
  CODE_TRIES_PER_DAY,
  consumeRolling,
  emailRateLimitPlugin,
  emailRuleFor,
  limitFieldFor,
  mirrorRetryAfter,
  stampClientIp,
} from "./auth-rate-limit";
import { CODE_TRIES_DAILY_KEEP_HOURS, codeTriesDaily, signupAttempts } from "./cache";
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
    async get(k: RateLimitKey) {
      return store.get(id(k));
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
    const plugin = emailRateLimitPlugin(memoryCounter(), true, memoryCounter());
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
    const plugin = emailRateLimitPlugin(memoryCounter(), true, memoryCounter());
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

  it("CR1: a different phoneNumber on each code try does not open a new bucket", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true, memoryCounter());
    const email = `cr1-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email-otp"]!;
    for (let i = 0; i < rule.max; i++)
      expect(
        await run(
          plugin,
          post("/sign-in/email-otp", {
            email,
            otp: String(100000 + i),
            phoneNumber: `+97150${String(1000000 + i)}`,
          }),
        ),
      ).toBeUndefined();
    // The eleventh try, with yet another phone number, is refused: the email is the key.
    const refused = await run(
      plugin,
      post("/sign-in/email-otp", { email, otp: "123456", phoneNumber: "+971509999999" }),
    );
    expect((refused as { response: Response }).response.status).toBe(429);
  });

  it("CR1: each route counts its own field only", () => {
    expect(limitFieldFor("/auth/sign-in/email-otp")).toBe("email");
    expect(limitFieldFor("/auth/sign-in/email")).toBe("email");
    expect(limitFieldFor("/auth/sign-in/magic-link")).toBe("email");
    expect(limitFieldFor("/auth/sign-in/phone-number")).toBe("phone");
    expect(limitFieldFor("/auth/phone-number/send-otp")).toBe("phone");
    expect(limitFieldFor("/auth/phone-number/verify")).toBe("phone");
  });

  it("CR1: a phone route is not opened by an extra email either", async () => {
    const plugin = emailRateLimitPlugin(memoryCounter(), true, memoryCounter());
    const phoneNumber = `+97155${String(Date.now()).slice(-7)}`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/phone-number"]!;
    for (let i = 0; i < rule.max; i++)
      expect(
        await run(
          plugin,
          post("/sign-in/phone-number", {
            phoneNumber,
            password: "x",
            email: `p${i}@example.test`,
          }),
        ),
      ).toBeUndefined();
    const refused = await run(
      plugin,
      post("/sign-in/phone-number", { phoneNumber, password: "x", email: "z@example.test" }),
    );
    expect((refused as { response: Response }).response.status).toBe(429);
  });

  it("CR2: a rolling 24-hour cap of 30 code tries per address", async () => {
    const counter = memoryCounter();
    const day = CODE_TRIES_PER_DAY;
    expect(day.max).toBe(30);
    // Mid-window, with nothing in the previous window: 30 allowed, the 31st refused.
    const start = Math.floor(Date.now() / day.windowMs) * day.windowMs + day.windowMs / 2;
    for (let i = 0; i < day.max; i++)
      expect((await consumeRolling(counter, day, "a@example.test", start)).allowed).toBe(true);
    const refused = await consumeRolling(counter, day, "a@example.test", start);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfter).toBeGreaterThan(0);
    // Another address is its own count.
    expect((await consumeRolling(counter, day, "b@example.test", start)).allowed).toBe(true);
  });

  it("CR2: the previous day's tries still count by the share inside the last 24 hours", async () => {
    const counter = memoryCounter();
    const day = CODE_TRIES_PER_DAY;
    const windowStart = Math.floor(Date.now() / day.windowMs) * day.windowMs;
    // 30 tries late in the previous window.
    for (let i = 0; i < day.max; i++)
      await consumeRolling(counter, day, "c@example.test", windowStart - 60_000);
    // A quarter into the new window, 75% of those 30 (22.5) still count: 7 more are allowed.
    const now = windowStart + day.windowMs / 4;
    let allowed = 0;
    while ((await consumeRolling(counter, day, "c@example.test", now)).allowed) allowed++;
    expect(allowed).toBe(7);
  });

  it("CR2: the code route refuses once the day's tries are spent, even under the 15-minute cap", async () => {
    const counter = memoryCounter();
    const day = memoryCounter();
    const plugin = emailRateLimitPlugin(counter, true, day);
    const email = `cr2-${Date.now()}@example.test`;
    for (let i = 0; i < CODE_TRIES_PER_DAY.max; i++)
      await consumeRolling(day, CODE_TRIES_PER_DAY, email);
    const refused = await run(plugin, post("/sign-in/email-otp", { email, otp: "123456" }));
    expect((refused as { response: Response }).response.status).toBe(429);
    // The magic-link request is not part of the code's daily count.
    expect(await run(plugin, post("/sign-in/magic-link", { email }))).toBeUndefined();
  });

  it("a cache that errors: the typed code is refused, a password route is let through", async () => {
    const broken = {
      async increment() {
        throw new Error("cache down");
      },
      async get() {
        throw new Error("cache down");
      },
    } as unknown as IntKeyspace<RateLimitKey>;
    expect((await consumeRolling(broken, CODE_TRIES_PER_DAY, "a@example.test")).allowed).toBe(true);
    expect(
      (await consumeRolling(broken, CODE_TRIES_PER_DAY, "a@example.test", Date.now(), true))
        .allowed,
    ).toBe(false);
    const plugin = emailRateLimitPlugin(broken, true, memoryCounter());
    const code = await run(
      plugin,
      post("/sign-in/email-otp", { email: "a@example.test", otp: "1" }),
    );
    expect((code as { response: Response }).response.status).toBe(429);
    expect(
      await run(plugin, post("/sign-in/email", { email: "a@example.test", password: "x" })),
    ).toBeUndefined();
  });

  it("N9: the plugin refuses to start without its own day store (fails on a defaulted parameter)", () => {
    expect(() => emailRateLimitPlugin(signupAttempts, true, undefined as never)).toThrow(
      /day store/,
    );
    expect(() => emailRateLimitPlugin(signupAttempts, true, signupAttempts)).toThrow(/day store/);
    expect(() => emailRateLimitPlugin(signupAttempts, true, codeTriesDaily)).not.toThrow();
  });

  it("N9: the day store outlives the rolling estimate's two windows (48 h)", () => {
    expect(CODE_TRIES_DAILY_KEEP_HOURS).toBeGreaterThanOrEqual(48);
  });

  it("N9: a code try through the plugin is counted in the two-day store, never the 2-hour one", async () => {
    const plugin = emailRateLimitPlugin(signupAttempts, true, codeTriesDaily);
    const email = `n9-${Date.now()}@example.test`;
    expect(await run(plugin, post("/sign-in/email-otp", { email, otp: "123456" }))).toBeUndefined();
    const now = Date.now();
    expect(await codeTriesDaily.get(rateLimitKey(CODE_TRIES_PER_DAY, email, now))).toBe(1);
    expect(await signupAttempts.get(rateLimitKey(CODE_TRIES_PER_DAY, email, now))).toBeUndefined();
  });

  it("N9: the day store's expiry and the plugin's wiring are pinned in source (cache.ts, better-auth.ts)", () => {
    // Encore keyspaces cannot be asked their expiry at run time, so the declarations are read.
    const cache = readFileSync(new URL("./cache.ts", import.meta.url), "utf8");
    const decl =
      cache.match(/export const codeTriesDaily = new IntKeyspace[\s\S]*?\}\);/)?.[0] ?? "";
    expect(decl).toMatch(/defaultExpiry:\s*expireInHours\(CODE_TRIES_DAILY_KEEP_HOURS\)/);
    expect(decl).not.toMatch(/identity\/signup\//);
    expect(cache).toMatch(/CODE_TRIES_DAILY_KEEP_HOURS\s*=\s*(4[89]|[5-9]\d|\d{3,})\b/);
    // The plugin is built with the daily store as its third argument.
    const wiring = readFileSync(new URL("./better-auth.ts", import.meta.url), "utf8");
    expect(wiring).toMatch(
      /emailRateLimitPlugin\(\s*signupAttempts,\s*[^,]+,\s*codeTriesDaily\s*\)/,
    );
  });

  it("Z8: the day's code tries live in the two-day keyspace of the real cache, not the 2-hour one", async () => {
    // The real Encore cache, as better-auth.ts wires the plugin: the 15-minute rule in
    // signupAttempts, the daily cap in codeTriesDaily (kept 50 h, cache.ts).
    const plugin = emailRateLimitPlugin(signupAttempts, true, codeTriesDaily);
    const email = `z8-${Date.now()}@example.test`;
    for (let i = 0; i < CODE_TRIES_PER_DAY.max; i++)
      await consumeRolling(codeTriesDaily, CODE_TRIES_PER_DAY, email);
    const refused = await run(plugin, post("/sign-in/email-otp", { email, otp: "123456" }));
    expect((refused as { response: Response }).response.status).toBe(429);
    // The 2-hour store never held the day's count.
    const now = Date.now();
    expect(await signupAttempts.get(rateLimitKey(CODE_TRIES_PER_DAY, email, now))).toBeUndefined();
    expect(await codeTriesDaily.get(rateLimitKey(CODE_TRIES_PER_DAY, email, now))).toBeGreaterThan(
      0,
    );
  });

  it("is off when disabled (local dev) and ignores GETs and bodies without an email", async () => {
    const off = emailRateLimitPlugin(memoryCounter(), false, memoryCounter());
    const on = emailRateLimitPlugin(memoryCounter(), true, memoryCounter());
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
