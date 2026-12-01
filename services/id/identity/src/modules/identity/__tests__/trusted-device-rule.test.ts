import { describe, expect, it } from "vitest";

import {
  cookieMaxAge,
  daysOf,
  deviceTokenFromCookies,
  deviceTokenHash,
  effectiveDays,
  expiryFor,
  isDeviceToken,
  labelTrustable,
  newDeviceToken,
  rememberProof,
  REMEMBER_WINDOW_MS,
  sameDevice,
  sameHash,
  TRUSTED_DEVICE_DAY_OPTIONS,
  trustedDeviceClearCookie,
  trustedDeviceCookieName,
  trustedDeviceSetCookie,
  trustVerdict,
  judgeDeviceUse,
  type StoredDevice,
  type TrustFacts,
} from "../actions/trusted-device-rule";

/*
 * ACA-2770: the pure rules of the trusted device (trusted-device-rule.ts, its threat model T1 to T9).
 * The Encore tests (trusted-devices.test.ts) run the same rules through the real routes.
 */

const member: TrustFacts = {
  flagOn: true,
  operator: false,
  official: false,
  platformDays: "30",
  academies: [{ days: "30", alwaysAsk: [], roles: ["coach"] }],
};

describe("the policy (T4, T5)", () => {
  it("offers off, 7, 14 or 30 days, strictest first", () => {
    expect(TRUSTED_DEVICE_DAY_OPTIONS).toEqual(["off", "7", "14", "30"]);
    expect(daysOf("off")).toBe(0);
    expect(daysOf("7")).toBe(7);
    expect(daysOf("14")).toBe(14);
    expect(daysOf("30")).toBe(30);
  });

  it("anything that is not an option is off, never longer", () => {
    for (const v of [null, undefined, "", "31", "365", 30, true, ["30"], {}])
      expect(daysOf(v)).toBe(0);
  });

  it("the account's shortest academy wins, and none is longer than the platform", () => {
    expect(effectiveDays("30", [])).toBe(30);
    expect(effectiveDays("30", ["14", "30"])).toBe(14);
    expect(effectiveDays("14", ["30"])).toBe(14);
    expect(effectiveDays("30", ["7", "off"])).toBe(0);
    expect(effectiveDays("off", ["30"])).toBe(0);
    expect(effectiveDays(null, ["30"])).toBe(0);
  });

  it("a member with no academy rule gets the platform's days", () => {
    expect(trustVerdict(member)).toEqual({ days: 30, refusal: null });
    expect(trustVerdict({ ...member, academies: [] })).toEqual({ days: 30, refusal: null });
  });

  it("an operator or an official is always asked", () => {
    expect(trustVerdict({ ...member, operator: true })).toEqual({ days: 0, refusal: "operator" });
    expect(trustVerdict({ ...member, official: true })).toEqual({ days: 0, refusal: "official" });
    // An official who is also an academy member is still an official.
    expect(
      trustVerdict({
        ...member,
        official: true,
        academies: [{ days: "30", alwaysAsk: [], roles: [] }],
      }),
    ).toMatchObject({ refusal: "official" });
  });

  it("a role an academy marks 'always ask' is always asked, in any of their academies", () => {
    const facts: TrustFacts = {
      ...member,
      academies: [
        { days: "30", alwaysAsk: [], roles: ["coach"] },
        { days: "30", alwaysAsk: ["owner", "admin"], roles: ["admin"] },
      ],
    };
    expect(trustVerdict(facts)).toEqual({ days: 0, refusal: "always_ask" });
    // The same role where the academy does not mark it is not asked for it.
    expect(
      trustVerdict({
        ...member,
        academies: [{ days: "30", alwaysAsk: ["owner"], roles: ["admin"] }],
      }),
    ).toEqual({ days: 30, refusal: null });
  });

  it("anything unreadable refuses (never fails open)", () => {
    expect(trustVerdict({ ...member, flagOn: null })).toMatchObject({ refusal: "flag_off" });
    expect(trustVerdict({ ...member, flagOn: false })).toMatchObject({ refusal: "flag_off" });
    expect(trustVerdict({ ...member, operator: null })).toMatchObject({ refusal: "unreadable" });
    expect(trustVerdict({ ...member, official: null })).toMatchObject({ refusal: "unreadable" });
    expect(trustVerdict({ ...member, academies: null })).toMatchObject({ refusal: "unreadable" });
    expect(
      trustVerdict({ ...member, academies: [{ days: "30", alwaysAsk: [], roles: null }] }),
    ).toMatchObject({ refusal: "unreadable" });
    expect(trustVerdict({ ...member, platformDays: undefined })).toMatchObject({
      refusal: "policy_off",
    });
  });

  it("an academy that turned it off turns it off for its members", () => {
    expect(
      trustVerdict({ ...member, academies: [{ days: "off", alwaysAsk: [], roles: ["parent"] }] }),
    ).toEqual({ days: 0, refusal: "policy_off" });
  });
});

describe("the token and the cookie (T1)", () => {
  it("is 32 random bytes in base64url, never the same twice", () => {
    const a = newDeviceToken();
    const b = newDeviceToken();
    expect(isDeviceToken(a)).toBe(true);
    expect(a).not.toBe(b);
    for (const v of ["", "short", `${a}x`, a.replace(/./, "!"), 42, null])
      expect(isDeviceToken(v)).toBe(false);
  });

  it("is stored only as a keyed hash of 43 characters", () => {
    const t = newDeviceToken();
    const h = deviceTokenHash("key-one", t);
    expect(h).toHaveLength(43);
    expect(h).not.toContain(t);
    expect(deviceTokenHash("key-one", t)).toBe(h);
    expect(deviceTokenHash("key-two", t)).not.toBe(h);
    expect(sameHash(h, deviceTokenHash("key-one", t))).toBe(true);
    expect(sameHash(h, deviceTokenHash("key-one", newDeviceToken()))).toBe(false);
  });

  it("lives in a __Host- cookie: Secure, HttpOnly, Path=/, no Domain", () => {
    const name = trustedDeviceCookieName("Staging AWS");
    expect(name).toBe("__Host-academorix-trusted-device-staging-aws");
    expect(trustedDeviceCookieName("")).toBe("__Host-academorix-trusted-device-local");
    const t = newDeviceToken();
    const set = trustedDeviceSetCookie(name, t, 3600.7);
    expect(set).toBe(`${name}=${t}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax`);
    expect(set).not.toMatch(/Domain=/i);
    expect(trustedDeviceClearCookie(name)).toContain("Max-Age=0");
  });

  it("reads only a well-formed token under its own name", () => {
    const name = trustedDeviceCookieName("production");
    const t = newDeviceToken();
    expect(deviceTokenFromCookies(`a=1; ${name}=${t}; b=2`, name)).toBe(t);
    expect(deviceTokenFromCookies(`${name}x=${t}`, name)).toBeNull();
    expect(deviceTokenFromCookies(`${trustedDeviceCookieName("staging")}=${t}`, name)).toBeNull();
    expect(deviceTokenFromCookies(`${name}=not-a-token`, name)).toBeNull();
    expect(deviceTokenFromCookies(undefined, name)).toBeNull();
  });
});

describe("the device it was given to (T1)", () => {
  it("is the same kind of client, browser and system", () => {
    const stored = { client: "web" as const, browser: "Chrome", os: "macOS" };
    expect(sameDevice(stored, { client: "web", label: { browser: "Chrome", os: "macOS" } })).toBe(
      true,
    );
    expect(sameDevice(stored, { client: "web", label: { browser: "Firefox", os: "macOS" } })).toBe(
      false,
    );
    expect(sameDevice(stored, { client: "web", label: { browser: "Chrome", os: "Windows" } })).toBe(
      false,
    );
    expect(sameDevice(stored, { client: "app", label: { browser: "Chrome", os: "macOS" } })).toBe(
      false,
    );
  });

  it("is never one whose browser is unknown", () => {
    expect(labelTrustable({ browser: null, os: "macOS" })).toBe(false);
    expect(labelTrustable({ browser: "Safari", os: null })).toBe(true);
  });
});

describe("trusting a device (T8)", () => {
  const born = new Date("2026-11-30T10:00:00Z");
  const signIn = {
    secondFactor: "totp",
    secondFactorAt: new Date(born.getTime() + 20),
    createdAt: born,
    signInMethod: "password",
  };

  it("works right after a sign-in with the authenticator app", () => {
    expect(rememberProof(signIn, born.getTime() + 5_000)).toBe("ok");
  });

  it("never from a backup code, a passkey, an emailed code or no factor", () => {
    for (const secondFactor of ["backup_code", "passkey", "email_code", null])
      expect(rememberProof({ ...signIn, secondFactor }, born.getTime() + 5_000)).toBe("not_totp");
  });

  it("never from a step-up later in a session, or a session another way made", () => {
    expect(
      rememberProof(
        { ...signIn, secondFactorAt: new Date(born.getTime() + 5 * 60_000) },
        born.getTime() + 6 * 60_000,
      ),
    ).toBe("not_sign_in");
    expect(rememberProof({ ...signIn, signInMethod: "email_link" }, born.getTime() + 1_000)).toBe(
      "not_sign_in",
    );
  });

  it("only within ten minutes of the sign-in", () => {
    expect(rememberProof(signIn, born.getTime() + REMEMBER_WINDOW_MS + 1)).toBe("too_late");
  });
});

describe("using a device (T1, T2, T5)", () => {
  const now = Date.parse("2026-11-30T10:00:00Z");
  const row: StoredDevice = {
    userId: "u-1",
    client: "web",
    browser: "Chrome",
    os: "macOS",
    createdAt: new Date(now - 3 * 86_400_000),
    expiresAt: new Date(now + 27 * 86_400_000),
  };
  const here = {
    challengeUser: "u-1",
    now,
    days: 30,
    client: "web" as const,
    label: { browser: "Chrome", os: "macOS" },
  };

  it("skips the second step on the same device of the same account", () => {
    expect(judgeDeviceUse(row, here)).toBe("ok");
  });

  it("is refused on another browser: no token, or a copied one", () => {
    expect(judgeDeviceUse(null, here)).toBe("absent");
    expect(judgeDeviceUse(row, { ...here, label: { browser: "Firefox", os: "macOS" } })).toBe(
      "other_device",
    );
    expect(judgeDeviceUse(row, { ...here, client: "app" })).toBe("other_device");
  });

  it("is refused after it expires, and once the policy is shorter than its age", () => {
    expect(judgeDeviceUse({ ...row, expiresAt: new Date(now) }, here)).toBe("expired");
    expect(judgeDeviceUse(row, { ...here, days: 3 })).toBe("expired");
    expect(judgeDeviceUse(row, { ...here, days: 7 })).toBe("ok");
    expect(judgeDeviceUse(row, { ...here, days: 0 })).toBe("policy");
  });

  it("is refused for another account's challenge", () => {
    expect(judgeDeviceUse(row, { ...here, challengeUser: "u-2" })).toBe("other_account");
  });

  it("never lasts more than 30 days", () => {
    const born = new Date(now);
    expect(expiryFor(born, 90).getTime() - now).toBe(30 * 86_400_000);
    expect(expiryFor(born, 7).getTime() - now).toBe(7 * 86_400_000);
    expect(cookieMaxAge(expiryFor(born, 7), now)).toBe(7 * 86_400);
    expect(cookieMaxAge(new Date(now - 1), now)).toBe(0);
  });
});
