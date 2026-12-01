import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { magicLink, phoneNumber } from "better-auth/plugins";
import type { IntKeyspace } from "encore.dev/storage/cache";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import {
  hit,
  overrideRateLimitClock,
  RATE_LIMITED,
  rateLimitKey,
  WORKER_EGRESS_FACTOR,
  type RateLimitKey,
} from "#lib/rate-limit";
import { testSlug } from "#lib/testing";
import {
  AUTH_EMAIL_LIMITS,
  authRateLimitStorage,
  capPhoneSendGlobal,
  CLIENT_IP_HEADER,
  consumePhoneSend,
  PHONE_PAIR_ADMITTED,
  PHONE_PAIR_DECIDING_RETRY,
  PHONE_PAIR_REFUSED,
  emailRateLimitPlugin,
  emailRuleFor,
  mirrorRetryAfter,
  PHONE_PASSWORD_RESET_PATHS,
  PHONE_SEND_GLOBAL_LIMIT,
  PHONE_SEND_USER_LIMITS,
  stampClientIp,
} from "../services/auth-rate-limit.service";
import { createAuthForTest, getAuth } from "../services/better-auth.service";
import { phoneSendUserAttempts, signupAttempts } from "../../../infra/cache";
import { isE164 } from "../services/phone-verify.service";
import { LOOKUP_LIMITS } from "../actions/api.action";
import { PASSWORD_POLICY_LIMIT } from "../actions/password-policy.action";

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
    async delete(...keys: RateLimitKey[]) {
      return keys.filter((k) => store.delete(id(k))).length;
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
  // A Better Auth instance with the plugin, the phone plugin and nothing else: every request goes through the real
  // `auth.handler` (router, body parsing for JSON and form bodies, hooks, the route itself).
  function testAuth(
    counter: IntKeyspace<RateLimitKey>,
    opts: { enabled?: boolean; onVerify?: (phone: string) => void } = {},
  ) {
    return betterAuth({
      baseURL: "http://api.local",
      basePath: "/auth",
      secret: "aca-2197-test-only-secret-aca-2197-test-only-secret",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      rateLimit: { enabled: false },
      logger: { disabled: true },
      plugins: [
        emailRateLimitPlugin(counter, opts.enabled ?? true),
        magicLink({ sendMagicLink: async () => {} }),
        phoneNumber({
          phoneNumberValidator: isE164,
          sendOTP: async () => {},
          verifyOTP: async ({ phoneNumber: to }) => {
            opts.onVerify?.(to);
            return false;
          },
        }),
      ],
    });
  }
  type TestAuth = ReturnType<typeof testAuth>;
  const json = (path: string, body: unknown) =>
    new Request(`http://api.local/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const form = (path: string, fields: Record<string, string>) =>
    new Request(`http://api.local/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });
  /** The status, and the body's code when the request was refused by a limit. */
  const send = async (auth: TestAuth, req: Request) => {
    const res = await auth.handler(req);
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as { code?: string } | null;
    return { status: res.status, code: body?.code, res };
  };
  const limited = async (auth: TestAuth, req: Request) => {
    const r = await send(auth, req);
    return r.status === 429 && r.code === "resource_exhausted";
  };

  it("maps each email route to its rule; other routes are not counted per address", () => {
    expect(emailRuleFor("/auth/sign-in/email")?.bucket).toBe("auth-signin-email");
    expect(emailRuleFor("/auth/sign-in/magic-link")?.bucket).toBe("auth-magic-email");
    expect(emailRuleFor("/auth/request-password-reset")?.bucket).toBe("auth-reset-email");
    expect(emailRuleFor("/auth/two-factor/verify-totp")).toBeNull();
    expect(emailRuleFor("/auth/get-session")).toBeNull();
  });

  it("refuses one address past its allowance with 429 + Retry-After, known or not", async () => {
    const auth = testAuth(memoryCounter());
    const email = `stuffing-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    for (let i = 0; i < rule.max; i++)
      expect(await send(auth, json("/sign-in/email", { email, password: "x" }))).toMatchObject({
        status: 401,
      });
    // case and spacing don't open a new bucket
    const { res } = await send(
      auth,
      json("/sign-in/email", { email: ` ${email.toUpperCase()} `, password: "x" }),
    );
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({
      code: "resource_exhausted",
      message: RATE_LIMITED,
      details: { fields: [{ field: "code", message: "rate_limited" }] },
    });
    // another address is unaffected
    expect(
      await limited(auth, json("/sign-in/email", { email: `other-${email}`, password: "x" })),
    ).toBe(false);
  });

  it("a form-encoded body is counted like JSON, in the same bucket: sign-in and sign-up (ACA-2197)", async () => {
    const auth = testAuth(memoryCounter());
    const email = `form-${Date.now()}@example.test`;
    const signIn = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    // JSON and form attempts alternate: each one is counted against the one email.
    for (let i = 0; i < signIn.max; i++) {
      const req =
        i % 2
          ? form("/sign-in/email", { email, password: `guess-${i}` })
          : json("/sign-in/email", { email, password: `guess-${i}` });
      expect(await send(auth, req)).toMatchObject({ status: 401 });
    }
    expect(await limited(auth, form("/sign-in/email", { email, password: "guess" }))).toBe(true);
    // A form request alone fills the bucket too, and the address is folded the same way.
    const other = `form-only-${email}`;
    for (let i = 0; i < signIn.max; i++)
      expect(
        await limited(auth, form("/sign-in/email", { email: other.toUpperCase(), password: "x" })),
      ).toBe(false);
    expect(await limited(auth, form("/sign-in/email", { email: other, password: "x" }))).toBe(true);
    // Sign-up accepts the form encoding too.
    const signUp = AUTH_EMAIL_LIMITS["/sign-up/email"]!;
    const newcomer = `form-signup-${email}`;
    for (let i = 0; i < signUp.max; i++)
      expect(
        await limited(auth, form("/sign-up/email", { email: newcomer, password: "x", name: "N" })),
      ).toBe(false);
    expect(
      await limited(auth, form("/sign-up/email", { email: newcomer, password: "x", name: "N" })),
    ).toBe(true);
  });

  it("the key comes from the route's own field: an extra phoneNumber never moves an email route out of its cap (ACA-2197)", async () => {
    const auth = testAuth(memoryCounter());
    const email = `bypass-${Date.now()}@example.test`;
    const rule = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    // Every attempt carries a DIFFERENT phoneNumber: before the fix each one opened a fresh bucket.
    for (let i = 0; i < rule.max; i++)
      expect(
        await limited(
          auth,
          json("/sign-in/email", { email, password: "x", phoneNumber: `+97150000000${i}` }),
        ),
      ).toBe(false);
    expect(
      await limited(
        auth,
        json("/sign-in/email", { email, password: "x", phoneNumber: "+971509999999" }),
      ),
    ).toBe(true);
    // The same on the other email routes: magic link, sign-up, reset, verification mail.
    for (const path of [
      "/sign-in/magic-link",
      "/sign-up/email",
      "/request-password-reset",
      "/send-verification-email",
    ]) {
      const r = AUTH_EMAIL_LIMITS[path]!;
      const who = `x-${path.replaceAll("/", "")}-${email}`;
      const body = (i: number) => ({
        email: who,
        name: "N",
        password: "x",
        phoneNumber: `+97150000000${i}`,
      });
      for (let i = 0; i < r.max; i++)
        expect(await limited(auth, json(path, body(i))), path).toBe(false);
      expect(await limited(auth, json(path, body(9))), path).toBe(true);
    }
  });

  it("a phone route counts the E.164 number; anything else is refused and never opens a bucket (ACA-2197)", async () => {
    const auth = testAuth(memoryCounter());
    const number = "+971501234567";
    // Formatting, the 00 prefix, a national number, an invisible character, a padded number: refused as Better Auth
    // refuses them on sign-in, and not counted.
    for (const variant of [
      "+971 50-123 4567",
      "+971(50)1234567",
      "00971501234567",
      "0501234567",
      "+971501234567​",
      " +971501234567",
    ])
      expect(
        await send(auth, json("/phone-number/send-otp", { phoneNumber: variant })),
      ).toMatchObject({
        status: 400,
        code: "INVALID_PHONE_NUMBER",
      });
    const rule = AUTH_EMAIL_LIMITS["/phone-number/send-otp"]!;
    expect(rule.field).toBe("phoneNumber");
    // The number still has its whole allowance, and an extra email never moves it.
    for (let i = 0; i < rule.max; i++)
      expect(
        await send(
          auth,
          json("/phone-number/send-otp", { phoneNumber: number, email: `e${i}@example.test` }),
        ),
      ).toMatchObject({ status: 200 });
    expect(await limited(auth, json("/phone-number/send-otp", { phoneNumber: number }))).toBe(true);
    // Another number is its own bucket.
    expect(
      await limited(auth, json("/phone-number/send-otp", { phoneNumber: "+971509999999" })),
    ).toBe(false);
    // A phone route with no phoneNumber has no key, even with an email in the body.
    expect(await limited(auth, json("/phone-number/send-otp", { email: "a@example.test" }))).toBe(
      false,
    );
  });

  it("/phone-number/verify: only an E.164 number reaches the code check, and one number is one bucket (ACA-2197)", async () => {
    const checked: string[] = [];
    const auth = testAuth(memoryCounter(), { onVerify: (p) => checked.push(p) });
    const number = "+971501234568";
    for (const variant of ["00971501234568", "+971 50 123 4568", "+971501234568​"])
      expect(
        await send(auth, json("/phone-number/verify", { phoneNumber: variant, code: "123456" })),
      ).toMatchObject({ status: 400, code: "INVALID_PHONE_NUMBER" });
    expect(checked).toEqual([]);
    const rule = AUTH_EMAIL_LIMITS["/phone-number/verify"]!;
    for (let i = 0; i < rule.max; i++)
      expect(
        await limited(
          auth,
          json("/phone-number/verify", {
            phoneNumber: number,
            code: String(100000 + i),
            email: `v${i}@example.test`,
          }),
        ),
      ).toBe(false);
    expect(checked).toHaveLength(rule.max);
    expect(
      await limited(auth, json("/phone-number/verify", { phoneNumber: number, code: "999999" })),
    ).toBe(true);
    expect(checked).toHaveLength(rule.max);
  });

  it("/sign-in/phone-number: a varying email never moves the number's cap", async () => {
    const auth = testAuth(memoryCounter());
    const number = "+971501234569";
    const rule = AUTH_EMAIL_LIMITS["/sign-in/phone-number"]!;
    for (let i = 0; i < rule.max; i++)
      expect(
        await limited(
          auth,
          json("/sign-in/phone-number", {
            phoneNumber: number,
            password: "x",
            email: `p${i}@example.test`,
          }),
        ),
      ).toBe(false);
    expect(
      await limited(auth, json("/sign-in/phone-number", { phoneNumber: number, password: "x" })),
    ).toBe(true);
  });

  it("the phone-number password reset is switched off, limits on or off (ACA-2197)", async () => {
    for (const enabled of [true, false]) {
      const auth = testAuth(memoryCounter(), { enabled });
      expect(PHONE_PASSWORD_RESET_PATHS).toEqual([
        "/phone-number/request-password-reset",
        "/phone-number/reset-password",
      ]);
      expect(
        (
          await send(
            auth,
            json("/phone-number/request-password-reset", { phoneNumber: "+971501234567" }),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await send(
            auth,
            json("/phone-number/reset-password", {
              phoneNumber: "+971501234567",
              otp: "123456",
              newPassword: "a-long-new-password",
            }),
          )
        ).status,
      ).toBe(404);
    }
  });

  it("is off when disabled (local dev), and ignores bodies without an address and our own api calls", async () => {
    const off = testAuth(memoryCounter(), { enabled: false });
    for (let i = 0; i < 20; i++)
      expect(
        await limited(off, form("/sign-in/email", { email: "a@example.test", password: "x" })),
      ).toBe(false);
    const on = testAuth(memoryCounter());
    for (let i = 0; i < 20; i++)
      expect(await limited(on, json("/sign-in/email", { token: "x" }))).toBe(false);
    // auth.api.* (identity's own wrappers, which have their own limits) is not an HTTP request: not counted here.
    for (let i = 0; i < 12; i++)
      await expect(
        on.api.signInEmail({ body: { email: "api@example.test", password: "x" } }),
      ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("through identity's own Better Auth (deployed limits on): form-encoded sign-in and sign-up are counted, and the phone reset is off (ACA-2197)", async () => {
    const auth = createAuthForTest({ limits: true });
    const base = `${auth.options.baseURL}${auth.options.basePath}`;
    // A new network for every request, as a stuffing run spread over many networks: only the per-address cap applies.
    const net = () =>
      `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const post = (path: string, body: string, type: string) =>
      auth.handler(
        new Request(`${base}${path}`, {
          method: "POST",
          headers: { "content-type": type, [CLIENT_IP_HEADER]: net() },
          body,
        }),
      );
    const formPost = (path: string, fields: Record<string, string>) =>
      post(path, new URLSearchParams(fields).toString(), "application/x-www-form-urlencoded");
    const codeOf = async (res: Response) =>
      (
        (await res
          .clone()
          .json()
          .catch(() => null)) as { code?: string } | null
      )?.code;

    const email = `real-form-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
    const signIn = AUTH_EMAIL_LIMITS["/sign-in/email"]!;
    for (let i = 0; i < signIn.max; i++) {
      // A wrong password (401), then the per-account lockout (429 SIGN_IN_LOCKED): never the per-address cap yet.
      const res = await formPost("/sign-in/email", { email, password: `guess-${i}` });
      expect([401, 429], `attempt ${i}`).toContain(res.status);
      expect(await codeOf(res), `attempt ${i}`).not.toBe("resource_exhausted");
    }
    const over = await formPost("/sign-in/email", { email, password: "guess" });
    expect(over.status).toBe(429);
    expect(await codeOf(over)).toBe("resource_exhausted");
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);

    const newcomer = `real-signup-${email}`;
    const signUp = AUTH_EMAIL_LIMITS["/sign-up/email"]!;
    for (let i = 0; i < signUp.max; i++) {
      const res = await formPost("/sign-up/email", { email: newcomer, password: "x", name: "N" });
      expect(await codeOf(res), `sign-up ${i}`).not.toBe("resource_exhausted");
    }
    const overSignUp = await formPost("/sign-up/email", {
      email: newcomer,
      password: "x",
      name: "N",
    });
    expect(overSignUp.status).toBe(429);
    expect(await codeOf(overSignUp)).toBe("resource_exhausted");

    for (const path of PHONE_PASSWORD_RESET_PATHS)
      expect(
        (await post(path, JSON.stringify({ phoneNumber: "+971501234567" }), "application/json"))
          .status,
        path,
      ).toBe(404);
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

describe("per-user caps on /phone-number/send-otp (ACA-2221)", () => {
  /** A random E.164 UAE mobile number, so runs never share a per-number bucket. */
  const anyNumber = () => `+97155${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const net = () =>
    `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

  it("5 codes an hour per user, whatever the number; another user and the next hour are unaffected", async () => {
    const counter = memoryCounter();
    const now = Date.UTC(2026, 10, 24, 10, 15);
    const { codes } = PHONE_SEND_USER_LIMITS;
    expect(codes.max).toBe(5);
    for (let i = 0; i < codes.max; i++)
      expect(await consumePhoneSend(counter, "u1", anyNumber(), undefined, now)).toEqual({
        allowed: true,
      });
    const refused = await consumePhoneSend(counter, "u1", anyNumber(), undefined, now);
    expect(refused).toMatchObject({ allowed: false, cap: "codes" });
    // 45 minutes left in the clock hour.
    expect(refused.allowed === false && refused.retryAfter).toBe(45 * 60);
    expect((await consumePhoneSend(counter, "u2", anyNumber(), undefined, now)).allowed).toBe(true);
    expect(
      (await consumePhoneSend(counter, "u1", anyNumber(), undefined, now + 60 * 60_000)).allowed,
    ).toBe(true);
  });

  it("10 distinct numbers a day per user; a number already counted today is not counted again, a refused one stays refused", async () => {
    const counter = memoryCounter();
    // The hourly cap out of the way, to reach the daily one.
    const limits = {
      ...PHONE_SEND_USER_LIMITS,
      codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
    };
    expect(PHONE_SEND_USER_LIMITS.numbers.max).toBe(10);
    const now = Date.UTC(2026, 10, 24, 10, 0);
    const numbers = Array.from({ length: 10 }, anyNumber);
    for (const n of numbers)
      expect((await consumePhoneSend(counter, "u1", n, limits, now)).allowed).toBe(true);
    // Asking again for numbers already counted today is fine (a resend).
    for (const n of numbers.slice(0, 3))
      expect((await consumePhoneSend(counter, "u1", n, limits, now)).allowed).toBe(true);
    const eleventh = anyNumber();
    expect(await consumePhoneSend(counter, "u1", eleventh, limits, now)).toMatchObject({
      allowed: false,
      cap: "numbers",
    });
    // Refused once, refused again: the refusal did not mark it as counted.
    expect(await consumePhoneSend(counter, "u1", eleventh, limits, now)).toMatchObject({
      allowed: false,
      cap: "numbers",
    });
    expect((await consumePhoneSend(counter, "u1", numbers[0]!, limits, now)).allowed).toBe(true);
    expect((await consumePhoneSend(counter, "u2", eleventh, limits, now)).allowed).toBe(true);
    expect(
      (await consumePhoneSend(counter, "u1", eleventh, limits, now + 24 * 60 * 60_000)).allowed,
    ).toBe(true);
  });

  /** A counter whose increments fail for the given buckets (all of them when none are given): a cache outage. */
  function failingCounter(buckets?: string[]) {
    const ok = memoryCounter();
    return {
      async increment(k: RateLimitKey, by: number) {
        if (!buckets || buckets.includes(k.bucket)) throw new Error("cache unavailable");
        return ok.increment(k, by);
      },
      async delete(...keys: RateLimitKey[]) {
        return ok.delete(...keys);
      },
    } as unknown as IntKeyspace<RateLimitKey>;
  }

  it("fails closed: a cache error refuses the send, whichever count it hits, tagged `unavailable` (ACA-2225)", async () => {
    for (const buckets of [
      undefined,
      [PHONE_SEND_USER_LIMITS.codes.bucket],
      [PHONE_SEND_USER_LIMITS.seen.bucket],
      [PHONE_SEND_USER_LIMITS.numbers.bucket],
    ]) {
      const d = await consumePhoneSend(failingCounter(buckets), "u1", anyNumber());
      expect(d.allowed, String(buckets)).toBe(false);
      // Never `codes` or `numbers`: the alert tells an outage from abuse by this tag.
      expect(d.allowed === false && d.cap, String(buckets)).toBe("unavailable");
      expect(d.allowed === false && d.retryAfter, String(buckets)).toBeGreaterThan(0);
    }
  });

  it("Retry-After says how long a refusal lasts: a double tap waits a moment, a number refused for the day until midnight (ACA-2225)", async () => {
    const counter = memoryCounter();
    const limits = {
      ...PHONE_SEND_USER_LIMITS,
      codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
    };
    // 22:00 UTC: two hours to midnight.
    const now = Date.UTC(2026, 10, 26, 22, 0);
    // A parallel request has counted this pair and is still deciding it (a double tap).
    const tapped = anyNumber();
    await counter.increment(rateLimitKey(limits.seen, `u1|${tapped}`, now), 1);
    expect(await consumePhoneSend(counter, "u1", tapped, limits, now)).toEqual({
      allowed: false,
      cap: "numbers",
      retryAfter: PHONE_PAIR_DECIDING_RETRY,
    });
    // The day's numbers full: a new number is refused until midnight, and so is every later try for it.
    for (let i = 0; i < limits.numbers.max; i++)
      expect((await consumePhoneSend(counter, "u1", anyNumber(), limits, now)).allowed).toBe(true);
    const late = anyNumber();
    for (let i = 0; i < 2; i++)
      expect(await consumePhoneSend(counter, "u1", late, limits, now), `try ${i}`).toEqual({
        allowed: false,
        cap: "numbers",
        retryAfter: 2 * 60 * 60,
      });
    // The markers sit apart from each other and from a day of ordinary increments.
    const dayOfIncrements = 24 * PHONE_SEND_USER_LIMITS.codes.max;
    expect(PHONE_PAIR_REFUSED).toBeGreaterThan(dayOfIncrements);
    expect(PHONE_PAIR_ADMITTED).toBeGreaterThan(PHONE_PAIR_REFUSED + dayOfIncrements);
  });

  it("a lost reply on the pair's own count does not refuse the number for the day; a pair that cannot be cleared says midnight (ACA-2225)", async () => {
    const limits = {
      ...PHONE_SEND_USER_LIMITS,
      codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
    };
    // 22:15 UTC: 45 minutes to the end of the hour, 105 to midnight.
    const now = Date.UTC(2026, 10, 26, 22, 15);
    /** The pair's first increment lands, but its reply is lost once; deletes fail too when asked. */
    function lostReply(deleteFails: boolean) {
      const inner = memoryCounter();
      let lost = false;
      return {
        async increment(k: RateLimitKey, by: number) {
          const n = await inner.increment(k, by);
          if (!lost && k.bucket === limits.seen.bucket && by === 1) {
            lost = true;
            throw new Error("reply lost");
          }
          return n;
        },
        async delete(...keys: RateLimitKey[]) {
          if (deleteFails) throw new Error("cache unavailable");
          return inner.delete(...keys);
        },
      } as unknown as IntKeyspace<RateLimitKey>;
    }
    const cleared = lostReply(false);
    const number = anyNumber();
    expect(await consumePhoneSend(cleared, "u1", number, limits, now)).toEqual({
      allowed: false,
      cap: "unavailable",
      retryAfter: 45 * 60,
    });
    // The pair was cleared: the next try decides afresh and passes, and a resend after it passes too.
    expect((await consumePhoneSend(cleared, "u1", number, limits, now)).allowed).toBe(true);
    expect((await consumePhoneSend(cleared, "u1", number, limits, now)).allowed).toBe(true);
    // The cache fails again on the clearing: the number is refused for the day, and the answer says so.
    expect(await consumePhoneSend(lostReply(true), "u1", anyNumber(), limits, now)).toEqual({
      allowed: false,
      cap: "unavailable",
      retryAfter: 105 * 60,
    });
  });

  it("a cache error mid-decision does not leave the number refused for the day (ACA-2231)", async () => {
    const limits = {
      ...PHONE_SEND_USER_LIMITS,
      codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
    };
    const now = Date.UTC(2026, 10, 26, 9, 0);
    // The cache fails once on the step named, right after the pair was counted, then recovers.
    function flakyOnce(step: "numbers" | "admit") {
      const inner = memoryCounter();
      let failed = false;
      const counter = {
        async increment(k: RateLimitKey, by: number) {
          const trip =
            step === "numbers"
              ? k.bucket === limits.numbers.bucket && by === 1
              : k.bucket === limits.seen.bucket && by === PHONE_PAIR_ADMITTED;
          if (trip && !failed) {
            failed = true;
            throw new Error("cache unavailable");
          }
          return inner.increment(k, by);
        },
        async delete(...keys: RateLimitKey[]) {
          return inner.delete(...keys);
        },
      } as unknown as IntKeyspace<RateLimitKey>;
      return { counter, inner };
    }
    for (const step of ["numbers", "admit"] as const) {
      const { counter, inner } = flakyOnce(step);
      const number = anyNumber();
      expect(await consumePhoneSend(counter, "u1", number, limits, now), step).toMatchObject({
        allowed: false,
        cap: "unavailable",
      });
      // The next try decides afresh and passes, and a resend after it passes too.
      expect((await consumePhoneSend(counter, "u1", number, limits, now)).allowed, step).toBe(true);
      expect((await consumePhoneSend(counter, "u1", number, limits, now)).allowed, step).toBe(true);
      // The failed attempt gave its daily slot back: one number counted, not two.
      expect(await inner.increment(rateLimitKey(limits.numbers, "u1", now), 0), step).toBe(1);
    }
  });

  it("parallel sends to a new number at the daily cap: none passes (memory counter that interleaves, and the real cache)", async () => {
    const limits = {
      ...PHONE_SEND_USER_LIMITS,
      codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
    };
    // Every increment yields first, so parallel requests interleave between their reads and writes.
    const inner = memoryCounter();
    const interleaving = {
      async increment(k: RateLimitKey, by: number) {
        await new Promise((r) => setTimeout(r, Math.random() * 5));
        return inner.increment(k, by);
      },
      async delete(...keys: RateLimitKey[]) {
        return inner.delete(...keys);
      },
    } as unknown as IntKeyspace<RateLimitKey>;
    // One pinned instant for every count, a second before midnight UTC on purpose: read from the wall clock, a run
    // that straddled a window boundary counted its sends in two windows and failed (ACA-2225).
    const now = Date.UTC(2026, 10, 26, 23, 59, 59);
    for (const counter of [interleaving, phoneSendUserAttempts]) {
      const user = `par-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
      const numbers = Array.from({ length: limits.numbers.max }, anyNumber);
      for (const n of numbers)
        expect((await consumePhoneSend(counter, user, n, limits, now)).allowed).toBe(true);
      const fresh = anyNumber();
      const tries = await Promise.all(
        [1, 2, 3].map(() => consumePhoneSend(counter, user, fresh, limits, now)),
      );
      expect(tries.filter((t) => t.allowed)).toHaveLength(0);
      // Parallel resends of an admitted number all pass, and a refused number stays refused.
      const resends = await Promise.all(
        [1, 2, 3].map(() => consumePhoneSend(counter, user, numbers[0]!, limits, now)),
      );
      expect(resends.every((t) => t.allowed)).toBe(true);
      expect((await consumePhoneSend(counter, user, fresh, limits, now)).allowed).toBe(false);
    }
    expect(PHONE_PAIR_ADMITTED).toBeGreaterThan(24 * PHONE_SEND_USER_LIMITS.codes.max);
  });

  describe("platform-wide hourly ceiling on paid sends (ACA-2225)", () => {
    afterAll(() => overrideRateLimitClock(null));
    const rule = { ...PHONE_SEND_GLOBAL_LIMIT, max: 3 };
    const on = (userId?: string) => ({
      enabled: true,
      fromHttp: true,
      ...(userId ? { userId } : {}),
    });
    /** The error a call threw, or null when it went through. */
    const refusalOf = (p: Promise<void>) =>
      p.then(
        () => null,
        (e: unknown) =>
          e as {
            status?: string;
            body?: { code?: string };
            headers?: ConstructorParameters<typeof Headers>[0];
          },
      );

    it("is 500 codes per clock hour", () => {
      expect(PHONE_SEND_GLOBAL_LIMIT).toMatchObject({ max: 500, windowMs: 60 * 60_000 });
      expect(PHONE_SEND_GLOBAL_LIMIT.sliding).toBeFalsy();
    });

    it("counts every caller, signed in or not, in one bucket; past the budget it is 429 resource_exhausted until the hour ends", async () => {
      const counter = memoryCounter();
      const now = Date.UTC(2026, 10, 24, 10, 15);
      overrideRateLimitClock(() => now);
      expect(await refusalOf(capPhoneSendGlobal(counter, on("u1"), rule))).toBeNull();
      expect(await refusalOf(capPhoneSendGlobal(counter, on("u2"), rule))).toBeNull();
      expect(await refusalOf(capPhoneSendGlobal(counter, on(), rule))).toBeNull();
      const refused = await refusalOf(capPhoneSendGlobal(counter, on("u3"), rule));
      expect(refused).toMatchObject({
        status: "TOO_MANY_REQUESTS",
        body: { code: "resource_exhausted" },
      });
      // 45 minutes left in the clock hour.
      expect(new Headers(refused?.headers).get("retry-after")).toBe(String(45 * 60));
      // The next hour has a fresh budget.
      overrideRateLimitClock(() => now + 60 * 60_000);
      expect(await refusalOf(capPhoneSendGlobal(counter, on("u3"), rule))).toBeNull();
    });

    it("is not counted with the limits off or outside HTTP; a cache error lets the send through (the per-user cap fails closed)", async () => {
      const counter = memoryCounter();
      const none = { ...rule, max: 0 };
      expect(
        await refusalOf(capPhoneSendGlobal(counter, { enabled: false, fromHttp: true }, none)),
      ).toBeNull();
      expect(
        await refusalOf(capPhoneSendGlobal(counter, { enabled: true, fromHttp: false }, none)),
      ).toBeNull();
      expect(await refusalOf(capPhoneSendGlobal(failingCounter(), on("u1"), none))).toBeNull();
      expect(await refusalOf(capPhoneSendGlobal(counter, on("u1"), none))).toMatchObject({
        status: "TOO_MANY_REQUESTS",
      });
    });
  });

  describe("through identity's own Better Auth (deployed limits on, the phone plugin on a recording Verify)", () => {
    // Every limit here counts at one pinned instant (`rateLimitNow`), so no hourly, 15-minute or per-minute window
    // can turn over mid-test: on the wall clock a run at :59 saw its 6th send land in the next hour (ACA-2225).
    beforeAll(() => {
      const pinned = Date.now();
      overrideRateLimitClock(() => pinned);
    });
    afterAll(() => overrideRateLimitClock(null));

    const sent: string[] = [];
    const auth = createAuthForTest({
      limits: true,
      phoneCodes: {
        start: async (to) => {
          sent.push(to);
        },
        check: async (_to, code) => code === "424242",
      },
    });
    const base = `${auth.options.baseURL}${auth.options.basePath}`;
    // A new network for every request unless one is given: only the cap under test applies.
    const post = (
      path: string,
      body: Record<string, unknown>,
      opts: { token?: string; ip?: string; via?: typeof auth } = {},
    ) =>
      (opts.via ?? auth).handler(
        new Request(`${base}${path}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [CLIENT_IP_HEADER]: opts.ip ?? net(),
            ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
          },
          body: JSON.stringify(body),
        }),
      );
    const codeOf = async (res: Response) =>
      (
        (await res
          .clone()
          .json()
          .catch(() => null)) as { code?: string } | null
      )?.code;
    const expectCapped = async (res: Response) => {
      expect(res.status).toBe(429);
      expect(await codeOf(res)).toBe("resource_exhausted");
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    };

    // A throwaway credential minted per run — never a fixed value in a file.
    const password = randomBytes(18).toString("base64url");
    /** A new member, signed in; answers the session token the app sends as its bearer. */
    async function member(tag: string): Promise<string> {
      const email = `${testSlug(tag)}@example.test`;
      await identity.createUser({
        email,
        name: "Phone Member",
        password,
        givenName: "Phone",
        familyName: "Member",
      });
      return (await getAuth().api.signInEmail({ body: { email, password } })).token;
    }

    it("a signed-in user gets 5 codes an hour, to any numbers; the 6th is 429 resource_exhausted with Retry-After and sends nothing", async () => {
      const token = await member("otpcap");
      const before = sent.length;
      for (let i = 0; i < PHONE_SEND_USER_LIMITS.codes.max; i++) {
        const res = await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token });
        expect(res.status, `send ${i}`).toBe(200);
      }
      expect(sent.length - before).toBe(PHONE_SEND_USER_LIMITS.codes.max);
      await expectCapped(
        await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token }),
      );
      expect(sent.length - before).toBe(PHONE_SEND_USER_LIMITS.codes.max);
      // Another member is unaffected.
      const other = await member("otpcap2");
      expect(
        (await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token: other }))
          .status,
      ).toBe(200);
    });

    it("changing your own number goes through send-otp and is capped the same; /update-user cannot set a number or send a code", async () => {
      const token = await member("otpchange");
      const before = sent.length;
      // Attach a number: send-otp, then verify with updatePhoneNumber (the app's attachPhone).
      const first = anyNumber();
      expect((await post("/phone-number/send-otp", { phoneNumber: first }, { token })).status).toBe(
        200,
      );
      const attached = await post(
        "/phone-number/verify",
        { phoneNumber: first, code: "424242", updatePhoneNumber: true },
        { token },
      );
      expect(attached.status).toBe(200);
      // Change it, again and again: each change asks for a code to the new number, on the same per-user count.
      for (let i = 1; i < PHONE_SEND_USER_LIMITS.codes.max; i++)
        expect(
          (await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token })).status,
          `change ${i}`,
        ).toBe(200);
      await expectCapped(
        await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token }),
      );
      expect(sent.length - before).toBe(PHONE_SEND_USER_LIMITS.codes.max);
      // The other way to write a number is refused by Better Auth, and sends nothing.
      const direct = await post("/update-user", { phoneNumber: anyNumber() }, { token });
      expect(direct.status).toBe(400);
      expect(sent.length - before).toBe(PHONE_SEND_USER_LIMITS.codes.max);
    });

    it("a cache outage refuses a signed-in send with 429 resource_exhausted and sends nothing (fails closed)", async () => {
      const down = createAuthForTest({
        limits: true,
        phoneCodes: {
          start: async (to) => {
            sent.push(to);
          },
          check: async () => false,
        },
        phoneSend: { counter: failingCounter() },
      });
      const token = await member("otpdown");
      const before = sent.length;
      await expectCapped(
        await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token, via: down }),
      );
      expect(sent.length).toBe(before);
    });

    it("wiring: parallel sends to a new number at the daily cap through the handler are all refused", async () => {
      // A wiring check only, not the race proof: it does not reliably catch the race. The proof is the unit test with
      // the interleaving counter and the real cache's Promise.all above (ACA-2225).
      // The hourly cap out of the way, to reach the daily one through the real handler.
      const wide = createAuthForTest({
        limits: true,
        phoneCodes: {
          start: async (to) => {
            sent.push(to);
          },
          check: async () => false,
        },
        phoneSend: {
          limits: {
            ...PHONE_SEND_USER_LIMITS,
            codes: { ...PHONE_SEND_USER_LIMITS.codes, max: 1000 },
          },
        },
      });
      const token = await member("otppar");
      for (let i = 0; i < PHONE_SEND_USER_LIMITS.numbers.max; i++)
        expect(
          (await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { token, via: wide }))
            .status,
          `number ${i}`,
        ).toBe(200);
      const before = sent.length;
      const fresh = anyNumber();
      const tries = await Promise.all(
        [1, 2, 3].map(() =>
          post("/phone-number/send-otp", { phoneNumber: fresh }, { token, via: wide }),
        ),
      );
      for (const res of tries) await expectCapped(res);
      expect(sent.length).toBe(before);
    });

    it("the platform-wide hourly budget, once spent, refuses the next send from any member and sends nothing (ACA-2225)", async () => {
      const capped = createAuthForTest({
        limits: true,
        phoneCodes: {
          start: async (to) => {
            sent.push(to);
          },
          check: async () => false,
        },
        // A bucket of its own and a budget of 2, so no other test's sends count here.
        phoneSend: {
          global: {
            ...PHONE_SEND_GLOBAL_LIMIT,
            bucket: testSlug("auth-phone-send-global-"),
            max: 2,
          },
        },
      });
      const a = await member("otpglob1");
      const b = await member("otpglob2");
      const before = sent.length;
      for (const token of [a, b])
        expect(
          (
            await post(
              "/phone-number/send-otp",
              { phoneNumber: anyNumber() },
              { token, via: capped },
            )
          ).status,
        ).toBe(200);
      await expectCapped(
        await post(
          "/phone-number/send-otp",
          { phoneNumber: anyNumber() },
          { token: a, via: capped },
        ),
      );
      expect(sent.length - before).toBe(2);
    });

    it("unauthenticated send-otp keeps its per-number cap (5 per 15 minutes)", async () => {
      const number = anyNumber();
      const rule = AUTH_EMAIL_LIMITS["/phone-number/send-otp"]!;
      for (let i = 0; i < rule.max; i++)
        expect(
          (await post("/phone-number/send-otp", { phoneNumber: number })).status,
          `send ${i}`,
        ).toBe(200);
      await expectCapped(await post("/phone-number/send-otp", { phoneNumber: number }));
    });

    it("unauthenticated send-otp keeps its per-network cap (10 a minute)", async () => {
      const ip = net();
      for (let i = 0; i < 10; i++)
        expect(
          (await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { ip })).status,
          `send ${i}`,
        ).toBe(200);
      const res = await post("/phone-number/send-otp", { phoneNumber: anyNumber() }, { ip });
      expect(res.status).toBe(429);
      expect(Number(res.headers.get("x-retry-after"))).toBeGreaterThan(0);
    });
  });
});
