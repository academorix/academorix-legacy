import {
  FINANCE_OPS_PERMISSIONS,
  type FinanceOpsPermission,
  type Me,
  type Role,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { consoleRolesWith, createConsoleAccessControl } from "../academy";

/*
 * Finance ops (expenses + payroll): iam's roles hold exactly the table the domain and the
 * fixture API enforce, and the console resources gate reads as well as writes.
 */

const meFor = (role: Role): Me =>
  ({
    user: { id: `usr_${role}` },
    grants: [{ role, scopePath: "elite", expiresAt: null }],
    consoleRole: role,
    athleteId: null,
  }) as unknown as Me;
const ac = (role: Role) =>
  createConsoleAccessControl({ getMe: () => meFor(role), moduleLater: (m) => `Available in ${m}` });

describe("finance-ops permissions", () => {
  it("matches FINANCE_OPS_PERMISSIONS for every key", () => {
    for (const [p, roles] of Object.entries(FINANCE_OPS_PERMISSIONS) as [
      FinanceOpsPermission,
      readonly string[],
    ][])
      expect([p, consoleRolesWith(p)]).toEqual([p, roles]);
  });

  it("keeps payroll approval with owners and admins (finance prepares, someone else approves)", () => {
    expect(consoleRolesWith("payroll.approve")).toEqual(["owner", "admin"]);
    expect(consoleRolesWith("expenses.approve_large")).toEqual(["owner", "admin"]);
  });

  it("gates the expense and payroll pages' reads and writes", () => {
    expect(ac("front_desk").decide({ resource: "payroll", action: "list" })).toEqual({
      can: false,
      reason: "Owners, admins and finance only.",
    });
    expect(ac("front_desk").decide({ resource: "expenses", action: "create" }).can).toBe(true);
    expect(ac("front_desk").decide({ resource: "expenses", action: "list" }).can).toBe(false);
    expect(ac("branch_manager").decide({ resource: "expenses", action: "list" }).can).toBe(true);
    expect(ac("finance").decide({ resource: "payroll", action: "create" }).can).toBe(true);
    expect(ac("finance").decide({ resource: "payroll", action: "approve" }).can).toBe(false);
    expect(ac("owner").decide({ resource: "payroll", action: "approve" }).can).toBe(true);
    expect(ac("finance").decide({ resource: "payroll", action: "export" }).can).toBe(true);
  });
});
