import { describe, expect, it } from "vitest";

import { roleChangeIntents } from "../functions/role-notices.function";

/* Role-change notices: the subject is told, the role key only, and never about their own action. */

const AT = "2026-11-11T10:00:00.000Z";
const [OWNER, COACH] = ["usr_owner", "usr_coach"];

describe("role change notices", () => {
  it("tells the person whose access changed, with the role key only", () => {
    for (const change of ["granted", "changed", "revoked"] as const) {
      const intents = roleChangeIntents({
        actorUserId: OWNER,
        change,
        grant: { subjectUserId: COACH, role: "head_coach" },
        dedupeKey: `grant.${change}:grt_1`,
        at: AT,
      });
      expect(intents).toHaveLength(1);
      expect(intents[0]).toMatchObject({
        category: "account",
        kind: "role_changed",
        recipientUserId: COACH,
        data: { change, role: "head_coach" },
      });
      // Never who did it.
      expect(JSON.stringify(intents[0])).not.toContain(OWNER);
    }
  });

  it("never tells a person about a change they made themselves", () => {
    for (const change of ["granted", "changed", "revoked"] as const)
      expect(
        roleChangeIntents({
          actorUserId: OWNER,
          change,
          grant: { subjectUserId: OWNER, role: "admin" },
          dedupeKey: `grant.${change}:grt_2`,
          at: AT,
        }),
      ).toEqual([]);
  });

  it("names a single permission, or just access, when the grant has no role", () => {
    const one = roleChangeIntents({
      actorUserId: OWNER,
      change: "granted",
      grant: { subjectUserId: COACH, role: null, permission: "medical.profile.read" },
      dedupeKey: "grant.given:grt_3",
      at: AT,
    });
    expect(one[0]!.data).toMatchObject({ role: "medical.profile.read" });
    const none = roleChangeIntents({
      actorUserId: OWNER,
      change: "granted",
      grant: { subjectUserId: COACH },
      dedupeKey: "grant.given:grt_4",
      at: AT,
    });
    expect(none[0]!.data).toMatchObject({ role: "access" });
  });
});
