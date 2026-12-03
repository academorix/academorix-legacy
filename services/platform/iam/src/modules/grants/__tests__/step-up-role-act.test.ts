/**
 * @file step-up-role-act.test.ts
 * @description Which "Confirm it's you" act a role change is (ACA-3565, CTO ruling 3 Dec): giving
 * admin, or any role or permission that can do an always-asked act, is the always-asked
 * `privilegedRole`; every other role change is `roleChange` (the academy's row). Pure: runs
 * without Encore.
 * Governing contract: services/platform/iam/src/modules/grants/functions/step-up-role-act.function.ts.
 */
import { ACADEMORIX_PERMISSIONS, roleMayHave } from "@academorix/iam";
import { STEP_UP_ALWAYS_ACTIONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  PRIVILEGED_PERMISSIONS,
  STEP_UP_ALWAYS_PERMISSIONS,
  givesPrivilegedReach,
  roleChangeAct,
  staffImportAct,
} from "../functions/step-up-role-act.function";

describe("the always-asked acts' permissions", () => {
  it("names a real permission for every always-asked act", () => {
    for (const act of STEP_UP_ALWAYS_ACTIONS) {
      const perms = STEP_UP_ALWAYS_PERMISSIONS[act];
      expect(perms.length, act).toBeGreaterThan(0);
      for (const p of perms) expect([...ACADEMORIX_PERMISSIONS.keys], p).toContain(p);
    }
  });
});

describe("roleChangeAct", () => {
  it("makes giving owner or admin always asked", () => {
    expect(roleChangeAct({ role: "admin" })).toBe("privilegedRole");
    expect(roleChangeAct({ role: "owner" })).toBe("privilegedRole");
  });

  it("makes any role that can do an always-asked act always asked (finance: payouts, payroll)", () => {
    expect(roleMayHave("finance", "payroll.export")).toBe(true);
    expect(roleChangeAct({ role: "finance" })).toBe("privilegedRole");
  });

  it("leaves a role with no always-asked reach on the academy's row", () => {
    for (const role of ["coach", "head_coach", "front_desk"]) {
      expect(
        PRIVILEGED_PERMISSIONS.some((p) => roleMayHave(role, p)),
        role,
      ).toBe(false);
      expect(roleChangeAct({ role }), role).toBe("roleChange");
    }
  });

  it("decides a single permission by the permission", () => {
    expect(roleChangeAct({ permission: "payroll.export" })).toBe("privilegedRole");
    expect(roleChangeAct({ permission: "settings.tenant.edit" })).toBe("privilegedRole");
    expect(roleChangeAct({ permission: "finance.manage" })).toBe("privilegedRole");
    expect(roleChangeAct({ permission: "expenses.view" })).toBe("roleChange");
  });

  it("decides a custom role by its permissions, and asks when they aren't known", () => {
    const role = "custom:crole_x";
    expect(roleChangeAct({ role, customPermissions: ["expenses.view"] })).toBe("roleChange");
    expect(roleChangeAct({ role, customPermissions: ["expenses.view", "payroll.export"] })).toBe(
      "privilegedRole",
    );
    expect(roleChangeAct({ role, customPermissions: null })).toBe("privilegedRole");
    expect(roleChangeAct({ role })).toBe("privilegedRole");
  });

  it("asks for a role key iam doesn't know (fail closed)", () => {
    expect(givesPrivilegedReach({ role: "no_such_role" })).toBe(true);
  });

  it("is privileged when any one of several changes is", () => {
    expect(roleChangeAct({ role: "coach" }, { role: "admin" })).toBe("privilegedRole");
    expect(roleChangeAct({ role: "coach" }, { role: "front_desk" })).toBe("roleChange");
    expect(roleChangeAct()).toBe("roleChange");
  });
});

describe("staffImportAct", () => {
  const file = (...rows: string[]) => ["email,name,role", ...rows].join("\n");

  it("asks always for a file with an admin row", () => {
    expect(
      staffImportAct(file("a@example.test,Sam Person,coach", "b@example.test,Rana Desk,admin")),
    ).toBe("privilegedRole");
    expect(staffImportAct(file("c@example.test,Ali Money,Finance"))).toBe("privilegedRole");
  });

  it("follows the academy's row for a file of plain roles", () => {
    expect(
      staffImportAct(
        file("a@example.test,Sam Person,coach", "b@example.test,Rana Desk,front_desk"),
      ),
    ).toBe("roleChange");
  });

  it("ignores a row whose role the format doesn't know (it is never invited)", () => {
    expect(staffImportAct(file("a@example.test,Sam Person,wizard"))).toBe("roleChange");
  });
});
