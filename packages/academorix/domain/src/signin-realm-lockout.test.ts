import { describe, expect, it } from "vitest";

import {
  defaultSignInPolicy,
  domainLapseVerdict,
  guestLockout,
  guestLockoutProblem,
  guestMoveProblem,
  policyWithoutSsoRequired,
  privilegedHolders,
  type OrgLockoutMember,
} from "./signin-realm";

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

describe("academy-level holders count as owners and admins (auth realm r3)", () => {
  it("folds academy owners to owner and every other forbidden grant to admin, one per person", () => {
    expect(
      privilegedHolders(
        [
          { userId: "usr_b", role: "admin" },
          { userId: "usr_v", role: "viewer" },
        ],
        [
          { userId: "usr_b", role: "owner" },
          { userId: "usr_c", role: "custom:rol_1" },
          { userId: "usr_d", role: "permission:settings.tenant.edit" },
          { userId: "usr_c", role: "admin" },
        ],
      ),
    ).toEqual([
      { userId: "usr_b", role: "owner" },
      { userId: "usr_c", role: "admin" },
      { userId: "usr_d", role: "admin" },
    ]);
  });

  it("an organization owner stays owner when they also hold an academy grant", () => {
    expect(
      privilegedHolders([{ userId: "usr_a", role: "owner" }], [{ userId: "usr_a", role: "admin" }]),
    ).toEqual([{ userId: "usr_a", role: "owner" }]);
  });

  it("an academy-level admin off the remaining domains is locked out like an organization one", () => {
    const academyAdmin = member("Salma", "salma@auditors.ae", "admin");
    expect(
      guestLockout([academyAdmin], ["elitegroup.ae"], ["elitegroup.ae", "auditors.ae"]),
    ).toEqual([academyAdmin]);
  });
});

describe("the daily DNS re-check never locks out an owner or admin (auth realm r3, default 3)", () => {
  const verified = ["elitegroup.ae", "auditors.ae"];

  it("drops a lapsed domain nobody privileged depends on", () => {
    expect(
      domainLapseVerdict({
        ssoRequired: true,
        members: [onDomain],
        verified,
        domain: "auditors.ae",
      }),
    ).toEqual({ kind: "drop" });
  });

  it("protects a lapsed domain whose drop would make an owner or admin a guest", () => {
    expect(
      domainLapseVerdict({
        ssoRequired: true,
        members: [admin, onDomain, viewer],
        verified,
        domain: "AUDITORS.ae",
      }),
    ).toEqual({ kind: "protect", locked: [admin] });
  });

  it("the last verified domain drops: with no domain left nobody is a guest", () => {
    expect(
      domainLapseVerdict({
        ssoRequired: true,
        members: [onDomain],
        verified: ["elitegroup.ae"],
        domain: "elitegroup.ae",
      }),
    ).toEqual({ kind: "drop" });
  });

  it("an organization that doesn't require single sign-on has nobody to lock out", () => {
    expect(
      domainLapseVerdict({ ssoRequired: false, members: [admin], verified, domain: "auditors.ae" }),
    ).toEqual({ kind: "drop" });
  });
});

describe("moving an academy into a strict organization (auth realm r3, default 5)", () => {
  it("counts the people who would become guests, never names them", () => {
    const one = guestMoveProblem(1, "Elite Group");
    expect(one).toContain("Elite Group requires single sign-on");
    expect(one).toContain("1 person holding an owner, admin or settings-managing role");
    expect(guestMoveProblem(3, "Elite Group")).toContain(
      "3 people holding owner, admin or settings-managing roles",
    );
  });

  it("nobody would: no refusal; a blank name still reads", () => {
    expect(guestMoveProblem(0, "Elite Group")).toBeNull();
    expect(guestMoveProblem(2, " ")).toContain("That organization requires single sign-on");
  });
});

describe("undoing a refused 'require single sign-on' after a later save (auth realm r3)", () => {
  const base = defaultSignInPolicy("organization");

  it("turns the switch off and takes sso out of the required methods, keeping the rest", () => {
    const undone = policyWithoutSsoRequired({
      ...base,
      methods: { allowed: ["sso", "passkey"], required: ["sso", "passkey"] },
      sso: { required: true, jit: true },
      stepUp: { minutes: 5, forRecords: true },
    });
    expect(undone.sso).toEqual({ required: false, jit: true });
    expect(undone.methods).toEqual({ allowed: ["sso", "passkey"], required: ["passkey"] });
    expect(undone.stepUp).toEqual({ minutes: 5, forRecords: true });
  });

  it("sso as the only required method leaves any allowed method (null)", () => {
    const undone = policyWithoutSsoRequired({
      ...base,
      methods: { allowed: ["sso", "passkey"], required: ["sso"] },
      sso: { required: false, jit: false },
    });
    expect(undone.methods.required).toBeNull();
    expect(undone.sso.required).toBe(false);
  });
});
