import { describe, expect, it } from "vitest";

import { consoleRolesWith, roleCan, tenancyPermissionCheck, type AcademorixGrant } from "./academy";

/* Front desk (M9): who runs the desk, who checks in at the gate, who sees the inbox. */

describe("front desk permissions", () => {
  it("gives the desk to owners, admins, branch managers and front desk staff", () => {
    expect(consoleRolesWith("reception.use")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
    ]);
    expect(consoleRolesWith("visitors.manage")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
    ]);
    expect(consoleRolesWith("approvals.view")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
      "finance",
    ]);
    expect(roleCan("finance", "reception.use")).toBe(false);
    expect(roleCan("front_desk", "leave.approve")).toBe(false);
    expect(roleCan("branch_manager", "leave.approve")).toBe(true);
  });

  it("lets head coaches check in at the gate — scoped by their team grant — but not assistants", () => {
    expect(roleCan("head_coach", "reception.checkin")).toBe(true);
    expect(roleCan("coach", "reception.checkin")).toBe(false);
    const grants: AcademorixGrant[] = [
      { id: "g1", subjectId: "usr_omar", role: "head_coach", scopePath: "elite.fc.u10" },
    ];
    const can = tenancyPermissionCheck(() => ({ grants, subject: { id: "usr_omar" } }));
    expect(can("reception.checkin", null)).toBe(true);
    expect(can("reception.checkin", { path: "elite.fc.u10" })).toBe(true);
    expect(can("reception.checkin", { path: "elite.aquatics" })).toBe(false);
    expect(can("reception.use", null)).toBe(false);
  });
});
