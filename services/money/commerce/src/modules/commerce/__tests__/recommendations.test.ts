import { randomBytes } from "node:crypto";
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { attendedPerMonth, monthStart, onAttendanceSubmitted } from "../actions/recommendations";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Row 15.54 (spec 058 E.44): plan recommendations from attendance — off by default, fed by the
 * attendance read model, explained by value-only reasons, and another family's membership is
 * not_found.
 */

describe("attendance months", () => {
  it("monthStart walks back across a year boundary", () => {
    expect(monthStart("2026-02-14", 0)).toBe("2026-02-01");
    expect(monthStart("2026-02-14", 3)).toBe("2025-11-01");
  });

  it("starts at the first month with a register and fills later gaps with zero", () => {
    const rows = [
      { month: "2026-07-01", attended: 4, seen: 5 },
      { month: "2026-09-01", attended: 3, seen: 3 },
    ];
    // Lookback 6 from October: May, Jun unknown (skipped); Jul 4, Aug 0, Sep 3.
    expect(attendedPerMonth(rows, "2026-10-18", 6)).toEqual([4, 0, 3]);
  });

  it("is empty with no registers", () => {
    expect(attendedPerMonth([], "2026-10-18")).toEqual([]);
  });
});

let W: World;
let membershipId: string;

/** One register per session, `attended` of them marked present, in the month `back` ago. */
async function registers(back: number, sessions: number, attended: number) {
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < sessions; i++)
    await onAttendanceSubmitted({
      version: 1,
      dedupeKey: `rec-${randomBytes(6).toString("hex")}`,
      tenantId: W.tenantId,
      eventId: newPublicId("event"),
      teamId: newPublicId("team"),
      scopePath: W.dubai.path,
      state: "confirmed",
      counts: { present: i < attended ? 1 : 0, late: 0, absent: i < attended ? 0 : 1, excused: 0 },
      absentAthleteIds: i < attended ? [] : [W.athleteId],
      occurredAt: `${monthStart(today, back)}T10:00:00.000Z`,
      marks: [
        {
          athleteId: W.athleteId,
          status: i < attended ? "present" : "absent",
          rsvp: "confirmed",
          minutesLate: null,
        },
      ],
    });
}

beforeAll(async () => {
  W = await makeWorld("rec");
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planName: "Monthly squad",
      priceMinor: 60_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      promoCode: null,
      sourceKey: `rec-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  membershipId = m.id;
  // 10 sessions for 20 000 → 2 000 a session; at 4 a month that is 8 000 a month vs 60 000.
  await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "session_pack",
      name: "10-session pack",
      description: "",
      priceMinor: 20_000,
      currency: "AED",
      returnWindowDays: null,
      variants: [],
      sessions: 10,
      active: true,
    },
    { authData: W.owner },
  );
  for (const back of [1, 2, 3]) await registers(back, 5, 4);
});

describe("membership recommendation", () => {
  it("is off by default", async () => {
    const r = await commerce.membershipRecommendation({ id: membershipId }, { authData: W.family });
    expect(r).toEqual({ membershipId, enabled: false, recommendation: null });
  });

  it("suggests the pack with its reasons once the academy turns it on", async () => {
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { planRecommendations: true } },
      { authData: W.owner },
    );
    const r = await commerce.membershipRecommendation({ id: membershipId }, { authData: W.family });
    expect(r.enabled).toBe(true);
    expect(r.recommendation).toMatchObject({
      kind: "pack",
      offerName: "10-session pack",
      monthlyMinor: 8_000,
      savingMinor: 52_000,
      currency: "AED",
    });
    expect(r.recommendation!.reasons[0]).toEqual({
      code: "typical_attendance",
      sessionsPerMonth: 4,
      months: 3,
    });
    // Finance staff see the same answer.
    const staff = await commerce.membershipRecommendation(
      { id: membershipId },
      { authData: W.finance },
    );
    expect(staff.recommendation?.offerId).toBe(r.recommendation!.offerId);
  });

  it("a resubmitted register overwrites, never double-counts", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const eventId = newPublicId("event");
    const msg = {
      version: 1 as const,
      dedupeKey: "dup",
      tenantId: W.tenantId,
      eventId,
      teamId: newPublicId("team"),
      scopePath: W.dubai.path,
      state: "submitted" as const,
      counts: { present: 1, late: 0, absent: 0, excused: 0 },
      absentAthleteIds: [],
      occurredAt: `${monthStart(today, 1)}T12:00:00.000Z`,
      marks: [
        {
          athleteId: W.athleteId,
          status: "present" as const,
          rsvp: "confirmed" as const,
          minutesLate: null,
        },
      ],
    };
    await onAttendanceSubmitted(msg);
    await onAttendanceSubmitted({ ...msg, state: "confirmed" });
    const r = await commerce.membershipRecommendation({ id: membershipId }, { authData: W.family });
    // Months were 4, 4, 4; one extra session in the last month → median still 4.
    expect(r.recommendation?.reasons[0]).toMatchObject({ sessionsPerMonth: 4 });
  });

  it("another family's membership is not_found", async () => {
    await expect(
      commerce.membershipRecommendation({ id: membershipId }, { authData: W.family2 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
