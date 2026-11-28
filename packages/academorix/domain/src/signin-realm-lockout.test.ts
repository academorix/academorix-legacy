import { describe, expect, it } from "vitest";

import { guestLockout, guestLockoutProblem, type OrgLockoutMember } from "./signin-realm";

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; signin-realm.ts): requiring single sign-on, or a domain
 * change while it is required, is refused while any owner or admin would become a guest.
 */

const member = (name: string, email: string | null, role: string): OrgLockoutMember => ({
  userId: `usr_${name.toLowerCase()}`,
  name,
  email,
  role,
});

const founder = member("Khalid", "khalid@gmail.com", "owner");
const admin = member("Mariam", "mariam@auditors.ae", "admin");
const viewer = member("Omar", "omar@auditors.ae", "viewer");
const onDomain = member("Huda", "huda@elitegroup.ae", "owner");
const ALL = [founder, admin, viewer, onDomain];

describe("who a change would lock out", () => {
  it("turning single sign-on on: every off-domain owner and admin, never a viewer", () => {
    expect(guestLockout(ALL, ["elitegroup.ae"], null)).toEqual([founder, admin]);
  });

  it("an organization with no verified domain has no guests, so nobody is locked out", () => {
    expect(guestLockout(ALL, [], null)).toEqual([]);
  });

  it("removing a domain: the owners and admins who were on it and are on no other", () => {
    const before = ["elitegroup.ae", "auditors.ae"];
    expect(guestLockout(ALL, ["elitegroup.ae"], before)).toEqual([admin]);
    // Removing the last domain leaves no guests at all: nobody becomes one.
    expect(guestLockout(ALL, [], ["elitegroup.ae"])).toEqual([]);
  });

  it("verifying the first domain: everyone off it becomes a guest", () => {
    expect(guestLockout(ALL, ["elitegroup.ae"], [])).toEqual([founder, admin]);
  });

  it("someone already a guest is not newly locked out by a change that keeps them one", () => {
    expect(guestLockout([founder], ["elitegroup.ae", "x.ae"], ["elitegroup.ae"])).toEqual([]);
  });
});

describe("the refusal names who and says what to do", () => {
  it("names the people for a caller who may already see the members", () => {
    const problem = guestLockoutProblem([founder, admin], { mayName: true, change: "require_sso" });
    expect(problem).toContain("Requiring single sign-on now would lock out 2 owners or admins");
    expect(problem).toContain("(Khalid, Mariam)");
    expect(problem).toContain("make them viewers");
  });

  it("counts them, with no name, for a caller who may not see the members", () => {
    const problem = guestLockoutProblem([founder, admin], { mayName: false, change: "domains" });
    expect(problem).toContain("This domain change would lock out 2 owners or admins:");
    expect(problem).not.toContain("Khalid");
    expect(problem).not.toContain("Mariam");
  });

  it("one person reads as one", () => {
    expect(guestLockoutProblem([admin], { mayName: true, change: "domains" })).toContain(
      "would lock out 1 owner or admin (Mariam)",
    );
  });

  it("nobody locked out: no refusal", () => {
    expect(guestLockoutProblem([], { mayName: true, change: "require_sso" })).toBeNull();
  });
});
