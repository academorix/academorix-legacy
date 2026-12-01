import type { SignInMethod } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  orgSsoAttemptLabel,
  orgSsoAttemptOf,
  orgSsoVerdict,
  type OrgSsoAcademyRole,
  type OrgSsoAttempt,
  type OrgSsoMembership,
} from "../actions/org-sso-rule";

/* The organization single sign-on rule on its own (CTO ruling, 28 Nov 2026; org-sso-rule.ts). */

const strict = (role: string, accountId = "acc_elite"): OrgSsoMembership => ({
  accountId,
  name: "Elite Sports Group",
  role,
  ssoRequired: true,
});
const open = (role: string): OrgSsoMembership => ({ ...strict(role), ssoRequired: false });
const signIn = (method: SignInMethod | "other"): OrgSsoAttempt => ({ kind: "sign_in", method });
/** A create on `path` with no derived mark and no prior session. */
const at = (path: string | null | undefined, priorSession = false): OrgSsoAttempt =>
  orgSsoAttemptOf({ path, derived: null, priorSession });
const refusedBy = { kind: "refuse", accountId: "acc_elite", name: "Elite Sports Group" };

/** Every way in but single sign-on. */
const NOT_SSO: OrgSsoAttempt[] = [
  signIn("passkey"),
  signIn("password"),
  signIn("email_link"),
  signIn("email_code"),
  signIn("google"),
  signIn("apple"),
  signIn("uae_pass"),
  signIn("other"),
];
const OWNER_REFUSED: OrgSsoAttempt[] = [
  signIn("password"),
  signIn("email_link"),
  signIn("email_code"),
  signIn("google"),
  signIn("other"),
];
const SOME: OrgSsoAttempt[] = [signIn("passkey"), signIn("password"), signIn("other")];

/**
 * Better Auth paths that make a session but are on no allow-list: each must be refused for a
 * strict member and allowed for anyone else. `/verify-email` is the r5 finding (its automatic
 * sign-in made a full session without single sign-on).
 */
const UNLISTED = [
  "/verify-email",
  "/sign-up/email",
  "/change-password",
  "/sign-in/social",
  "/callback/:id",
  "/oauth2/callback/:providerId",
  "/sign-in/phone-number",
  "/phone-number/verify",
  "/one-tap/callback",
  "/sign-in/anonymous",
  "/admin/impersonate-user",
  "/device/token",
  "/operator/sign-in/code",
  "/a-path-added-next-year",
  undefined,
  null,
];

describe("organization single sign-on: the rule", () => {
  it("reads the way in from the endpoint that makes the session", () => {
    expect(at("/passkey/verify-authentication")).toEqual(signIn("passkey"));
    expect(at("/sign-in/email")).toEqual(signIn("password"));
    expect(at("/magic-link/verify")).toEqual(signIn("email_link"));
    expect(at("/sign-in/email-otp")).toEqual(signIn("email_code"));
    expect(at("/sso/redeem")).toEqual({ kind: "sso" });
    // Every path the allow-list doesn't name is a way in like any other, never "no sign-in".
    for (const path of UNLISTED) expect(at(path)).toEqual(signIn("other"));
    expect(orgSsoAttemptLabel(at("/verify-email"))).toBe("other");
    expect(orgSsoAttemptLabel(at("/sso/redeem"))).toBe("sso");
  });

  it("refuses every path it doesn't list to a strict member, and allows it to anyone else", () => {
    for (const path of UNLISTED) {
      expect(orgSsoVerdict(at(path), [strict("viewer")])).toEqual(refusedBy);
      // The owner's break-glass is a passkey only: an unlisted path is refused to an owner too.
      expect(orgSsoVerdict(at(path), [strict("owner")])).toEqual(refusedBy);
      expect(orgSsoVerdict(at(path), [open("viewer")])).toEqual({ kind: "allow" });
      expect(orgSsoVerdict(at(path), [])).toEqual({ kind: "allow" });
    }
  });

  it("refuses every way in but single sign-on to a member", () => {
    for (const attempt of NOT_SSO)
      expect(orgSsoVerdict(attempt, [strict("admin")])).toEqual(refusedBy);
    expect(orgSsoVerdict(signIn("passkey"), [strict("viewer")]).kind).toBe("refuse");
    expect(orgSsoVerdict({ kind: "sso" }, [strict("admin")])).toEqual({ kind: "allow" });
  });

  it("keeps exactly one break-glass way in for an owner: a passkey", () => {
    expect(orgSsoVerdict(signIn("passkey"), [strict("owner")])).toEqual({
      kind: "break_glass",
      accountIds: ["acc_elite"],
    });
    for (const attempt of OWNER_REFUSED)
      expect(orgSsoVerdict(attempt, [strict("owner")]).kind).toBe("refuse");
    expect(orgSsoVerdict({ kind: "sso" }, [strict("owner")])).toEqual({ kind: "allow" });
  });

  it("needs the break-glass right in every organization that requires single sign-on", () => {
    const both = [strict("owner", "acc_b"), strict("admin", "acc_a")];
    expect(orgSsoVerdict(signIn("passkey"), both)).toEqual({
      kind: "refuse",
      accountId: "acc_a",
      name: "Elite Sports Group",
    });
    expect(
      orgSsoVerdict(signIn("passkey"), [strict("owner", "acc_b"), strict("owner", "acc_a")]),
    ).toEqual({ kind: "break_glass", accountIds: ["acc_a", "acc_b"] });
    // An organization that doesn't require it neither refuses nor counts as break-glass.
    expect(
      orgSsoVerdict(signIn("passkey"), [
        strict("owner"),
        { ...open("viewer"), accountId: "acc_z" },
      ]),
    ).toEqual({ kind: "break_glass", accountIds: ["acc_elite"] });
  });

  it("lets a derived create through for a strict member only with a live prior session", () => {
    // The desktop exchange: identity's own mark, its browser session checked live by the hook.
    const desktop = (priorSession: boolean) =>
      orgSsoAttemptOf({ path: undefined, derived: "desktop_exchange", priorSession });
    expect(desktop(true)).toEqual({
      kind: "derived",
      via: "desktop_exchange",
      priorSession: true,
    });
    expect(orgSsoVerdict(desktop(true), [strict("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(desktop(false), [strict("viewer")])).toEqual(refusedBy);
    expect(orgSsoVerdict(desktop(false), [strict("owner")])).toEqual(refusedBy);
    expect(orgSsoAttemptLabel(desktop(false))).toBe("desktop_exchange");
    // Better Auth's re-issue of the request's own session (two-step verification on / off, the
    // enrolment confirm): derived only with the prior session.
    for (const path of [
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/verify-totp",
      "/two-factor/verify-otp",
      "/two-factor/verify-backup-code",
    ]) {
      expect(at(path, true)).toEqual({
        kind: "derived",
        via: "session_reissue",
        priorSession: true,
      });
      expect(orgSsoVerdict(at(path, true), [strict("viewer")])).toEqual({ kind: "allow" });
      expect(orgSsoVerdict(at(path, false), [strict("viewer")])).toEqual(refusedBy);
      expect(orgSsoVerdict(at(path, false), [strict("owner")])).toEqual(refusedBy);
    }
    // With no session the verify paths are the sign-in second step: judged as the password first.
    expect(at("/two-factor/verify-totp")).toEqual(signIn("password"));
    expect(at("/two-factor/enable")).toEqual(signIn("other"));
    // A prior session makes no other path derived.
    expect(at("/verify-email", true)).toEqual(signIn("other"));
    expect(at("/sign-in/email", true)).toEqual(signIn("password"));
  });

  it("changes nothing where no organization requires single sign-on", () => {
    for (const role of ["owner", "admin", "viewer"])
      for (const attempt of SOME)
        expect(orgSsoVerdict(attempt, [open(role)])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(signIn("password"), [])).toEqual({ kind: "allow" });
    expect(
      orgSsoVerdict({ kind: "derived", via: "desktop_exchange", priorSession: false }, []),
    ).toEqual({ kind: "allow" });
  });
});

describe("organization single sign-on: OAuth callbacks by template", () => {
  it("reads Google, Apple and UAE PASS from the callback template and provider id", () => {
    const callback = (id: string) =>
      orgSsoAttemptOf({
        path: "/callback/:id",
        params: { id },
        derived: null,
        priorSession: false,
      });
    expect(callback("google")).toEqual(signIn("google"));
    expect(callback("apple")).toEqual(signIn("apple"));
    expect(callback("uaepass")).toEqual(signIn("uae_pass"));
    // Whatever the provider, a strict member is refused it.
    for (const id of ["google", "apple", "uaepass", "github"])
      expect(orgSsoVerdict(callback(id), [strict("owner")])).toEqual(refusedBy);
  });
});

/** Every way in an off-domain guest does not have. */
const OFF_GUEST_WAYS: (SignInMethod | "other")[] = [
  "password",
  "email_link",
  "google",
  "apple",
  "uae_pass",
  "other",
];

describe("organization single sign-on: guests off the verified domains (option A)", () => {
  const guest = (role: string, accountId = "acc_elite"): OrgSsoMembership => ({
    ...strict(role, accountId),
    guest: true,
  });
  const guestRefused = (role: string) => ({
    kind: "refuse_guest_role",
    accountId: "acc_elite",
    name: "Elite Sports Group",
    role,
  });

  it("lets an off-domain guest in with a passkey or an email code", () => {
    expect(orgSsoVerdict(signIn("passkey"), [guest("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(signIn("email_code"), [guest("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(at("/sign-in/email-otp"), [guest("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(at("/email-otp/verify-email"), [guest("viewer")])).toEqual({
      kind: "allow",
    });
  });

  it("refuses an off-domain guest every other way in", () => {
    for (const method of OFF_GUEST_WAYS)
      expect(orgSsoVerdict(signIn(method), [guest("viewer")])).toEqual(refusedBy);
    for (const path of UNLISTED)
      expect(orgSsoVerdict(at(path), [guest("viewer")])).toEqual(refusedBy);
  });

  it("refuses a guest holding an owner or admin role every way in, a passkey included", () => {
    for (const role of ["owner", "admin"])
      for (const attempt of [signIn("passkey"), signIn("email_code"), signIn("password")])
        expect(orgSsoVerdict(attempt, [guest(role)])).toEqual(guestRefused(role));
    // A derived create too: the role is the problem, not the way in.
    expect(
      orgSsoVerdict({ kind: "derived", via: "desktop_exchange", priorSession: true }, [
        guest("admin"),
      ]),
    ).toEqual(guestRefused("admin"));
  });

  it("refuses an on-domain member every path except single sign-on and the owner's break-glass", () => {
    for (const attempt of NOT_SSO) {
      expect(orgSsoVerdict(attempt, [strict("viewer")])).toEqual(refusedBy);
      expect(orgSsoVerdict(attempt, [strict("admin")])).toEqual(refusedBy);
    }
    expect(orgSsoVerdict(signIn("email_code"), [strict("owner")])).toEqual(refusedBy);
    expect(orgSsoVerdict(signIn("passkey"), [strict("owner")])).toEqual({
      kind: "break_glass",
      accountIds: ["acc_elite"],
    });
    expect(orgSsoVerdict({ kind: "sso" }, [strict("viewer")])).toEqual({ kind: "allow" });
  });

  it("a guest's passkey is no break-glass, beside an organization where it is one", () => {
    const mixed = [guest("viewer", "acc_a"), strict("owner", "acc_b")];
    expect(orgSsoVerdict(signIn("passkey"), mixed)).toEqual({
      kind: "break_glass",
      accountIds: ["acc_b"],
    });
    // An email code is a guest's way in but no owner's break-glass: refused by the other.
    expect(orgSsoVerdict(signIn("email_code"), mixed)).toEqual({
      kind: "refuse",
      accountId: "acc_b",
      name: "Elite Sports Group",
    });
  });

  it("re-classifies with the verified domains: the same person, on then off a domain", () => {
    expect(orgSsoVerdict(signIn("email_code"), [strict("viewer")])).toEqual(refusedBy);
    expect(orgSsoVerdict(signIn("email_code"), [guest("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(signIn("passkey"), [strict("admin")])).toEqual(refusedBy);
    expect(orgSsoVerdict(signIn("passkey"), [guest("admin")])).toEqual(guestRefused("admin"));
  });

  it("a guest in an organization that doesn't require single sign-on is unchanged", () => {
    const relaxed: OrgSsoMembership = { ...guest("admin"), ssoRequired: false };
    expect(orgSsoVerdict(signIn("password"), [relaxed])).toEqual({ kind: "allow" });
  });

  it("lets a guest's derived create through with their live prior session only", () => {
    const desktop = (priorSession: boolean): OrgSsoAttempt => ({
      kind: "derived",
      via: "desktop_exchange",
      priorSession,
    });
    expect(orgSsoVerdict(desktop(true), [guest("viewer")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(desktop(false), [guest("viewer")])).toEqual(refusedBy);
  });
});

/*
 * Auth realm r2, verifier item 4: single sign-on is a way in like the others for a guest holding
 * an owner or admin role. `sso_domains` is unique per domain, so a guest of strict organization A
 * whose address is on a domain organization B's realm verified signs in through B's connection
 * (`/sso/redeem`); A's owner or admin role must still refuse that create.
 */
describe("organization single sign-on: a guest's owner or admin role refuses single sign-on too", () => {
  const guestOf = (role: string, accountId: string, name: string): OrgSsoMembership => ({
    accountId,
    name,
    role,
    ssoRequired: true,
    guest: true,
  });

  it("refuses /sso/redeem for a guest owner or admin of a strict organization", () => {
    for (const role of ["owner", "admin"])
      expect(orgSsoVerdict(at("/sso/redeem"), [guestOf(role, "acc_a", "Org A")])).toEqual({
        kind: "refuse_guest_role",
        accountId: "acc_a",
        name: "Org A",
        role,
      });
  });

  it("cross-realm: a guest admin of strict A signing in through B's connection is refused by A", () => {
    // B verified the person's domain, so they are on-domain (a member) in B and a guest in A.
    const memberships: OrgSsoMembership[] = [
      guestOf("admin", "acc_a", "Org A"),
      { accountId: "acc_b", name: "Org B", role: "viewer", ssoRequired: true },
    ];
    expect(orgSsoVerdict({ kind: "sso" }, memberships)).toEqual({
      kind: "refuse_guest_role",
      accountId: "acc_a",
      name: "Org A",
      role: "admin",
    });
  });

  it("still lets single sign-on through for an on-domain member and a guest viewer", () => {
    expect(orgSsoVerdict({ kind: "sso" }, [strict("owner")])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict({ kind: "sso" }, [guestOf("viewer", "acc_a", "Org A")])).toEqual({
      kind: "allow",
    });
    // A guest admin where single sign-on is not required is unchanged.
    expect(
      orgSsoVerdict({ kind: "sso" }, [
        { ...guestOf("admin", "acc_a", "Org A"), ssoRequired: false },
      ]),
    ).toEqual({ kind: "allow" });
  });
});

/* Auth realm r2, verifier item 5: an ID-token sign-in at /sign-in/social is Google or Apple. */
describe("organization single sign-on: Google One Tap and native sheets", () => {
  const social = (provider: string): OrgSsoAttempt =>
    orgSsoAttemptOf({
      path: "/sign-in/social",
      body: { provider, idToken: { token: "eyJ.t" } },
      derived: null,
      priorSession: false,
    });

  it("reads them as google and apple, and refuses them to a strict member", () => {
    expect(social("google")).toEqual(signIn("google"));
    expect(social("apple")).toEqual(signIn("apple"));
    expect(orgSsoVerdict(social("google"), [strict("owner")])).toEqual(refusedBy);
    expect(orgSsoVerdict(social("apple"), [strict("viewer")])).toEqual(refusedBy);
    expect(orgSsoVerdict(social("google"), [open("viewer")])).toEqual({ kind: "allow" });
  });
});

/*
 * CTO ruling c: in an academy of an organization that requires single sign-on, a guest never holds
 * the academy's owner or admin role, a custom role ranking at admin, or a management permission.
 * The hook passes such grants as academy roles (iam decides which are forbidden).
 */
describe("organization single sign-on: a guest's forbidden academy-level role", () => {
  const academyRole = (over: Partial<OrgSsoAcademyRole> = {}): OrgSsoAcademyRole => ({
    accountId: "acc_elite",
    name: "Elite Sports Group",
    tenantId: "ten_north",
    role: "admin",
    ssoRequired: true,
    guest: true,
    ...over,
  });

  it("refuses every way in, single sign-on included, and names the academy", () => {
    const ways: OrgSsoAttempt[] = [signIn("passkey"), signIn("email_code"), { kind: "sso" }];
    for (const attempt of ways)
      expect(orgSsoVerdict(attempt, [], [academyRole()])).toEqual({
        kind: "refuse_guest_role",
        accountId: "acc_elite",
        name: "Elite Sports Group",
        role: "admin",
        tenantId: "ten_north",
      });
  });

  it("refuses a custom role or a management permission the same way", () => {
    expect(
      orgSsoVerdict(signIn("passkey"), [], [academyRole({ role: "custom:crl_settings" })]).kind,
    ).toBe("refuse_guest_role");
    expect(
      orgSsoVerdict(
        signIn("email_code"),
        [],
        [academyRole({ role: "permission:iam.grants.manage" })],
      ).kind,
    ).toBe("refuse_guest_role");
  });

  it("changes nothing for an on-domain holder or where single sign-on is not required", () => {
    expect(orgSsoVerdict(signIn("password"), [], [academyRole({ guest: false })])).toEqual({
      kind: "allow",
    });
    expect(orgSsoVerdict(signIn("password"), [], [academyRole({ ssoRequired: false })])).toEqual({
      kind: "allow",
    });
  });

  it("an academy role binds no other rule: a guest viewer of the organization keeps their ways in", () => {
    const viewer: OrgSsoMembership = { ...strict("viewer"), guest: true };
    expect(orgSsoVerdict(signIn("email_code"), [viewer], [academyRole({ guest: false })])).toEqual({
      kind: "allow",
    });
  });
});
