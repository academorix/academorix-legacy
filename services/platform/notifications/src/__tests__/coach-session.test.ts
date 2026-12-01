import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { SessionChangedV1 } from "../../../../academorix/operations/scheduling/src/infra/topics";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, scheduling } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../academorix/academy/people/src/__tests__/testing";
import { authAs } from "#lib/testing";
import { fakeEmail } from "../modules/providers/functions/fake-email.function";
import {
  onGuardianLinks,
  onSessions,
} from "../modules/notifications/listeners/subscriptions.listener";

/*
 * Notification gaps audit, item 6: a moved or cancelled session also reaches the session's
 * coaches (in-app + push, never email); the families are told as before, a coach who is also a
 * guardian of the athlete gets one notice, and another academy's staff link is never read.
 */

let P: TestWorld;
let Q: TestWorld;
const staffId = newPublicId("staff");
const otherStaffId = newPublicId("staff");
const athleteId = newPublicId("athlete");
const coach = newPublicId("user");
const coach2 = newPublicId("user");
const guardian = newPublicId("user");
const guardianCoach = newPublicId("user");
const sameStaffIdInQ = newPublicId("user");
const outsider = newPublicId("user");

const inbox = async (tenantId: string, userId: string, eventId: string) =>
  (
    await notifications.notifications(
      { category: "schedule" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Member" }) },
    )
  ).items.filter((n) => n.data.eventId === eventId);

function msg(over: Partial<SessionChangedV1> & Pick<SessionChangedV1, "kind">): SessionChangedV1 {
  const eventId = over.eventId ?? newPublicId("event");
  return {
    version: 1,
    dedupeKey: `${over.kind}:${eventId}:2`,
    tenantId: P.tenantId,
    eventId,
    teamId: toPublicId("team", fromPublicId("scope", P.teams.u10.scopeId)),
    scopePath: P.teams.u10.scopePath,
    title: "U10 Training",
    startsAt: "2026-11-02T15:00:00.000Z",
    endsAt: "2026-11-02T16:00:00.000Z",
    previousStartsAt: "2026-11-02T14:00:00.000Z",
    previousEndsAt: "2026-11-02T15:00:00.000Z",
    reason: over.kind === "cancelled" ? "Pitch waterlogged" : null,
    athleteIds: [athleteId],
    venue: "Main pitch",
    coachStaffIds: [staffId, otherStaffId],
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

beforeAll(async () => {
  P = await buildTestWorld("ntcs");
  Q = await buildTestWorld("ntcsq");
  for (const [userId, relation, targetId] of [
    [coach, "staff", staffId],
    [coach2, "staff", otherStaffId],
    [guardianCoach, "staff", otherStaffId],
    [outsider, "staff", newPublicId("staff")],
  ] as const)
    await scheduling.syncPersonLinks(
      { userId, links: [{ relation, targetId }] },
      { authData: P.owner },
    );
  // Another academy links the SAME staff id to a different login.
  await scheduling.syncPersonLinks(
    { userId: sameStaffIdInQ, links: [{ relation: "staff", targetId: staffId }] },
    { authData: Q.owner },
  );
  for (const userId of [guardian, guardianCoach])
    await onGuardianLinks({
      version: 1,
      dedupeKey: `gl-${userId}`,
      tenantId: P.tenantId,
      athleteId,
      userId,
      kind: "linked",
      childCount: 1,
      occurredAt: new Date().toISOString(),
    });
});

describe("notifications ← scheduling.session-changed, coaches", () => {
  it("staffUsers resolves the academy's own links only", async () => {
    const r = await scheduling.staffUsers({ staffIds: [staffId] }, { authData: P.owner });
    expect(r.users).toEqual([{ staffId, userId: coach }]);
    const q = await scheduling.staffUsers({ staffIds: [staffId] }, { authData: Q.owner });
    expect(q.users).toEqual([{ staffId, userId: sameStaffIdInQ }]);
  });

  it("a cancelled session tells each coach once, in-app, with no RSVP buttons", async () => {
    const mail = fakeEmail();
    try {
      const m = msg({ kind: "cancelled" });
      await onSessions(m);
      await onSessions(m); // redelivery
      for (const u of [coach, coach2]) {
        const mine = await inbox(P.tenantId, u, m.eventId);
        expect(mine).toHaveLength(1);
        expect(mine[0]).toMatchObject({
          kind: "session_cancelled",
          title: "Cancelled: U10 Training",
          actions: [],
        });
      }
      // A coach is not an email recipient of this notice, and nobody outside the session is told.
      mail.assertNothingSent();
      expect(await inbox(P.tenantId, outsider, m.eventId)).toHaveLength(0);
      // Nothing leaks across academies: the other tenant's login for the same staff id.
      expect(await inbox(Q.tenantId, sameStaffIdInQ, m.eventId)).toHaveLength(0);
    } finally {
      mail.restore();
    }
  });

  it("a moved session tells the coaches the new time; families are still told", async () => {
    const m = msg({ kind: "moved" });
    await onSessions(m);
    const forCoach = await inbox(P.tenantId, coach, m.eventId);
    expect(forCoach).toHaveLength(1);
    expect(forCoach[0]).toMatchObject({ kind: "session_changed", title: "Moved: U10 Training" });
    expect(forCoach[0]!.body).toContain("2026-11-02 15:00");
    const forGuardian = await inbox(P.tenantId, guardian, m.eventId);
    expect(forGuardian).toHaveLength(1);
    // The family's copy keeps its RSVP buttons; the coach's has none.
    expect(forGuardian[0]!.actions.length).toBeGreaterThan(0);
    // U3: the family's times are the academy's local time, formatted for their language; the
    // coach's copy is unchanged.
    expect(forGuardian[0]!.body).toMatch(
      /^Now Mon 2 Nov, \d{2}:\d{2} \(was Mon 2 Nov, \d{2}:\d{2}\)\.$/,
    );
    expect(forGuardian[0]!.body).not.toContain("2026-11-02");
  });

  it("a coach who is also the athlete's guardian gets the family notice only", async () => {
    const m = msg({ kind: "cancelled" });
    await onSessions(m);
    const mine = await inbox(P.tenantId, guardianCoach, m.eventId);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.athleteId).toBe(athleteId);
  });

  it("an event without coaches, or a created or reminder one, adds no coach notice", async () => {
    for (const m of [
      msg({ kind: "cancelled", coachStaffIds: [] }),
      msg({ kind: "created" }),
      msg({ kind: "rsvp_reminder" }),
    ]) {
      await onSessions(m);
      expect(await inbox(P.tenantId, coach, m.eventId)).toHaveLength(0);
    }
  });

  it("a failed coach lookup never fails the event or the families' notice", async () => {
    // A staff id from nowhere resolves to nobody; the guardian is still told.
    const m = msg({ kind: "cancelled", coachStaffIds: [newPublicId("staff")] });
    await expect(onSessions(m)).resolves.toBeUndefined();
    expect(await inbox(P.tenantId, guardian, m.eventId)).toHaveLength(1);
  });
});
