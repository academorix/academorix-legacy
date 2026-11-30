import { kindChannels } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { orgMemberNotice } from "../functions/org-member-notices.function";

/* NL1: an organization member hears they were added or removed; ids and the role key only. */

const AT = "2026-11-11T10:00:00.000Z";
const base = {
  accountId: "acc_org1",
  actorUserId: "usr_owner",
  memberUserId: "usr_member",
  role: "viewer",
  academyIds: ["ten_b", "ten_a"],
  verified: true,
  at: AT,
};

describe("organization member notices", () => {
  it("tells the member they were added, in one academy of their reach, with the role key", () => {
    const n = orgMemberNotice({ ...base, change: "added" });
    expect(n?.tenantId).toBe("ten_a");
    expect(n?.intent).toMatchObject({
      category: "account",
      kind: "organization_member_changed",
      recipientUserId: "usr_member",
      data: { change: "added", role: "viewer" },
    });
    expect(kindChannels(n!.intent)).toEqual(["in_app", "email"]);
  });

  it("tells a removed member, without the role they had", () => {
    const n = orgMemberNotice({ ...base, change: "removed", role: "admin" });
    expect(n?.intent.recipientUserId).toBe("usr_member");
    expect(n?.intent.data).toEqual({ change: "removed" });
  });

  it("names nobody: no actor, no email address, no academy list", () => {
    const s = JSON.stringify(orgMemberNotice({ ...base, change: "added" }));
    expect(s).not.toContain("usr_owner");
    expect(s).not.toContain("ten_b");
    expect(s).not.toMatch(/@/);
  });

  it("is silent for your own change (leaving) and for an unverified new account", () => {
    expect(orgMemberNotice({ ...base, change: "removed", memberUserId: "usr_owner" })).toBeNull();
    expect(orgMemberNotice({ ...base, change: "added", verified: false })).toBeNull();
  });

  it("is silent when the member reaches no academy (nowhere to deliver it)", () => {
    expect(orgMemberNotice({ ...base, change: "added", academyIds: [] })).toBeNull();
  });

  it("keeps the same key when the same change is retried", () => {
    const a = orgMemberNotice({ ...base, change: "added" })!;
    const b = orgMemberNotice({ ...base, change: "added", academyIds: ["ten_a", "ten_b"] })!;
    expect(a.intent.dedupeKey).toBe(b.intent.dedupeKey);
    expect(a.tenantId).toBe(b.tenantId);
  });
});
