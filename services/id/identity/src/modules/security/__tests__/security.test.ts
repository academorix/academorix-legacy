import { afterEach, describe, expect, it } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { challengeCookie, nativeOriginOf } from "../actions/security.action";
import { securityStatusFrom } from "../functions/security-status.function";
import { emailStepUpGate } from "../../step_up/actions/step-up.action";

const NOW = new Date("2026-10-11T08:00:00Z");
const DAY = 86_400_000;
const none = { passkeys: 0, totp: false };

describe("securityStatusFrom", () => {
  it("recommends a factor to staff and asks nothing of families when no policy applies", () => {
    const base = { policy: null, graceStartedAt: null, backupCodesRemaining: null, now: NOW };
    expect(securityStatusFrom({ ...base, roles: ["owner"], factors: none })).toMatchObject({
      requirement: "recommended",
      graceEndsAt: null,
      enrolmentDue: false,
    });
    expect(securityStatusFrom({ ...base, roles: ["guardian"], factors: none }).requirement).toBe(
      "none",
    );
  });

  it("requires a factor for a covered role, with the grace end from the stamped start", () => {
    const policy = { requireFor: ["admin"], graceDays: 7 };
    const started = new Date(NOW.getTime() - 2 * DAY);
    const s = securityStatusFrom({
      roles: ["admin"],
      policy,
      graceStartedAt: started,
      factors: none,
      backupCodesRemaining: null,
      now: NOW,
    });
    expect(s).toMatchObject({ requirement: "required", enrolmentDue: false });
    expect(s.graceEndsAt).toBe(new Date(started.getTime() + 7 * DAY).toISOString());

    const late = securityStatusFrom({
      roles: ["admin"],
      policy,
      graceStartedAt: new Date(NOW.getTime() - 8 * DAY),
      factors: none,
      backupCodesRemaining: null,
      now: NOW,
    });
    expect(late).toMatchObject({ requirement: "required", enrolmentDue: true });
  });

  it("stays required but clears the deadline once a factor is enrolled", () => {
    const s = securityStatusFrom({
      roles: ["admin"],
      policy: { requireFor: ["admin"], graceDays: 7 },
      graceStartedAt: new Date(NOW.getTime() - 30 * DAY),
      factors: { passkeys: 0, totp: true },
      backupCodesRemaining: 8,
      now: NOW,
    });
    expect(s).toMatchObject({
      requirement: "required",
      graceEndsAt: null,
      enrolmentDue: false,
      totp: true,
      backupCodesRemaining: 8,
    });
  });

  it("reports backup codes for any second factor, none for an account without one (ACA-2707)", () => {
    const withPasskey = securityStatusFrom({
      roles: [],
      policy: null,
      graceStartedAt: null,
      factors: { passkeys: 2, totp: false },
      backupCodesRemaining: 5,
      now: NOW,
    });
    expect(withPasskey).toMatchObject({ passkeys: 2, backupCodesRemaining: 5 });
    const noFactor = securityStatusFrom({
      roles: [],
      policy: null,
      graceStartedAt: null,
      factors: { passkeys: 0, totp: false },
      backupCodesRemaining: 5,
      now: NOW,
    });
    expect(noFactor).toMatchObject({ passkeys: 0, backupCodesRemaining: null });
  });

  it("ACA-2764: a covered role needs unused backup codes too; past the grace period it is due", () => {
    const policy = { requireFor: ["admin"], graceDays: 7 };
    const late = new Date(NOW.getTime() - 30 * DAY);
    const noCodes = securityStatusFrom({
      roles: ["admin"],
      policy,
      graceStartedAt: late,
      factors: { passkeys: 1, totp: false },
      backupCodesRemaining: 0,
      now: NOW,
    });
    expect(noCodes).toMatchObject({
      requirement: "required",
      backupCodesRemaining: 0,
      backupCodesNeeded: true,
      enrolmentDue: true,
    });
    expect(noCodes.graceEndsAt).not.toBeNull();
    const inGrace = securityStatusFrom({
      roles: ["admin"],
      policy,
      graceStartedAt: new Date(NOW.getTime() - DAY),
      factors: { passkeys: 1, totp: false },
      backupCodesRemaining: 0,
      now: NOW,
    });
    expect(inGrace).toMatchObject({ backupCodesNeeded: true, enrolmentDue: false });
    const withCodes = securityStatusFrom({
      roles: ["admin"],
      policy,
      graceStartedAt: late,
      factors: { passkeys: 1, totp: false },
      backupCodesRemaining: 1,
      now: NOW,
    });
    expect(withCodes).toMatchObject({
      backupCodesNeeded: false,
      enrolmentDue: false,
      graceEndsAt: null,
    });
  });

  it("ACA-2764: codes that could not be counted never block; no factor never needs codes", () => {
    const unknown = securityStatusFrom({
      roles: ["admin"],
      policy: { requireFor: ["admin"], graceDays: 0 },
      graceStartedAt: new Date(NOW.getTime() - 30 * DAY),
      factors: { passkeys: 0, totp: true },
      backupCodesRemaining: null,
      now: NOW,
    });
    expect(unknown).toMatchObject({ backupCodesNeeded: false, enrolmentDue: false });
    const nothing = securityStatusFrom({
      roles: [],
      policy: null,
      graceStartedAt: null,
      factors: none,
      backupCodesRemaining: 0,
      now: NOW,
    });
    expect(nothing.backupCodesNeeded).toBe(false);
  });

  it("an academy's reset makes set-up due now while its window is open, policy or not (ACA-2767)", () => {
    const policy = { requireFor: ["coach"], graceDays: 0 };
    const until = new Date(NOW.getTime() + 7 * DAY);
    const due = {
      requirement: "required",
      enrolmentDue: true,
      graceEndsAt: null,
      resetSetupUntil: until.toISOString(),
      accepted: ["totp", "passkey"],
    };
    const base = {
      roles: ["coach"],
      policy,
      graceStartedAt: new Date(NOW.getTime() - 30 * DAY),
      factors: none,
      backupCodesRemaining: null,
      now: NOW,
    };
    expect(securityStatusFrom(base)).toMatchObject({ enrolmentDue: true, resetSetupUntil: null });
    // Grace over: due, as before, now with the window's end.
    expect(securityStatusFrom({ ...base, resetEnrolUntil: until })).toMatchObject(due);
    // Inside the policy's grace period: the reset still makes set-up due now.
    const inGrace = {
      ...base,
      graceStartedAt: new Date(NOW.getTime() - DAY),
      policy: { requireFor: ["coach"], graceDays: 14 },
    };
    expect(securityStatusFrom(inGrace)).toMatchObject({
      requirement: "required",
      enrolmentDue: false,
    });
    expect(securityStatusFrom({ ...inGrace, resetEnrolUntil: until })).toMatchObject(due);
    // No policy at all, or one that doesn't cover the role: the window alone makes it due.
    expect(securityStatusFrom({ ...base, policy: null, resetEnrolUntil: until })).toMatchObject(
      due,
    );
    expect(
      securityStatusFrom({
        ...base,
        policy: { requireFor: ["owner"], graceDays: 0 },
        resetEnrolUntil: until,
      }),
    ).toMatchObject(due);
    // Closed window: the policy alone decides again.
    expect(
      securityStatusFrom({ ...base, resetEnrolUntil: new Date(NOW.getTime() - DAY) }),
    ).toMatchObject({ enrolmentDue: true, resetSetupUntil: null });
    expect(
      securityStatusFrom({
        ...base,
        policy: null,
        resetEnrolUntil: new Date(NOW.getTime() - DAY),
      }),
    ).toMatchObject({ requirement: "none", enrolmentDue: false, resetSetupUntil: null });
    // Enrolled again: nothing to set up, whatever the window says.
    expect(
      securityStatusFrom({
        ...base,
        factors: { passkeys: 1, totp: false },
        resetEnrolUntil: until,
      }),
    ).toMatchObject({ enrolmentDue: false, resetSetupUntil: null, graceEndsAt: null });
  });
});

describe("native passkey helpers", () => {
  const client = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

  it("accepts only an allowed origin on a create ceremony", () => {
    const allowed = ["https://academorix.com"];
    expect(
      nativeOriginOf(
        client({ type: "webauthn.create", origin: "https://academorix.com" }),
        allowed,
      ),
    ).toBe("https://academorix.com");
    expect(
      nativeOriginOf(client({ type: "webauthn.create", origin: "https://evil.test" }), allowed),
    ).toBeNull();
    expect(
      nativeOriginOf(client({ type: "webauthn.get", origin: "https://academorix.com" }), allowed),
    ).toBeNull();
    expect(nativeOriginOf("not-json", allowed)).toBeNull();
  });

  it("picks the passkey challenge cookie out of Set-Cookie", () => {
    expect(
      challengeCookie([
        "better-auth.session_token=x; Path=/",
        "__Secure-better-auth.better-auth-passkey=abc.def; Max-Age=300; HttpOnly",
      ]),
    ).toBe("__Secure-better-auth.better-auth-passkey=abc.def");
    expect(challengeCookie(["better-auth.session_token=x"])).toBeNull();
  });
});

describe("GET /identity/me/security", () => {
  it("reads factors, the academy policy and stamps the grace start once", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Sec group",
      slug: testSlug("sec"),
      name: "Sec academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const u = await identity.createUser({
      email: `${testSlug("sec")}@example.test`,
      name: "Sara Admin",
      password: null,
      givenName: "Sara",
      familyName: "Admin",
    });
    await identity.addMembership({ userId: u.userId, tenantId: t.tenantId, personas: [] });
    const a = authAs({
      tenantID: t.tenantId,
      userID: u.userId,
      grants: [grant("coach", t.rootPath)],
    });

    // Coach is outside the default policy (owner, admin, finance, front desk) and not a protected role
    // (PROTECTED_ROLES), so nothing is asked — securityStatusFrom recommends only to those.
    const before = await identity.mySecurity({ authData: a });
    expect(before).toMatchObject({
      passkeys: 0,
      totp: false,
      backupCodesRemaining: null,
      requirement: "none",
      graceEndsAt: null,
      hasPassword: false,
    });

    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "security.factor.requireFor",
        value: ["owner", "admin", "finance", "front_desk", "coach"],
      },
      { authData: owner },
    );
    const first = await identity.mySecurity({ authData: a });
    expect(first.requirement).toBe("required");
    expect(first.enrolmentDue).toBe(false);
    expect(Date.parse(first.graceEndsAt!)).toBeGreaterThan(Date.now() + 13 * DAY);
    // The grace start is stamped once: a second read reports the same deadline.
    const again = await identity.mySecurity({ authData: a });
    expect(again.graceEndsAt).toBe(first.graceEndsAt);

    // Another tenant's member is not covered by this academy's policy.
    const other = authAs({ tenantID: null, userID: u.userId });
    expect((await identity.mySecurity({ authData: other })).requirement).toBe("none");
  });

  it("says whether the account has a password (two-step asks for it)", async () => {
    const withPassword = await identity.createUser({
      email: `${testSlug("pw")}@example.test`,
      name: "Paula Password",
      password: "a long enough test password 7",
      givenName: "Paula",
      familyName: "Password",
    });
    const passkeyOnly = await identity.createUser({
      email: `${testSlug("nopw")}@example.test`,
      name: "Nadia Nopass",
      password: null,
      givenName: "Nadia",
      familyName: "Nopass",
    });
    const as = (userID: string) => authAs({ tenantID: null, userID });
    expect((await identity.mySecurity({ authData: as(withPassword.userId) })).hasPassword).toBe(
      true,
    );
    expect((await identity.mySecurity({ authData: as(passkeyOnly.userId) })).hasPassword).toBe(
      false,
    );
  });

  describe("emailCode: the server's answer for the emailed code (ACA-2901 f3)", () => {
    const readFlag = emailStepUpGate.read;
    afterEach(() => {
      emailStepUpGate.read = readFlag;
    });

    it("never for an operator, flag on or off; a member with no factor always", async () => {
      const u = await identity.createUser({
        email: `${testSlug("ec")}@example.test`,
        name: "Omar Operator",
        password: null,
        givenName: "Omar",
        familyName: "Operator",
      });
      const member = authAs({ tenantID: null, userID: u.userId });
      for (const on of [true, false]) {
        emailStepUpGate.read = async () => on;
        expect(
          (await identity.mySecurity({ authData: { ...member, operator: true } })).emailCode,
        ).toBe(false);
        expect((await identity.mySecurity({ authData: member })).emailCode).toBe(true);
      }
    });
  });
});
