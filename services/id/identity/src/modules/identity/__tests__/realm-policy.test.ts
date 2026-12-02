import { defaultSignInPolicy } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { refusedForRealmFactor } from "#lib/principal-guard";
import { hasFreshSecondFactor } from "#lib/step-up";
import { signInMethodFor } from "../../sign_in/functions/sign-in-method.function";
import { judgeRealmSession, realmFactorProved } from "../services/realm-policy.service";

/*
 * Sign-in by realm, step e: a realm's policy on a session bound to its host (pure rules; the
 * authHandler wiring is covered by authority-principal.test.ts).
 */

const NOW = Date.parse("2026-11-16T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const facts = (over: Partial<Parameters<typeof judgeRealmSession>[1]> = {}) => ({
  createdAt: ago(10),
  lastActiveAt: ago(1),
  signInMethod: "passkey",
  secondFactor: "passkey",
  secondFactorAt: null,
  providerMfa: false,
  ...over,
});

describe("realm session policy", () => {
  const authority = defaultSignInPolicy("authority");

  it("ends a session past its absolute or idle length", () => {
    expect(judgeRealmSession(authority, facts({ createdAt: ago(12 * 60 + 1) }), NOW)).toEqual({
      ok: false,
      reason: "absolute",
    });
    expect(judgeRealmSession(authority, facts({ lastActiveAt: ago(31) }), NOW)).toEqual({
      ok: false,
      reason: "idle",
    });
    expect(judgeRealmSession(authority, facts(), NOW)).toEqual({
      ok: true,
      factorDue: false,
      stepUpMinutes: 10,
    });
  });

  it("never accepts a password session on an authority host, and refuses other foreign methods", () => {
    expect(judgeRealmSession(authority, facts({ signInMethod: "password" }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    expect(judgeRealmSession(authority, facts({ signInMethod: "email_link" }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    expect(judgeRealmSession(authority, facts({ signInMethod: "google" }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    expect(judgeRealmSession(authority, facts({ signInMethod: "passkey" }), NOW).ok).toBe(true);
    expect(judgeRealmSession(authority, facts({ signInMethod: null }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    const ssoOnly = {
      ...authority,
      methods: { allowed: authority.methods.allowed, required: ["sso" as const] },
    };
    expect(judgeRealmSession(ssoOnly, facts({ signInMethod: "password" }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    expect(judgeRealmSession(ssoOnly, facts({ signInMethod: null }), NOW)).toEqual({
      ok: false,
      reason: "method",
    });
    expect(judgeRealmSession(ssoOnly, facts({ signInMethod: "sso" }), NOW).ok).toBe(true);
  });

  it("asks for a second factor unless one was proved here, by step-up, or by the provider", () => {
    expect(judgeRealmSession(authority, facts({ secondFactor: null }), NOW)).toMatchObject({
      ok: true,
      factorDue: true,
    });
    expect(
      judgeRealmSession(authority, facts({ secondFactor: null, secondFactorAt: ago(2) }), NOW),
    ).toMatchObject({ factorDue: false });
    expect(
      judgeRealmSession(authority, facts({ secondFactor: null, providerMfa: true }), NOW),
    ).toMatchObject({ factorDue: false });
    expect(
      judgeRealmSession(defaultSignInPolicy("organization"), facts({ secondFactor: null }), NOW),
    ).toMatchObject({ factorDue: false });
    expect(refusedForRealmFactor({ factorDue: true, tags: [] })).toBe(true);
    expect(refusedForRealmFactor({ factorDue: true, tags: ["personal"] })).toBe(false);
  });

  it("a code emailed for a step-up is not a second factor: the realm's requirement stays due", () => {
    const emailed = { secondFactor: "email_code", secondFactorAt: ago(1) };
    // An authority requires a factor by default; an organization that saved `everyone` does too.
    const orgRequiring = {
      ...defaultSignInPolicy("organization"),
      secondFactor: "everyone" as const,
    };
    for (const policy of [authority, orgRequiring]) {
      expect(judgeRealmSession(policy, facts(emailed), NOW)).toMatchObject({
        ok: true,
        factorDue: true,
      });
      // The same row after a real factor: authenticator, backup code or passkey.
      for (const f of ["totp", "backup_code", "passkey"])
        expect(
          judgeRealmSession(policy, facts({ secondFactor: f, secondFactorAt: ago(1) }), NOW),
        ).toMatchObject({ factorDue: false });
    }
    // The provider's own MFA still meets it, with or without an emailed code on the row.
    expect(
      judgeRealmSession(authority, facts({ ...emailed, providerMfa: true }), NOW),
    ).toMatchObject({ factorDue: false });
    // A policy that asks for none is unaffected.
    expect(
      judgeRealmSession({ ...authority, secondFactor: "off" }, facts(emailed), NOW),
    ).toMatchObject({ factorDue: false });
  });

  it("realmFactorProved: the label decides, an unlabelled stamp counts, nothing does not", () => {
    const f = (over: Partial<Parameters<typeof realmFactorProved>[0]>) => ({
      secondFactor: null,
      secondFactorAt: null,
      providerMfa: false,
      ...over,
    });
    expect(realmFactorProved(f({}))).toBe(false);
    expect(realmFactorProved(f({ secondFactor: "email_code" }))).toBe(false);
    expect(realmFactorProved(f({ secondFactor: "email_code", secondFactorAt: ago(1) }))).toBe(
      false,
    );
    expect(realmFactorProved(f({ secondFactor: "passkey" }))).toBe(true);
    expect(realmFactorProved(f({ secondFactorAt: ago(1) }))).toBe(true);
    expect(realmFactorProved(f({ providerMfa: true }))).toBe(true);
  });

  it("uses the realm's step-up window, never over an hour", () => {
    const at = new Date(NOW - 14 * 60_000).toISOString();
    expect(hasFreshSecondFactor({ secondFactorAt: at, actingFor: null }, NOW)).toBe(false);
    expect(
      hasFreshSecondFactor({ secondFactorAt: at, actingFor: null, stepUpMinutes: 15 }, NOW),
    ).toBe(true);
    const old = new Date(NOW - 70 * 60_000).toISOString();
    expect(
      hasFreshSecondFactor({ secondFactorAt: old, actingFor: null, stepUpMinutes: 600 }, NOW),
    ).toBe(false);
  });

  it("records how a session was made", () => {
    expect(signInMethodFor({ path: "/sign-in/email" })).toBe("password");
    expect(signInMethodFor({ path: "/two-factor/verify-totp" })).toBe("password");
    expect(signInMethodFor({ path: "/sso/redeem" })).toBe("sso");
    expect(signInMethodFor({ path: "/passkey/verify-authentication" })).toBe("passkey");
    expect(signInMethodFor({ path: "/dev/whatever" })).toBeNull();
  });
});
