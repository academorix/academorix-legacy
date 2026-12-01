import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import {
  leadDue,
  leadMinutesOf,
  remindCoaches,
  rsvpCounts,
} from "../actions/coach-reminders.action";
import { at, oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/* Spec 057 V.27 / C2: a coach's session reminder and RSVP summary at their own lead, once each. */

const MINUTE = 60_000;

describe("pure rules", () => {
  const start = new Date("2026-11-02T16:00:00Z");
  it("is due inside the lead, never after the start or when off", () => {
    expect(leadDue(start, 60, new Date(start.getTime() - 30 * MINUTE))).toBe(true);
    expect(leadDue(start, 60, new Date(start.getTime() - 90 * MINUTE))).toBe(false);
    expect(leadDue(start, 60, start)).toBe(false);
    expect(leadDue(start, 0, new Date(start.getTime() - 5 * MINUTE))).toBe(false);
  });
  it("reads enum ids as minutes and keeps the default otherwise", () => {
    expect(leadMinutesOf("120", 60)).toBe(120);
    expect(leadMinutesOf("0", 60)).toBe(0);
    expect(leadMinutesOf("soon", 60)).toBe(60);
    expect(leadMinutesOf(undefined, 60)).toBe(60);
  });
  it("counts answers without cancelled invitations", () => {
    expect(rsvpCounts(["confirmed", "declined", "pending", "pending", "cancelled"])).toEqual({
      going: 1,
      notGoing: 1,
      noAnswer: 2,
    });
  });
});

describe("remindCoaches", () => {
  let w: OpsWorld;
  const coachUser = newPublicId("user");

  beforeAll(async () => {
    w = await opsWorld("coachrem");
    // The head coach has a sign-in, the assistant doesn't (no message for them).
    await scheduling.syncTeam(
      {
        teamId: w.u10.id,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        branchScopeId: w.branch.id,
        branchName: "Downtown",
        coachStaffIds: [w.staff.head, w.staff.assistant],
        coaches: [
          {
            staffId: w.staff.head,
            userId: coachUser,
            name: "Omar Head",
            title: "Head coach",
            role: "head_coach",
          },
          {
            staffId: w.staff.assistant,
            userId: null,
            name: "Lina Assist",
            title: "Assistant",
            role: "assistant",
          },
        ],
      },
      { authData: w.owner },
    );
    await oneOff(w, 3, "17:00");
  });

  it("sends nothing while the session is further away than any lead", async () => {
    const early = new Date(at(3, "17:00").getTime() - 5 * 60 * MINUTE);
    expect(await remindCoaches(w.tenantId, early)).toBe(0);
  });

  it("sends the reminder and the summary once, inside the default leads", async () => {
    const now = new Date(at(3, "17:00").getTime() - 30 * MINUTE);
    expect(await remindCoaches(w.tenantId, now)).toBeGreaterThanOrEqual(1);
    expect(await remindCoaches(w.tenantId, new Date(now.getTime() + 5 * MINUTE))).toBe(0);
  });
});
