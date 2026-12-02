import { resolvePermissions } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import type { GrantData } from "../auth-data";
import { toIamGrants } from "../grants";
import { isLimitedPermission, limitedAt, limitGrantData } from "../staff-limits";

/*
 * ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers never see medical,
 * safeguarding or payroll data, whatever role they hold. Pure: the grants iam hands AuthData for a
 * limited member, checked through the same resolver every service uses.
 */

const g = (over: Partial<GrantData>): GrantData => ({
  id: "grt_1",
  role: null,
  permission: null,
  scopePath: "acad",
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...over,
});

const holds = (grants: GrantData[], permission: string) =>
  resolvePermissions(toIamGrants({ userID: "usr_1", grants }), null).has(permission as never) ||
  (
    resolvePermissions(toIamGrants({ userID: "usr_1", grants }), null).conditional.get(
      permission as never,
    ) ?? []
  ).length > 0;

describe("which permissions are limited", () => {
  it("every medical and payroll key, safeguarding cases and oversight", () => {
    for (const p of [
      "medical.card.read",
      "medical.status.read",
      "medical.profile.read",
      "medical.clearance.manage",
      "payroll.view",
      "payroll.export",
      "safeguarding.cases.read",
      "safeguarding.cases.manage",
      "messages.oversee",
      "community.oversee",
      "audit.reveal_special",
    ])
      expect(isLimitedPermission(p)).toBe(true);
  });

  it("never raising a concern, nor ordinary coaching work", () => {
    for (const p of [
      "safeguarding.concern.raise",
      "attendance.mark",
      "people.view",
      "expenses.submit",
    ])
      expect(isLimitedPermission(p)).toBe(false);
  });
});

describe("the grants of a limited member", () => {
  it("a coach keeps coaching but loses the on-duty medical card", () => {
    const coach = [g({ role: "coach", scopePath: "acad.u10" })];
    expect(holds(coach, "medical.card.read")).toBe(true);
    const limited = limitGrantData(coach);
    expect(limited.every((x) => x.role === null)).toBe(true);
    expect(holds(limited, "medical.card.read")).toBe(false);
    expect(limited.every((x) => x.scopePath === "acad.u10")).toBe(true);
    expect(limited.length).toBeGreaterThan(0);
  });

  it("the safeguarding lead role reads no case", () => {
    const limited = limitGrantData([g({ role: "dsl" })]);
    expect(holds(limited, "safeguarding.cases.read")).toBe(false);
    expect(holds(limited, "safeguarding.cases.manage")).toBe(false);
    expect(holds(limited, "messages.oversee")).toBe(false);
  });

  it("the medical role reads no profile", () => {
    const limited = limitGrantData([g({ role: "medical" })]);
    for (const p of ["medical.profile.read", "medical.profile.edit", "medical.card.read"])
      expect(holds(limited, p)).toBe(false);
  });

  it("finance, admin and owner roles lose payroll", () => {
    for (const role of ["finance", "admin", "owner"]) {
      const limited = limitGrantData([g({ role })]);
      expect(holds(limited, "payroll.view")).toBe(false);
      expect(holds(limited, "payroll.export")).toBe(false);
    }
  });

  it("a direct grant of a limited permission is dropped; others stay as given", () => {
    const kept = g({ id: "grt_2", permission: "people.view" });
    expect(limitGrantData([g({ permission: "payroll.view" }), kept])).toEqual([kept]);
  });

  it("an unknown role is dropped (fails closed) and the dates stay", () => {
    expect(limitGrantData([g({ role: "no_such_role" })])).toEqual([]);
    const dated = limitGrantData([
      g({ role: "coach", startsAt: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z" }),
    ]);
    expect(
      dated.every(
        (x) => x.startsAt === "2026-01-01T00:00:00Z" && x.expiresAt === "2027-01-01T00:00:00Z",
      ),
    ).toBe(true);
  });

  it("anyone can still raise a concern", () => {
    expect(holds(limitGrantData([g({ role: "coach" })]), "safeguarding.concern.raise")).toBe(
      holds([g({ role: "coach" })], "safeguarding.concern.raise"),
    );
  });
});

describe("when the limits apply", () => {
  const now = new Date("2026-12-02T10:00:00Z");

  it("a volunteer always; someone under 18 until their 18th birthday", () => {
    expect(limitedAt({ volunteer: true, adultOn: null }, now)).toBe(true);
    expect(limitedAt({ volunteer: false, adultOn: "2026-12-03" }, now)).toBe(true);
    expect(limitedAt({ volunteer: false, adultOn: "2026-12-02" }, now)).toBe(false);
  });

  it("no record, or an adult employee: never", () => {
    expect(limitedAt(null, now)).toBe(false);
    expect(limitedAt({ volunteer: false, adultOn: null }, now)).toBe(false);
  });
});
