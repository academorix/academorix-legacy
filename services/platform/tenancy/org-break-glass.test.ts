import { describe, expect, it } from "vitest";

import { breakGlassNotices } from "./org-break-glass";

/* Who hears about a break-glass sign-in, and where (org-break-glass.ts). */

const AT = "2026-11-28T08:42:00.000Z";
const base = {
  accountId: "acc_elite",
  actorUserId: "usr_khalid",
  academyIds: ["ten_riyadh", "ten_dubai", "ten_abudhabi"],
  at: AT,
};

describe("break-glass notices", () => {
  it("tells the other owners and admins, never the owner who signed in nor a viewer", () => {
    const notices = breakGlassNotices({
      ...base,
      members: [
        { userId: "usr_khalid", role: "owner", academyIds: null },
        { userId: "usr_mariam", role: "admin", academyIds: null },
        { userId: "usr_omar", role: "owner", academyIds: null },
        { userId: "usr_noor", role: "viewer", academyIds: null },
      ],
    });
    expect(notices.map((n) => n.intent.recipientUserId)).toEqual(["usr_mariam", "usr_omar"]);
    for (const n of notices) {
      expect(n.tenantId).toBe("ten_abudhabi");
      expect(n.intent).toMatchObject({
        category: "account",
        kind: "organization_break_glass",
        data: { via: "passkey" },
        dedupeKey: `organization-break-glass:acc_elite:usr_khalid:${AT}`,
      });
      // Ids only: no name, address or device in what is shown.
      expect(`${n.intent.title} ${n.intent.body}`).not.toMatch(/khalid|@|Dubai/i);
    }
  });

  it("delivers in the first academy of the recipient's reach, and skips one with none", () => {
    const notices = breakGlassNotices({
      ...base,
      members: [
        { userId: "usr_mariam", role: "admin", academyIds: ["ten_riyadh", "ten_dubai"] },
        { userId: "usr_sara", role: "admin", academyIds: [] },
        { userId: "usr_yusuf", role: "admin", academyIds: ["ten_gone"] },
      ],
    });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ tenantId: "ten_dubai" });
  });

  it("an organization with no academy has nowhere to deliver", () => {
    expect(
      breakGlassNotices({
        ...base,
        academyIds: [],
        members: [{ userId: "usr_mariam", role: "admin", academyIds: null }],
      }),
    ).toEqual([]);
  });
});
