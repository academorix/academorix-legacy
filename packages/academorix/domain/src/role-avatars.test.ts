import { describe, expect, it } from "vitest";

import { ROLE_AVATARS, avatarRoleFor, avatarRoleForAny, roleAvatarSlash } from "./role-avatars";

describe("role avatars", () => {
  it("maps every access role and persona to the brand table", () => {
    expect(avatarRoleFor("owner")).toBe("owner");
    for (const r of ["admin", "branch_manager", "front_desk", "finance", "viewer"] as const)
      expect(avatarRoleFor(r)).toBe("admin");
    expect(avatarRoleFor("medical")).toBe("medical");
    expect(avatarRoleFor("head_coach")).toBe("coach");
    expect(avatarRoleFor("staff")).toBe("admin");
    expect(avatarRoleFor("coach")).toBe("coach");
    expect(avatarRoleFor("parent_guardian")).toBe("guardian");
    expect(avatarRoleFor("family")).toBe("guardian");
    expect(avatarRoleFor("guardian")).toBe("guardian");
    expect(avatarRoleFor("dsl")).toBe("coach");
    expect(avatarRoleFor("athlete")).toBe("athlete");
  });

  it("picks the broadest grant, and staff when there is none", () => {
    expect(avatarRoleForAny(["coach", "owner"])).toBe("owner");
    expect(avatarRoleForAny(["coach", "front_desk"])).toBe("admin");
    expect(avatarRoleForAny(["coach", "medical"])).toBe("medical");
    expect(avatarRoleForAny(["parent_guardian", "head_coach"])).toBe("coach");
    expect(avatarRoleForAny(["athlete", "parent_guardian"])).toBe("guardian");
    expect(avatarRoleForAny([null])).toBe("coach");
    expect(avatarRoleForAny([])).toBe("coach");
  });

  it("uses the brand colours and pictograms", () => {
    expect(ROLE_AVATARS.admin).toMatchObject({
      background: "#B5FF56",
      stroke: "#090B08",
      pictogram: "ui-home",
    });
    expect(ROLE_AVATARS.coach).toMatchObject({
      background: "#F5F5F4",
      stroke: "#1B3F0B",
      pictogram: "coach",
    });
    expect(ROLE_AVATARS.guardian).toMatchObject({
      background: "#1B3F0B",
      stroke: "#B5FF56",
      pictogram: "guardian",
    });
    expect(ROLE_AVATARS.athlete).toMatchObject({
      background: "#3A7411",
      stroke: "#F5F5F4",
      pictogram: "athlete",
    });
    for (const s of Object.values(ROLE_AVATARS)) expect(s.slash).not.toBe(s.background);
  });

  it("mirrors the slash across the box for RTL", () => {
    expect(roleAvatarSlash(false)).toBe("100,122 110,122 116,92 106,92");
    expect(roleAvatarSlash(true)).toBe("32,122 22,122 16,92 26,92");
  });
});
