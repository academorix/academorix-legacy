import { describe, expect, it } from "vitest";

import {
  decidePasswordTurnstile,
  judgePasswordVerdict,
  passwordEnforcementFrom,
  passwordFormAsked,
  passwordTurnstileActionFor,
  PASSWORD_TURNSTILE_ACTIONS,
  PASSWORD_TURNSTILE_FLAG,
  type PasswordTurnstileAction,
  type TurnstileVerdict,
} from "./password-turnstile-rule";

/*
 * Cloudflare Turnstile on password sign-in and password reset (ACA-2952 wave 2), the pure rules:
 * inert while the flag is off, fail closed once a browser is asked, the native apps and Ops not
 * asked. Each form (sign-in, reset request, reset confirm) gets the four brief cases: enforced +
 * no token refused; not enforced unchanged; a bad token refused; Cloudflare unreachable refused.
 * Plain vitest, no Encore.
 */

const SECRET = "test-secret-not-real";
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"; // shape only: not a real token
const OURS = new Set(["console.academorix.com", "auth.academorix.com", "app.academorix.com"]);
const hostAllowed = (h: string) => OURS.has(h);

const pass =
  (action: PasswordTurnstileAction, hostname = "console.academorix.com") =>
  async (): Promise<TurnstileVerdict> => ({ success: true, action, hostname });

const base = (action: PasswordTurnstileAction) => ({
  enforced: true,
  asked: true,
  token: TOKEN,
  secret: SECRET,
  action,
  remoteIp: null,
  hostAllowed,
  verify: pass(action),
});

describe("the switch", () => {
  it("is the global flag identity.turnstile.passwordForms", () => {
    expect(PASSWORD_TURNSTILE_FLAG).toBe("identity.turnstile.passwordForms");
  });

  it("reads the store's answer, and on an unreadable store the last reading, else off", () => {
    expect(passwordEnforcementFrom({ on: true }, null)).toBe(true);
    expect(passwordEnforcementFrom({ on: false }, true)).toBe(false);
    expect(passwordEnforcementFrom("unreadable", null)).toBe(false);
    expect(passwordEnforcementFrom("unreadable", false)).toBe(false);
    expect(passwordEnforcementFrom("unreadable", true)).toBe(true);
  });
});

describe("the forms", () => {
  it("maps Better Auth's routes to their form, and nothing else", () => {
    expect(passwordTurnstileActionFor("/sign-in/email")).toBe("password-sign-in");
    expect(passwordTurnstileActionFor("/request-password-reset")).toBe("password-reset");
    expect(passwordTurnstileActionFor("/forget-password")).toBe("password-reset");
    expect(passwordTurnstileActionFor("/reset-password")).toBe("password-reset-confirm");
    for (const other of ["/sign-in/magic-link", "/sign-up/email", "/sign-in/email-otp", "", "/x"])
      expect(passwordTurnstileActionFor(other)).toBeNull();
    // Not an own key of the map: no prototype lookup.
    expect(passwordTurnstileActionFor("toString")).toBeNull();
    expect(passwordTurnstileActionFor("__proto__")).toBeNull();
  });

  it("uses actions Cloudflare accepts (32 characters at most, letters, digits, - and _)", () => {
    for (const a of PASSWORD_TURNSTILE_ACTIONS) expect(a).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  });
});

describe("who is asked", () => {
  const ops = "https://ops.academorix.com";
  it("asks a browser (an Origin) that is not the Ops origin", () => {
    expect(passwordFormAsked({ origin: "https://console.academorix.com", opsOrigin: ops })).toBe(
      true,
    );
    expect(passwordFormAsked({ origin: "https://evil.example", opsOrigin: ops })).toBe(true);
  });
  it("does not ask the native apps (no Origin) or Ops", () => {
    expect(passwordFormAsked({ origin: null, opsOrigin: ops })).toBe(false);
    expect(passwordFormAsked({ origin: "", opsOrigin: ops })).toBe(false);
    expect(passwordFormAsked({ origin: "  ", opsOrigin: ops })).toBe(false);
    expect(passwordFormAsked({ origin: ops, opsOrigin: ops })).toBe(false);
  });
  it("asks every Origin when the environment has no Ops origin", () => {
    expect(passwordFormAsked({ origin: "https://console.academorix.com", opsOrigin: "" })).toBe(
      true,
    );
  });
});

describe("the verdict", () => {
  it("passes only a success for this form on one of our hosts", () => {
    expect(
      judgePasswordVerdict(
        { success: true, action: "password-sign-in", hostname: "Console.Academorix.com" },
        "password-sign-in",
        hostAllowed,
      ),
    ).toBeNull();
    expect(judgePasswordVerdict(null, "password-sign-in", hostAllowed)).toBe("failed");
    expect(
      judgePasswordVerdict(
        { success: "true", action: "password-sign-in", hostname: "console.academorix.com" },
        "password-sign-in",
        hostAllowed,
      ),
    ).toBe("failed");
    expect(
      judgePasswordVerdict(
        { success: true, action: "magic-link", hostname: "console.academorix.com" },
        "password-sign-in",
        hostAllowed,
      ),
    ).toBe("failed");
    expect(
      judgePasswordVerdict(
        { success: true, action: "password-sign-in", hostname: "evil.example" },
        "password-sign-in",
        hostAllowed,
      ),
    ).toBe("failed");
    expect(
      judgePasswordVerdict(
        { success: true, action: "password-sign-in" },
        "password-sign-in",
        hostAllowed,
      ),
    ).toBe("failed");
  });
});

describe.each(PASSWORD_TURNSTILE_ACTIONS)("the %s form", (action) => {
  it("refuses a browser with no token while enforced (required)", async () => {
    for (const token of [undefined, null, "", "   ", 42])
      expect(await decidePasswordTurnstile({ ...base(action), token })).toMatchObject({
        result: "refused",
        refusal: "required",
      });
  });

  it("is unchanged while not enforced: nothing is asked and Cloudflare is never called", async () => {
    let called = 0;
    const verify = async () => {
      called++;
      return { success: false };
    };
    expect(
      await decidePasswordTurnstile({ ...base(action), enforced: false, token: undefined, verify }),
    ).toEqual({ result: "skipped" });
    expect(
      await decidePasswordTurnstile({
        ...base(action),
        enforced: false,
        secret: undefined,
        verify,
      }),
    ).toEqual({ result: "skipped" });
    expect(called).toBe(0);
  });

  it("does not ask a request that is not a browser's (the native apps, Ops)", async () => {
    expect(
      await decidePasswordTurnstile({ ...base(action), asked: false, token: undefined }),
    ).toEqual({ result: "skipped" });
  });

  it("refuses a bad token (failed): Cloudflare says no, another form, another host, too long", async () => {
    const no = async (): Promise<TurnstileVerdict> => ({
      success: false,
      "error-codes": ["invalid-input-response"],
    });
    expect(await decidePasswordTurnstile({ ...base(action), verify: no })).toEqual({
      result: "refused",
      refusal: "failed",
      codes: ["invalid-input-response"],
      reason: "verdict",
    });
    const other: PasswordTurnstileAction =
      action === "password-sign-in" ? "password-reset" : "password-sign-in";
    expect(await decidePasswordTurnstile({ ...base(action), verify: pass(other) })).toMatchObject({
      result: "refused",
      refusal: "failed",
    });
    expect(
      await decidePasswordTurnstile({ ...base(action), verify: pass(action, "evil.example") }),
    ).toMatchObject({ result: "refused", refusal: "failed" });
    expect(
      await decidePasswordTurnstile({ ...base(action), token: "x".repeat(2049) }),
    ).toMatchObject({ result: "refused", refusal: "failed" });
  });

  it("refuses when Cloudflare can't be reached or answers non-2xx (unavailable)", async () => {
    const down = async (): Promise<TurnstileVerdict> => {
      throw new Error("siteverify answered 503");
    };
    expect(await decidePasswordTurnstile({ ...base(action), verify: down })).toEqual({
      result: "refused",
      refusal: "unavailable",
      codes: [],
      reason: "unreachable",
    });
  });

  it("refuses while the secret is missing or the reserved 'unset' (unavailable), before Cloudflare", async () => {
    let called = 0;
    const verify = async () => {
      called++;
      return { success: true, action, hostname: "console.academorix.com" };
    };
    for (const secret of [undefined, null, "", "unset"])
      expect(await decidePasswordTurnstile({ ...base(action), secret, verify })).toMatchObject({
        result: "refused",
        refusal: "unavailable",
        reason: "secret_unset",
      });
    expect(called).toBe(0);
  });

  it("passes a good token, sending the secret, the token and a vouched address only", async () => {
    let sent: URLSearchParams | null = null;
    const verify = async (body: URLSearchParams): Promise<TurnstileVerdict> => {
      sent = body;
      return { success: true, action, hostname: "auth.academorix.com" };
    };
    expect(
      await decidePasswordTurnstile({ ...base(action), remoteIp: "203.0.113.7", verify }),
    ).toEqual({ result: "passed" });
    expect(sent!.get("secret")).toBe(SECRET);
    expect(sent!.get("response")).toBe(TOKEN);
    expect(sent!.get("remoteip")).toBe("203.0.113.7");
  });
});
