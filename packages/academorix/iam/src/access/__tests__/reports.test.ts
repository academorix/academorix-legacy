import { describe, expect, it } from "vitest";

import { consoleRolesWith, roleCan } from "../academy";

/* Reports & analytics: operational reports for managers, money reports for finance only. */

describe("report permissions", () => {
  it("shows operational reports to owners, admins, branch managers and finance", () => {
    expect(consoleRolesWith("reports.view")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "finance",
    ]);
    expect(roleCan("viewer", "reports.view")).toBe(true);
  });

  it("restricts finance reports to owner, admin and finance", () => {
    expect(consoleRolesWith("reports.finance")).toEqual(["owner", "admin", "finance"]);
    expect(roleCan("branch_manager", "reports.finance")).toBe(false);
  });

  it("lets managers and finance export; the desk and coaches can't", () => {
    expect(consoleRolesWith("reports.export")).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "finance",
    ]);
    for (const r of ["front_desk", "head_coach", "coach", "guardian", "viewer"])
      expect(roleCan(r, "reports.export")).toBe(false);
  });
});
