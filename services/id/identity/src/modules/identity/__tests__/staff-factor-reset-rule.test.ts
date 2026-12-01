import { describe, expect, it } from "vitest";

import {
  academyRoleOf,
  callerVerdict,
  enrolUntilAfter,
  grantActive,
  holdsOwner,
  isStaffMember,
  reasonOf,
  removedKinds,
  resetWindowOpen,
  rootPathOf,
  STAFF_RESET_ENROL_MS,
  targetVerdict,
  type GrantFacts,
  type TargetFacts,
} from "../actions/staff-factor-reset-rule";

/*
 * ACA-2767, the pure rules of "Reset second step" on Staff detail: who may ask (owners and admins of
 * the whole academy, never an API key, a job or a support session), whom (staff of this academy only,
 * never yourself, an owner only by another owner, never the sole owner, never an account used beyond
 * the academy), the reason, and the set-up window. Run with vitest (no Encore).
 */

const NOW = Date.parse("2026-11-29T10:00:00.000Z");

const g = (
  role: string | null,
  scopePath = "root",
  extra: Partial<GrantFacts> = {},
): GrantFacts => ({
  role,
  permission: null,
  scopePath,
  startsAt: null,
  expiresAt: null,
  ...extra,
});

const facts = (over: Partial<TargetFacts> = {}): TargetFacts => ({
  callerId: "usr_admin",
  targetId: "usr_coach",
  callerRole: "admin",
  member: true,
  staff: true,
  owner: false,
  rootOwners: 1,
  otherAcademies: 0,
  operator: false,
  authority: false,
  hasFactor: true,
  ...over,
});

describe("grants", () => {
  it("a grant counts only between its start and its end", () => {
    expect(grantActive({ startsAt: null, expiresAt: null }, NOW)).toBe(true);
    expect(grantActive({ startsAt: "2026-12-01T00:00:00Z", expiresAt: null }, NOW)).toBe(false);
    expect(grantActive({ startsAt: null, expiresAt: "2026-11-01T00:00:00Z" }, NOW)).toBe(false);
    expect(grantActive({ startsAt: null, expiresAt: "2026-11-29T10:00:00.000Z" }, NOW)).toBe(false);
  });

  it("the root is the first label of a granted path", () => {
    expect(rootPathOf(["acad1.dubai.u12", "acad1"])).toBe("acad1");
    expect(rootPathOf([])).toBeNull();
  });

  it("only an owner or admin grant AT THE ROOT is a role over the whole academy", () => {
    expect(academyRoleOf([g("owner")], "root", NOW)).toBe("owner");
    expect(academyRoleOf([g("admin")], "root", NOW)).toBe("admin");
    expect(academyRoleOf([g("admin"), g("owner")], "root", NOW)).toBe("owner");
    expect(academyRoleOf([g("admin", "root.dubai")], "root", NOW)).toBeNull();
    expect(academyRoleOf([g("owner", "root.dubai")], "root", NOW)).toBeNull();
    expect(academyRoleOf([g("branch_manager")], "root", NOW)).toBeNull();
    expect(
      academyRoleOf([g("admin", "root", { expiresAt: "2026-11-01T00:00:00Z" })], "root", NOW),
    ).toBeNull();
    expect(academyRoleOf([g("owner")], null, NOW)).toBeNull();
  });

  it("staff are staff roles, custom roles and single permissions; families are not", () => {
    expect(isStaffMember([g("coach", "root.dubai.u12")], NOW)).toBe(true);
    expect(isStaffMember([g("viewer")], NOW)).toBe(true);
    expect(isStaffMember([g("dsl")], NOW)).toBe(true);
    expect(isStaffMember([{ ...g(null), permission: "athletes.view" }], NOW)).toBe(true);
    expect(isStaffMember([g("guardian")], NOW)).toBe(false);
    expect(isStaffMember([g("athlete")], NOW)).toBe(false);
    expect(isStaffMember([], NOW)).toBe(false);
    expect(isStaffMember([g("coach", "root", { startsAt: "2026-12-01T00:00:00Z" })], NOW)).toBe(
      false,
    );
    // A role-only permission on its own is never a way in (it can't be granted that way anyway).
    expect(isStaffMember([{ ...g(null), permission: "staff.security.reset" }], NOW)).toBe(false);
  });

  it("an owner grant anywhere makes the target an owner", () => {
    expect(holdsOwner([g("owner", "root.dubai")], NOW)).toBe(true);
    expect(holdsOwner([g("admin")], NOW)).toBe(false);
  });
});

describe("who may ask", () => {
  const ok: { method: string; readOnly: boolean; actingFor: boolean; permitted: boolean } = {
    method: "bearer",
    readOnly: false,
    actingFor: false,
    permitted: true,
  };

  it("an owner or admin of the whole academy with the permission", () => {
    expect(callerVerdict({ ...ok, role: "owner" })).toEqual({ ok: true, role: "owner" });
    expect(callerVerdict({ ...ok, role: "admin" })).toEqual({ ok: true, role: "admin" });
  });

  it("never an API key or a job's read-only AuthData, even an owner's", () => {
    expect(callerVerdict({ ...ok, method: "api_key", role: "owner" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(callerVerdict({ ...ok, readOnly: true, role: "owner" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
  });

  it("never inside a support session", () => {
    expect(callerVerdict({ ...ok, actingFor: true, role: "owner" })).toEqual({
      ok: false,
      refusal: "support_session",
    });
  });

  it("never without the permission at the root, or without the role (a branch admin)", () => {
    expect(callerVerdict({ ...ok, permitted: false, role: "owner" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(callerVerdict({ ...ok, role: null })).toEqual({ ok: false, refusal: "not_allowed" });
  });
});

describe("whom", () => {
  it("an admin resets a coach of this academy", () => {
    expect(targetVerdict(facts())).toEqual({ ok: true });
  });

  it("never yourself", () => {
    expect(targetVerdict(facts({ targetId: "usr_admin" }))).toEqual({ ok: false, refusal: "self" });
  });

  it("someone who is not staff here is not found (tenant isolation, families)", () => {
    expect(targetVerdict(facts({ member: false }))).toEqual({ ok: false, refusal: "not_found" });
    expect(targetVerdict(facts({ staff: false }))).toEqual({ ok: false, refusal: "not_found" });
    // Not found comes before anything about them: no account-wide or factor answer leaks.
    expect(
      targetVerdict(facts({ member: false, otherAcademies: 3, operator: true, hasFactor: false })),
    ).toEqual({ ok: false, refusal: "not_found" });
  });

  it("an owner's factors only by another owner; the sole owner goes to Ops support", () => {
    expect(targetVerdict(facts({ owner: true, rootOwners: 2 }))).toEqual({
      ok: false,
      refusal: "owner_needs_owner",
    });
    expect(targetVerdict(facts({ owner: true, rootOwners: 2, callerRole: "owner" }))).toEqual({
      ok: true,
    });
    expect(targetVerdict(facts({ owner: true, rootOwners: 1, callerRole: "owner" }))).toEqual({
      ok: false,
      refusal: "sole_owner",
    });
  });

  it("an account used beyond this academy is one word, whatever the reason", () => {
    const beyond: Partial<TargetFacts>[] = [
      { otherAcademies: 1 },
      { operator: true },
      { operator: "unknown" },
      { authority: true },
    ];
    for (const over of beyond)
      expect(targetVerdict(facts(over))).toEqual({ ok: false, refusal: "account_wide" });
  });

  it("an account with nothing to remove is refused, after the account-wide check", () => {
    expect(targetVerdict(facts({ hasFactor: false }))).toEqual({
      ok: false,
      refusal: "nothing_to_reset",
    });
    expect(targetVerdict(facts({ hasFactor: false, otherAcademies: 1 }))).toEqual({
      ok: false,
      refusal: "account_wide",
    });
  });
});

describe("reason", () => {
  it("is trimmed and between 5 and 500 characters", () => {
    expect(reasonOf("  Lost her phone at the tournament  ")).toBe(
      "Lost her phone at the tournament",
    );
    expect(reasonOf("abcd")).toBeNull();
    expect(reasonOf("     ")).toBeNull();
    expect(reasonOf("x".repeat(500))).toHaveLength(500);
    expect(reasonOf("x".repeat(501))).toBeNull();
    expect(reasonOf(undefined)).toBeNull();
    expect(reasonOf(42)).toBeNull();
  });

  it("keeps line breaks, refuses hidden and bidirectional characters", () => {
    expect(reasonOf("Lost phone.\nConfirmed in person.")).toBe("Lost phone.\nConfirmed in person.");
    expect(reasonOf("Lost phone‮.enohp")).toBeNull();
    expect(reasonOf("Lost​ phone")).toBeNull();
    expect(reasonOf("Lost\u0007 phone")).toBeNull();
    expect(reasonOf("فقد هاتفه في البطولة")).toBe("فقد هاتفه في البطولة");
  });
});

describe("set-up window", () => {
  it("opens for 7 days", () => {
    expect(STAFF_RESET_ENROL_MS).toBe(7 * 24 * 3_600_000);
    expect(enrolUntilAfter(NOW).toISOString()).toBe("2026-12-06T10:00:00.000Z");
  });

  it("reads open only while the account has no factor and it has not closed", () => {
    const until = new Date("2026-12-06T10:00:00.000Z");
    const now = new Date(NOW);
    expect(resetWindowOpen({ enrolUntil: until, enrolled: false, now })).toEqual(until);
    expect(resetWindowOpen({ enrolUntil: until, enrolled: true, now })).toBeNull();
    expect(resetWindowOpen({ enrolUntil: null, enrolled: false, now })).toBeNull();
    expect(resetWindowOpen({ enrolUntil: until, enrolled: false, now: until })).toBeNull();
  });
});

describe("the member's email", () => {
  it("names each removed factor once; backup codes only when nothing else went", () => {
    expect(removedKinds({ totpRemoved: true, passkeysRemoved: 2, backupCodesRemoved: 10 })).toEqual(
      ["passkey", "totp"],
    );
    expect(removedKinds({ totpRemoved: false, passkeysRemoved: 0, backupCodesRemoved: 3 })).toEqual(
      ["backup_codes"],
    );
    expect(removedKinds({ totpRemoved: false, passkeysRemoved: 0, backupCodesRemoved: 0 })).toEqual(
      [],
    );
  });
});
