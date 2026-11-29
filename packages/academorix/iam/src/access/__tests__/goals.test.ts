import { describe, expect, it } from "vitest";

import { consoleRolesWith, roleCan, roleMayHave } from "../academy";

/* Goals: coaches manage their teams' goals, athletes and guardians see and propose. */

describe("goal permissions", () => {
  it("lets owners and admins manage every goal, coaches their own teams'", () => {
    expect(consoleRolesWith("goals.manage")).toEqual(["owner", "admin"]);
    for (const r of ["coach", "head_coach"]) {
      expect(roleCan(r, "goals.manage")).toBe(false);
      expect(roleMayHave(r, "goals.manage")).toBe(true);
    }
    for (const r of ["branch_manager", "front_desk", "finance", "guardian", "athlete", "viewer"])
      expect(roleMayHave(r, "goals.manage")).toBe(false);
  });

  it("keeps the goal limit setting to owners and admins", () => {
    expect(consoleRolesWith("goals.settings")).toEqual(["owner", "admin"]);
    expect(roleMayHave("head_coach", "goals.settings")).toBe(false);
  });

  it("lets athletes and guardians see and propose (their own); the desk and finance see nothing", () => {
    for (const r of ["athlete", "guardian"]) {
      expect(roleMayHave(r, "goals.view")).toBe(true);
      expect(roleMayHave(r, "goals.propose")).toBe(true);
      expect(roleCan(r, "goals.view")).toBe(false);
    }
    expect(roleMayHave("coach", "goals.propose")).toBe(false);
    expect(roleCan("branch_manager", "goals.view")).toBe(true);
    for (const r of ["front_desk", "finance", "medical"])
      expect(roleMayHave(r, "goals.view")).toBe(false);
  });
});
