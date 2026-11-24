import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { magicLink, phoneNumber } from "better-auth/plugins";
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
  PHONE_PASSWORD_RESET_PATHS,
  stampClientIp,
} from "./auth-rate-limit";
import { createAuthForTest } from "./better-auth";
import { signupAttempts } from "./cache";
import { isE164 } from "./phone-verify";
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
