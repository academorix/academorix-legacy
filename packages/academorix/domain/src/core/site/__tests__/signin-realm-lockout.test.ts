import { describe, expect, it } from "vitest";

import {
  defaultSignInPolicy,
  DOMAIN_LAPSE_HIGH_ALERT_DAYS,
  domainLapseAge,
  domainLapseVerdict,
  guestLockout,
  guestLockoutProblem,
  guestMoveProblem,
  isOrganizationGuest,
  lapsedDomainAllows,
  leavesNoVerifiedDomain,
  policyWithoutSsoRequired,
  privilegedHolders,
  SSO_CONNECTION_STATES,
  ssoFloorBinds,
  ssoFloorLockoutProblem,
  ssoFloorSetupPending,
  ssoRequiredDomainProblem,
  type OrgLockoutMember,
} from "../../platform/signin-realm";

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
  });

  it("removing the last domain locks out every owner and admin, never a viewer (auth realm r4)", () => {
    // Nobody "becomes a guest" with no domain left, but single sign-on then signs nobody in.
    expect(leavesNoVerifiedDomain([], ["elitegroup.ae"])).toBe(true);
    expect(guestLockout(ALL, [], ["elitegroup.ae"])).toEqual([founder, admin, onDomain]);
    expect(guestLockout(ALL, [" "], ["elitegroup.ae", "auditors.ae"])).toEqual([
      founder,
      admin,
      onDomain,
    ]);
    // Not a domain change: turning single sign-on on, or an organization that never had one.
    expect(leavesNoVerifiedDomain([], null)).toBe(false);
    expect(leavesNoVerifiedDomain([], [])).toBe(false);
    expect(leavesNoVerifiedDomain(["elitegroup.ae"], ["elitegroup.ae", "auditors.ae"])).toBe(false);
  });

  it("verifying the first domain: everyone off it becomes a guest", () => {
    expect(guestLockout(ALL, ["elitegroup.ae"], [])).toEqual([founder, admin]);
  });

  it("someone already a guest is not newly locked out by a change that keeps them one", () => {
    expect(guestLockout([founder], ["elitegroup.ae", "x.ae"], ["elitegroup.ae"])).toEqual([]);
  });
});

describe("the refusal names who and says what to do", () => {
  it("a change leaving no verified domain says why, and names or counts as the caller may see", () => {
    const named = guestLockoutProblem([founder, onDomain], {
      mayName: true,
      change: "domains",
      noDomainLeft: true,
    });
    expect(named).toContain("would leave no verified domain while single sign-on is required");
    expect(named).toContain("would lock out 2 owners or admins (Huda, Khalid)");
    expect(named).toContain("Verify another domain first, or stop requiring single sign-on");
    const counted = guestLockoutProblem([founder], {
      mayName: false,
      change: "domains",
      noDomainLeft: true,
    });
    expect(counted).toContain("would lock out 1 owner or admin:");
    expect(counted).not.toContain("Khalid");
  });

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

  it("the last verified domain is protected: with none left every owner and admin is locked out (r4)", () => {
    expect(
      domainLapseVerdict({
        ssoRequired: true,
        members: [onDomain, viewer],
        verified: ["elitegroup.ae"],
        domain: "elitegroup.ae",
      }),
    ).toEqual({ kind: "protect", locked: [onDomain] });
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

describe("the r3 verifier's last-domain probe, as a guard (auth realm r4)", () => {
  // zz-verify-r3-lastdomain.test.ts: one verified domain, everyone on it, single sign-on required.
  const a = member("A", "a@d1.com", "admin");
  const o = member("O", "o@d1.com", "owner");

  it("its lapse is protected, naming every owner and admin, and a manual removal locks them out", () => {
    expect(
      domainLapseVerdict({
        ssoRequired: true,
        members: [a, o],
        verified: ["d1.com"],
        domain: "d1.com",
      }),
    ).toEqual({ kind: "protect", locked: [a, o] });
    expect(guestLockout([a, o], [], ["d1.com"])).toEqual([a, o]);
  });

  it("while it stays verified they are not guests, so single sign-on still signs them in", () => {
    expect(isOrganizationGuest(a.email, ["d1.com"])).toBe(false);
    expect(isOrganizationGuest(o.email, ["d1.com"])).toBe(false);
  });
});

describe("a lapsed_protected domain keeps only the lockout protection (CTO ruling, r4)", () => {
  it("lets an existing member's already-linked subject through and refuses anyone new", () => {
    expect(lapsedDomainAllows({ lapsed: true, linkedSubject: true, existingMember: true })).toBe(
      true,
    );
    expect(lapsedDomainAllows({ lapsed: true, linkedSubject: true, existingMember: false })).toBe(
      false,
    );
    expect(lapsedDomainAllows({ lapsed: false, linkedSubject: false, existingMember: false })).toBe(
      true,
    );
  });

  it("links no new subject to a member while it lapses, even an owner's address (r5)", () => {
    // The r4 verifier's takeover: a new provider subject claiming an existing admin's address.
    expect(lapsedDomainAllows({ lapsed: true, linkedSubject: false, existingMember: true })).toBe(
      false,
    );
    expect(lapsedDomainAllows({ lapsed: true, linkedSubject: false, existingMember: false })).toBe(
      false,
    );
    // Proved again: normal linking returns.
    expect(lapsedDomainAllows({ lapsed: false, linkedSubject: false, existingMember: true })).toBe(
      true,
    );
  });

  it("counts whole days and raises the high alert from day 14", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    expect(DOMAIN_LAPSE_HIGH_ALERT_DAYS).toBe(14);
    expect(domainLapseAge("2026-11-15T12:00:01Z", now)).toEqual({ days: 12, high: false });
    expect(domainLapseAge("2026-11-14T12:00:00Z", now)).toEqual({ days: 14, high: true });
    expect(domainLapseAge(new Date("2026-10-01T00:00:00Z"), now).high).toBe(true);
    // No start recorded, or a start in the future: day zero.
    expect(domainLapseAge(null, now)).toEqual({ days: 0, high: false });
    expect(domainLapseAge("2026-12-01T00:00:00Z", now)).toEqual({ days: 0, high: false });
  });
});

describe("requiring single sign-on needs a verified domain (CTO ruling, r5)", () => {
  it("refuses with no verified domain, saying what to do", () => {
    const problem = ssoRequiredDomainProblem([]);
    expect(problem).toContain("Verify at least one domain before requiring single sign-on");
    expect(problem).toContain("lock out every owner and admin");
  });

  it("counts no blank entry as a domain", () => {
    expect(ssoRequiredDomainProblem(["", "  "])).not.toBeNull();
  });

  it("allows it once one domain is verified", () => {
    expect(ssoRequiredDomainProblem(["d1.com"])).toBeNull();
    expect(ssoRequiredDomainProblem([" D1.com ", ""])).toBeNull();
  });

  it("closes the r4 verifier's gap: the lockout rule alone names nobody with no domain", () => {
    const a = member("A", "a@d1.com", "admin");
    expect(guestLockout([a], [], null)).toEqual([]);
    expect(ssoRequiredDomainProblem([])).not.toBeNull();
  });
});

describe("the Ops floor's single sign-on requirement (ACA-2677 item 2)", () => {
  it("allows it when no organization would lock anybody out", () => {
    expect(ssoFloorLockoutProblem([])).toBeNull();
    expect(ssoFloorLockoutProblem([{ accountId: "acc_a", lockedOut: 0, noDomain: false }])).toBe(
      null,
    );
  });

  it("refuses it and counts the people and organizations, ids only", () => {
    const problem = ssoFloorLockoutProblem([
      { accountId: "acc_b", lockedOut: 2, noDomain: false },
      { accountId: "acc_a", lockedOut: 1, noDomain: true },
      { accountId: "acc_c", lockedOut: 0, noDomain: true },
    ]);
    expect(problem).toContain("would lock out 3 owners or admins in 2 organizations: acc_a, acc_b");
    expect(problem).toContain("1 has no verified domain");
    expect(problem).not.toContain("acc_c");
  });

  it("names five organizations at most", () => {
    const orgs = Array.from({ length: 7 }, (_, i) => ({
      accountId: `acc_${i}`,
      lockedOut: 1,
      noDomain: false,
    }));
    expect(ssoFloorLockoutProblem(orgs)).toContain("acc_4 and 2 more");
  });
});

// ACA-2677 finding 1 (CTO ruling 2 Dec 2026): the Ops floor binds only a tested connection.
describe("the Ops floor binds only organizations with a tested connection", () => {
  it("binds a tested connection only", () => {
    expect(SSO_CONNECTION_STATES.filter(ssoFloorBinds)).toEqual(["tested"]);
  });

  it("an untested connection under the floor shows the finish-setup notice", () => {
    expect(
      ssoFloorSetupPending({ floorRequiresSso: true, allowsSso: true, connection: "untested" }),
    ).toBe(true);
  });

  it("no notice without the floor, without single sign-on, with no connection or a tested one", () => {
    expect(
      ssoFloorSetupPending({ floorRequiresSso: false, allowsSso: true, connection: "untested" }),
    ).toBe(false);
    expect(
      ssoFloorSetupPending({ floorRequiresSso: true, allowsSso: false, connection: "untested" }),
    ).toBe(false);
    expect(
      ssoFloorSetupPending({ floorRequiresSso: true, allowsSso: true, connection: "none" }),
    ).toBe(false);
    expect(
      ssoFloorSetupPending({ floorRequiresSso: true, allowsSso: true, connection: "tested" }),
    ).toBe(false);
  });
});
