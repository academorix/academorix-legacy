import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ThreadMemberView } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { memberRoleLine, viewerIsStaff } from "../member-role-line";

const member = (userId: string, kind: ThreadMemberView["kind"], detail: string): ThreadMemberView =>
  ({ userId, name: userId, kind, copied: false, detail }) as unknown as ThreadMemberView;

const coach = member("usr_coach", "staff", "Head coach · U10 Boys");
const mum = member("usr_mum", "guardian", "Adam's guardian");
const dad = member("usr_dad", "guardian", "Noor's guardian");
const kid = member("usr_kid", "athlete", "Adam, U10 Boys");
const members = [coach, mum, dad, kid];

describe("who reads a member's role line (M5)", () => {
  it("the server's own entry for the viewer says staff or family; oversight reads as staff", () => {
    expect(viewerIsStaff({ members, oversight: false }, "usr_coach")).toBe(true);
    expect(viewerIsStaff({ members, oversight: false }, "usr_mum")).toBe(false);
    expect(viewerIsStaff({ members, oversight: true }, "usr_stranger")).toBe(true);
    expect(viewerIsStaff({ members, oversight: false }, "usr_stranger")).toBe(false);
  });

  it("staff see every member's line", () => {
    for (const m of [mum, dad, kid]) {
      expect(memberRoleLine(m, "usr_coach", true)).toEqual({ kind: "detail", text: m.detail });
    }
  });

  it("a family sees no other child's name or relation", () => {
    const seen = [coach, dad, kid].map((m) => memberRoleLine(m, "usr_mum", false));
    expect(seen).toEqual([{ kind: "none" }, { kind: "guardian" }, { kind: "none" }]);
    expect(JSON.stringify(seen)).not.toMatch(/Noor|Adam/);
  });

  it("a family sees their own line", () => {
    expect(memberRoleLine(mum, "usr_mum", false)).toEqual({
      kind: "detail",
      text: "Adam's guardian",
    });
  });

  it("an empty line is nothing, never a blank row", () => {
    expect(memberRoleLine(member("usr_x", "staff", "  "), "usr_coach", true)).toEqual({
      kind: "none",
    });
  });
});

describe("the new-message preview follows the same rule (M5)", () => {
  const src = readFileSync(
    resolve(__dirname, "..", "..", "..", "app", "messages", "new.tsx"),
    "utf8",
  );

  it("prints the role line through memberRoleLine, never the server's detail directly", () => {
    expect(src).toContain("memberRoleLine(m, me.user.id, staffViewer)");
    expect(src).toContain("roleOf(m)");
    expect(src).not.toContain("{m.detail}");
    expect(src).not.toContain("m.detail ?");
  });

  it("reads the viewer as staff by the thread header rule, from the preview's own members", () => {
    expect(src).toContain("viewerIsStaff(");
    expect(src).toContain("members: preview.data?.members ?? []");
    expect(src).toContain("oversight: false");
    // The session's staff profile is not the thread's answer (a coach writing about their own child).
    expect(src).not.toContain("staffId");
  });

  it("a coach writing about their own child is a guardian in the preview and reads no other child", () => {
    const self = member("usr_coachparent", "guardian", "Adam's guardian");
    const preview = { members: [self, coach, dad, kid], oversight: false };
    const staffViewer = viewerIsStaff(preview, "usr_coachparent");
    expect(staffViewer).toBe(false);
    const seen = [coach, dad, kid].map((m) => memberRoleLine(m, "usr_coachparent", staffViewer));
    expect(seen).toEqual([{ kind: "none" }, { kind: "guardian" }, { kind: "none" }]);
    expect(JSON.stringify(seen)).not.toMatch(/Noor|Adam/);
    expect(memberRoleLine(self, "usr_coachparent", staffViewer)).toEqual({
      kind: "detail",
      text: "Adam's guardian",
    });
  });

  it("a staff member planned as staff reads every line; no preview yet reads as family", () => {
    const preview = { members: [coach, mum, kid], oversight: false };
    expect(viewerIsStaff(preview, "usr_coach")).toBe(true);
    expect(viewerIsStaff({ members: [], oversight: false }, "usr_coach")).toBe(false);
  });
});
