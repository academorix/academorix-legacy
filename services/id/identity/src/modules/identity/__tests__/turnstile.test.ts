import { afterEach, describe, expect, it, vi } from "vitest";
import { identity } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { testSlug } from "#lib/testing";
import { getAuth, isTrustedHostname } from "../services/better-auth.service";
import { settings } from "~encore/clients";
import { db } from "../../../infra/database";
import { devOutboxEntry } from "../services/mailer.service";
import {
  TURNSTILE_DEFAULTS,
  checkTurnstile,
  takeNativeMagicLinkSlot,
  takeNewAccountSlot,
  turnstileForTest,
  turnstilePolicy,
  type TurnstilePolicy,
  type TurnstileVerdict,
  type TurnstileVerifier,
} from "../services/turnstile.service";

/*
 * Cloudflare Turnstile in front of sign-up and the web sign-in link (ACA-2430). The verifier is mocked: nothing here
 * reaches Cloudflare, and no secret is read (`encore test` ignores every secret; the test passes a
 * throwaway value, never a real key).
 */

const ON: TurnstilePolicy = { ...TURNSTILE_DEFAULTS, enforce: true };
const OFF: TurnstilePolicy = { ...TURNSTILE_DEFAULTS, enforce: false };
const SECRET = "sentinel-turnstile-secret-9f3a1c-never-printed";
const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const email = (label: string) => `${testSlug(label)}@example.test`;

const pass = (over: Partial<TurnstileVerdict> = {}): TurnstileVerifier =>
  vi.fn(async () => ({ success: true, hostname: "localhost", action: "signup", ...over }));

function setUp(policy: TurnstilePolicy, verifier: TurnstileVerifier | null = pass()) {
  turnstileForTest({ policy, secret: SECRET, verifier });
  return verifier;
}
afterEach(() => turnstileForTest(null));

const register = (address: string, turnstileToken?: string, password: string | null = null) =>
  identity.registerAccount({
    email: address,
    password,
    firstName: "Layla",
    lastName: "Haddad",
    locale: "en",
    callbackURL: CALLBACK,
    ...(turnstileToken === undefined ? {} : { turnstileToken }),
  });

const exists = async (address: string) =>
  !!(await db.queryRow`SELECT 1 AS x FROM "user" WHERE email = ${address}`);

/** The magic-link request as a browser (with an Origin) or the native app (none) makes it. */
function magicLinkRequest(address: string, init: { origin?: string; token?: string }) {
  const base = envConfig().apiBaseUrl.replace(/\/$/, "");
  return getAuth().handler(
    new Request(`${base}/auth/sign-in/magic-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(init.origin ? { origin: init.origin } : {}),
      },
      body: JSON.stringify({
        email: address,
        callbackURL: CALLBACK,
        ...(init.token ? { turnstileToken: init.token } : {}),
      }),
    }),
  );
}
const WEB = "http://localhost:3200";

describe("the policy is off (the default until the owner places the keys)", () => {
  it("sign-up passes without a token, and the verifier is never called", async () => {
    const v = setUp(OFF);
    const address = email("off");
    expect(await register(address)).toMatchObject({ status: "verification_sent" });
    expect(v).not.toHaveBeenCalled();
  });

  it("the web magic-link request passes without a token", async () => {
    setUp(OFF);
    const res = await magicLinkRequest(email("off-magic"), { origin: WEB });
    expect(res.status).toBe(200);
  });

  it("the default policy is off", () => {
    expect(TURNSTILE_DEFAULTS.enforce).toBe(false);
  });

  it("availability says the widget is not needed", async () => {
    setUp(OFF);
    // passwordCaptcha follows its own flag, identity.turnstile.passwordForms (ACA-2952 wave 2), off everywhere.
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: false,
      passwordCaptcha: false,
    });
  });
});

describe("the policy is on: POST /signup/account", () => {
  it("availability says the widget is needed", async () => {
    setUp(ON);
    // The sign-up policy does not switch the password forms: their own flag
    // (identity.turnstile.passwordForms, ACA-2952 wave 2) is off everywhere, so passwordCaptcha stays false.
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: true,
      passwordCaptcha: false,
    });
  });

  it("refuses a request with no token (and creates nothing)", async () => {
    const v = setUp(ON);
    const address = email("no-token");
    await expect(register(address)).rejects.toMatchObject({
      code: "invalid_argument",
      details: {
        fields: expect.arrayContaining([{ field: "code", message: "identity_turnstile_required" }]),
      },
    });
    await expect(register(address, "   ")).rejects.toMatchObject({ code: "invalid_argument" });
    expect(v).not.toHaveBeenCalled();
    expect(await exists(address)).toBe(false);
  });

  it("refuses a token Cloudflare rejects", async () => {
    setUp(
      ON,
      vi.fn(async () => ({ success: false, "error-codes": ["invalid-input-response"] })),
    );
    const address = email("bad-token");
    await expect(
      register(address, "not-a-valid-token", "correct horse battery staple"),
    ).rejects.toMatchObject({
      code: "permission_denied",
      details: {
        fields: expect.arrayContaining([{ field: "code", message: "identity_turnstile_failed" }]),
      },
    });
    expect(await exists(address)).toBe(false);
  });

  it("accepts a good token, asking Cloudflare with the secret and the token only", async () => {
    const v = setUp(ON);
    const address = email("good-token");
    expect(
      await register(address, "token-from-the-widget", "correct horse battery staple"),
    ).toMatchObject({
      status: "verification_sent",
      method: "password",
    });
    expect(v).toHaveBeenCalledTimes(1);
    expect(v).toHaveBeenCalledWith(
      expect.objectContaining({ secret: SECRET, token: "token-from-the-widget" }),
    );
    expect(await exists(address)).toBe(true);
  });

  it("refuses a token minted on a host that is not ours", async () => {
    setUp(ON, pass({ hostname: "evil.example" }));
    const address = email("wrong-host");
    await expect(register(address, "t")).rejects.toMatchObject({ code: "permission_denied" });
    expect(await exists(address)).toBe(false);
  });

  it("refuses a token minted for another action, or with none", async () => {
    setUp(ON, pass({ action: "magic-link" }));
    await expect(register(email("wrong-action"), "t")).rejects.toMatchObject({
      code: "permission_denied",
    });
    setUp(ON, pass({ action: undefined }));
    await expect(register(email("no-action"), "t")).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("fails closed: no secret, or Cloudflare unreachable, refuses", async () => {
    turnstileForTest({ policy: ON, secret: null, verifier: pass() });
    await expect(register(email("no-secret"), "t")).rejects.toMatchObject({ code: "unavailable" });
    setUp(
      ON,
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(register(email("cf-down"), "t")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("a token that is not a string is no token", async () => {
    setUp(ON);
    await expect(
      checkTurnstile({
        token: { not: "a string" },
        action: "signup",
        hostAllowed: isTrustedHostname,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("only our own hosts count: trusted origins yes, an academy website or a stranger no", () => {
    expect(isTrustedHostname("localhost")).toBe(true);
    // ACA-2766: an environment trusts only its own hosts; production's are not the test run's.
    expect(isTrustedHostname("console.academorix.com")).toBe(false);
    expect(isTrustedHostname("staging.console.academorix.com")).toBe(false);
    expect(isTrustedHostname("evil.example")).toBe(false);
    expect(isTrustedHostname("academorix.com.evil.example")).toBe(false);
  });
});

describe("the policy is on: POST /auth/sign-in/magic-link", () => {
  it("a web request (it has an Origin) with no token is refused", async () => {
    setUp(ON);
    const address = email("magic-no-token");
    const res = await magicLinkRequest(address, { origin: WEB });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "IDENTITY_TURNSTILE_REQUIRED" });
    expect(devOutboxEntry(address)).toBeNull();
  });

  it("a web request with a bad token is refused", async () => {
    setUp(
      ON,
      vi.fn(async () => ({ success: false })),
    );
    const address = email("magic-bad");
    const res = await magicLinkRequest(address, { origin: WEB, token: "bad" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "IDENTITY_TURNSTILE_FAILED" });
    expect(devOutboxEntry(address)).toBeNull();
  });

  it("a web request with a good token (action magic-link) sends the link", async () => {
    const v = setUp(ON, pass({ action: "magic-link" }));
    const address = email("magic-good");
    const res = await magicLinkRequest(address, { origin: WEB, token: "good" });
    expect(res.status).toBe(200);
    expect(v).toHaveBeenCalledTimes(1);
    expect(devOutboxEntry(address)?.kind).toBe("magic_link");
  });

  it("a web request whose token was minted for the sign-up form (or on another host) is refused", async () => {
    setUp(ON, pass({ action: "signup" }));
    expect((await magicLinkRequest(email("magic-act"), { origin: WEB, token: "t" })).status).toBe(
      403,
    );
    setUp(ON, pass({ action: "magic-link", hostname: "evil.example" }));
    expect((await magicLinkRequest(email("magic-host"), { origin: WEB, token: "t" })).status).toBe(
      403,
    );
  });

  it("the native app (no Origin, no token) still gets its link while enforcement is on", async () => {
    const v = setUp(ON);
    const address = email("native");
    const res = await magicLinkRequest(address, {});
    expect(res.status).toBe(200);
    expect(v).not.toHaveBeenCalled();
    expect(devOutboxEntry(address)?.kind).toBe("magic_link");
  });

  it("registerAccount's own magic-link sign-up is asked once, by the endpoint, not again", async () => {
    const v = setUp(ON);
    const address = email("signup-magic");
    expect(await register(address, "t")).toMatchObject({ method: "magic_link" });
    expect(v).toHaveBeenCalledTimes(1);
    expect(devOutboxEntry(address)?.kind).toBe("magic_link");
  });
});

const unique = () => Date.now() + Math.floor(Math.random() * 1e6) * 3_600_000;

describe("the global ceilings", () => {
  it("new unverified accounts per hour: the slot after the ceiling is refused", async () => {
    const policy = { ...OFF, newAccountsPerHour: 10 };
    const now = unique();
    for (let i = 0; i < 10; i++) await takeNewAccountSlot(policy, now);
    await expect(takeNewAccountSlot(policy, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });

  it("a password sign-up past the ceiling is refused; a magic-link sign-up creates no account and is not", async () => {
    const policy = { ...OFF, newAccountsPerHour: 10 };
    // Fill this hour's window (others may have used some of it already).
    for (let i = 0; i < 10; i++) await takeNewAccountSlot(policy).catch(() => undefined);
    setUp(policy);
    const refused = email("ceiling");
    await expect(
      register(refused, undefined, "correct horse battery staple"),
    ).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    expect(await exists(refused)).toBe(false);
    expect(await register(email("ceiling-link"))).toMatchObject({ method: "magic_link" });
  });

  it("native magic links per hour (enforcement on): once spent, an unverified address gets no link but the same answer; a verified account is never counted or shut out", async () => {
    const policy = { ...ON, nativeMagicLinksPerHour: 10 };
    for (let i = 0; i < 10; i++) await takeNativeMagicLinkSlot(policy).catch(() => undefined);
    setUp(policy, pass({ action: "magic-link" }));

    // A stranger's address: the answer is the usual 200, and nothing is sent.
    const stranger = email("native-over");
    expect((await magicLinkRequest(stranger, {})).status).toBe(200);
    expect(devOutboxEntry(stranger)).toBeNull();

    // An app user with a verified account still gets their link.
    const known = email("native-known");
    await identity.createUser({
      email: known,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    expect((await magicLinkRequest(known, {})).status).toBe(200);
    expect(devOutboxEntry(known)?.kind).toBe("magic_link");

    // A verified web request is not counted at all.
    expect((await magicLinkRequest(email("web-ok"), { origin: WEB, token: "good" })).status).toBe(
      200,
    );
  });

  it("the native ceiling counts nothing while enforcement is off", async () => {
    const policy = { ...OFF, nativeMagicLinksPerHour: 10 };
    for (let i = 0; i < 10; i++) await takeNativeMagicLinkSlot(policy).catch(() => undefined);
    setUp(policy);
    expect((await magicLinkRequest(email("native-off"), {})).status).toBe(200);
  });
});

describe("fail closed", () => {
  it("with no policy read yet and the Settings Service down, enforcement is ON (never open)", async () => {
    turnstileForTest(null); // clears the in-process cache
    const down = vi.spyOn(settings, "platformValues").mockRejectedValue(new Error("settings down"));
    try {
      expect((await turnstilePolicy()).enforce).toBe(true);
    } finally {
      down.mockRestore();
      turnstileForTest(null);
    }
  });

  it("the sign-in link with the Settings Service down takes the default (off), never locked", async () => {
    turnstileForTest(null);
    const down = vi.spyOn(settings, "platformValues").mockRejectedValue(new Error("settings down"));
    try {
      expect((await turnstilePolicy({ whenUnknown: "default" })).enforce).toBe(false);
      // Account creation, asked in the same outage, still fails closed.
      expect((await turnstilePolicy()).enforce).toBe(true);
    } finally {
      down.mockRestore();
      turnstileForTest(null);
    }
  });

  it("a read that succeeds with nothing set is the default: off", async () => {
    turnstileForTest(null);
    const empty = vi.spyOn(settings, "platformValues").mockResolvedValue({ values: {} } as never);
    try {
      expect((await turnstilePolicy()).enforce).toBe(false);
    } finally {
      empty.mockRestore();
      turnstileForTest(null);
    }
  });
});
