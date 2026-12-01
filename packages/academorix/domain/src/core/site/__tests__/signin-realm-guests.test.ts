import { describe, expect, it } from "vitest";

import {
  emailDomainOf,
  guestMayHoldRole,
  isOrganizationGuest,
  ORG_GUEST_FORBIDDEN_ROLES,
  ORG_GUEST_SIGN_IN_METHODS,
} from "../../platform/signin-realm";

/* Guests of an organization that requires single sign-on (option A, FIG-88; signin-realm.ts). */

describe("who is a guest", () => {
  const verified = ["elitegroup.ae", "elitegroup.sa"];

  it("an address on a verified domain is a member the single sign-on rule binds", () => {
    expect(isOrganizationGuest("mariam@elitegroup.ae", verified)).toBe(false);
    expect(isOrganizationGuest("  Omar@EliteGroup.SA ", verified)).toBe(false);
  });

  it("an address off every verified domain is a guest, a subdomain included", () => {
    expect(isOrganizationGuest("auditor@kpmg.example", verified)).toBe(true);
    expect(isOrganizationGuest("noor@mail.elitegroup.ae", verified)).toBe(true);
    expect(isOrganizationGuest("elitegroup.ae@other.example", verified)).toBe(true);
  });

  it("no address, or one without a domain, is never on a domain", () => {
    expect(isOrganizationGuest(null, verified)).toBe(true);
    expect(isOrganizationGuest("", verified)).toBe(true);
    expect(isOrganizationGuest("no-at-sign", verified)).toBe(true);
  });

  it("an organization with no verified domain has no guests", () => {
    expect(isOrganizationGuest("auditor@kpmg.example", [])).toBe(false);
    expect(isOrganizationGuest("auditor@kpmg.example", ["  "])).toBe(false);
  });

  it("re-classifies when a domain is verified or removed", () => {
    expect(isOrganizationGuest("sara@elitegroup.sa", ["elitegroup.ae"])).toBe(true);
    expect(isOrganizationGuest("sara@elitegroup.sa", ["elitegroup.ae", "elitegroup.sa"])).toBe(
      false,
    );
    expect(isOrganizationGuest("sara@elitegroup.sa", ["elitegroup.ae"])).toBe(true);
  });
});

describe("what a guest may do", () => {
  it("signs in with a passkey or an email code, and nothing else", () => {
    expect([...ORG_GUEST_SIGN_IN_METHODS].sort()).toEqual(["email_code", "passkey"]);
  });

  it("never holds an owner or admin role; a viewer is fine", () => {
    expect([...ORG_GUEST_FORBIDDEN_ROLES].sort()).toEqual(["admin", "owner"]);
    expect(guestMayHoldRole("owner")).toBe(false);
    expect(guestMayHoldRole("admin")).toBe(false);
    expect(guestMayHoldRole("viewer")).toBe(true);
  });
});

describe("the domain of an address", () => {
  it("is the part after the last @, lower case, without a trailing dot", () => {
    expect(emailDomainOf("A@B@Example.COM.")).toBe("example.com");
    expect(emailDomainOf("@example.com")).toBeNull();
    expect(emailDomainOf("x@")).toBeNull();
    expect(emailDomainOf(undefined)).toBeNull();
  });
});
