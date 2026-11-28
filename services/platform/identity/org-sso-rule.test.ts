import { describe, expect, it } from "vitest";

import {
  orgSsoMethodOf,
  orgSsoVerdict,
  type OrgSsoMembership,
  type OrgSsoMethod,
} from "./org-sso-rule";

/* The organization single sign-on rule on its own (CTO ruling, 28 Nov 2026; org-sso-rule.ts). */

const strict = (role: string, accountId = "acc_elite"): OrgSsoMembership => ({
  accountId,
  name: "Elite Sports Group",
  role,
  ssoRequired: true,
});
const open = (role: string): OrgSsoMembership => ({ ...strict(role), ssoRequired: false });
/** Every way in but single sign-on. */
const NOT_SSO: OrgSsoMethod[] = [
  "passkey",
  "password",
  "email_link",
  "email_code",
  "google",
  "apple",
  "uae_pass",
  "unrecorded",
];
const OWNER_REFUSED: OrgSsoMethod[] = [
  "password",
  "email_link",
  "email_code",
  "google",
  "unrecorded",
];
const SOME: OrgSsoMethod[] = ["passkey", "password", "email_code", "unrecorded"];

describe("organization single sign-on: the rule", () => {
  it("reads the way in from the endpoint that makes the session", () => {
    expect(orgSsoMethodOf("/passkey/verify-authentication")).toBe("passkey");
    expect(orgSsoMethodOf("/sign-in/email")).toBe("password");
    expect(orgSsoMethodOf("/two-factor/verify-totp")).toBe("password");
    expect(orgSsoMethodOf("/magic-link/verify")).toBe("email_link");
    expect(orgSsoMethodOf("/sign-in/email-otp")).toBe("email_code");
    expect(orgSsoMethodOf("/sso/redeem")).toBe("sso");
    // Ways in that record no method are still ways in.
    expect(orgSsoMethodOf("/sign-in/social")).toBe("unrecorded");
    expect(orgSsoMethodOf("/one-tap/callback")).toBe("unrecorded");
    expect(orgSsoMethodOf("/phone-number/verify")).toBe("unrecorded");
    // A session re-issued by a settings change, or one made from another session, is no sign-in.
    expect(orgSsoMethodOf("/two-factor/enable")).toBeNull();
    expect(orgSsoMethodOf(undefined)).toBeNull();
  });

  it("refuses every way in but single sign-on to a member", () => {
    for (const method of NOT_SSO)
      expect(orgSsoVerdict(method, [strict("admin")])).toEqual({
        kind: "refuse",
        accountId: "acc_elite",
        name: "Elite Sports Group",
      });
    expect(orgSsoVerdict("passkey", [strict("viewer")]).kind).toBe("refuse");
    expect(orgSsoVerdict("sso", [strict("admin")])).toEqual({ kind: "allow" });
  });

  it("keeps exactly one break-glass way in for an owner: a passkey", () => {
    expect(orgSsoVerdict("passkey", [strict("owner")])).toEqual({
      kind: "break_glass",
      accountIds: ["acc_elite"],
    });
    for (const method of OWNER_REFUSED)
      expect(orgSsoVerdict(method, [strict("owner")]).kind).toBe("refuse");
    expect(orgSsoVerdict("sso", [strict("owner")])).toEqual({ kind: "allow" });
  });

  it("needs the break-glass right in every organization that requires single sign-on", () => {
    const both = [strict("owner", "acc_b"), strict("admin", "acc_a")];
    expect(orgSsoVerdict("passkey", both)).toEqual({
      kind: "refuse",
      accountId: "acc_a",
      name: "Elite Sports Group",
    });
    expect(orgSsoVerdict("passkey", [strict("owner", "acc_b"), strict("owner", "acc_a")])).toEqual({
      kind: "break_glass",
      accountIds: ["acc_a", "acc_b"],
    });
    // An organization that doesn't require it neither refuses nor counts as break-glass.
    expect(
      orgSsoVerdict("passkey", [strict("owner"), { ...open("viewer"), accountId: "acc_z" }]),
    ).toEqual({ kind: "break_glass", accountIds: ["acc_elite"] });
  });

  it("changes nothing where no organization requires single sign-on, or for a non-sign-in", () => {
    for (const role of ["owner", "admin", "viewer"])
      for (const method of SOME)
        expect(orgSsoVerdict(method, [open(role)])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict("password", [])).toEqual({ kind: "allow" });
    expect(orgSsoVerdict(null, [strict("viewer")])).toEqual({ kind: "allow" });
  });
});
