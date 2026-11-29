import { beforeAll, describe, expect, it } from "vitest";
import { attendance, settings } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";

/*
 * The checked-in counts for the live Venue page (L1, V3): counts of athletes OBSERVED present or late per session
 * (a pre-filled register counts nothing), never an athlete; a session with no observed mark is left out (unknown, not
 * zero); the caller needs `attendance.view` / `take` on the session (a coach sees their own team, not another's);
 * the tenant's rules apply (B sees nothing of A's); bad input is refused.
 */
describe("checked-in counts", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  let eventA: string;

  beforeAll(async () => {
    A = await opsWorld("chkina");
    B = await opsWorld("chkinb");
    eventA = await soonSession(A, 20);
    const sheet = await attendance.attendance({ eventId: eventA }, { authData: A.coach });
    const [first, second, third] = A.u10.athletes;
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: eventA,
        marks: [
          { athleteId: first!, status: "present", method: "manual", note: null, minutesLate: null },
          { athleteId: second!, status: "late", method: "manual", note: null, minutesLate: 5 },
          { athleteId: third!, status: "absent", method: "manual", note: null, minutesLate: null },
        ],
        version: sheet.version,
        submit: false,
      },
      { authData: A.coach },
    );
  });

  it("counts present and late, not absent, and answers counts only", async () => {
    const r = await attendance.checkedInCountsFor({ eventIds: [eventA] }, { authData: A.owner });
    expect(r.counts[eventA]).toBe(2);
    expect(Object.keys(r)).toEqual(["counts"]);
    expect(JSON.stringify(r)).not.toContain(A.u10.athletes[0]!);
  });

  it("another academy sees nothing of it", async () => {
    const r = await attendance.checkedInCountsFor({ eventIds: [eventA] }, { authData: B.owner });
    expect(r.counts).toEqual({});
  });

  it("an empty list answers empty; an unknown id and too many sessions are refused", async () => {
    expect(
      (await attendance.checkedInCountsFor({ eventIds: [] }, { authData: A.owner })).counts,
    ).toEqual({});
    await expect(
      attendance.checkedInCountsFor({ eventIds: ["not-an-event"] }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      attendance.checkedInCountsFor(
        { eventIds: Array.from({ length: 201 }, (_, i) => `${eventA}-${i}`) },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a coach reads their own team's count; another team's session and a guardian get nothing", async () => {
    const eventU12 = await soonSession(A, 25, { teamId: A.u12.id });
    const sheet = await attendance.attendance({ eventId: eventU12 }, { authData: A.owner });
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: eventU12,
        marks: [
          {
            athleteId: A.u12.athletes[0]!,
            status: "present",
            method: "manual",
            note: null,
            minutesLate: null,
          },
        ],
        version: sheet.version,
        submit: false,
      },
      { authData: A.owner },
    );
    const owner = await attendance.checkedInCountsFor(
      { eventIds: [eventA, eventU12] },
      { authData: A.owner },
    );
    expect(owner.counts).toEqual({ [eventA]: 2, [eventU12]: 1 });
    const coach = await attendance.checkedInCountsFor(
      { eventIds: [eventA, eventU12] },
      { authData: A.coach },
    );
    expect(coach.counts).toEqual({ [eventA]: 2 }); // U12 is not theirs: left out, as if it did not exist
    const guardian = await attendance.checkedInCountsFor(
      { eventIds: [eventA, eventU12] },
      { authData: A.guardian },
    );
    expect(guardian.counts).toEqual({});
  });
});

describe("checked-in counts: observed marks only (V3)", () => {
  let C: OpsWorld;
  let event: string;

  beforeAll(async () => {
    C = await opsWorld("chkinc");
    // The academy pre-fills every register "present": nobody has arrived yet.
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: `node:${C.branch.id}`,
        key: "attendance.defaultStatus",
        value: "present",
      },
      { authData: C.owner },
    );
    event = await soonSession(C, 20);
  });

  it("a register that is saved with its pre-filled marks counts nobody and is unknown, not N of N", async () => {
    const sheet = await attendance.attendance({ eventId: event }, { authData: C.coach });
    expect(sheet.marks.length).toBeGreaterThan(1);
    expect(new Set(sheet.marks.map((m) => m.status))).toEqual(new Set(["present"]));
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: event,
        marks: sheet.marks.map((m) => ({
          athleteId: m.athleteId,
          status: m.status as "present",
          method: "manual",
          note: null,
          minutesLate: null,
        })),
        version: sheet.version,
        submit: false,
      },
      { authData: C.coach },
    );
    const r = await attendance.checkedInCountsFor({ eventIds: [event] }, { authData: C.owner });
    expect(r.counts).toEqual({});
  });

  it("an observed present counts, the pre-filled ones still do not; an observed absent is a true 0 elsewhere", async () => {
    const [first, second] = C.u10.athletes;
    await attendance.markAthlete(
      {
        idempotencyKey: idem(),
        eventId: event,
        athleteId: first!,
        status: "present",
        method: "manual",
        note: null,
        minutesLate: null,
      },
      { authData: C.coach },
    );
    expect(
      (await attendance.checkedInCountsFor({ eventIds: [event] }, { authData: C.owner })).counts,
    ).toEqual({ [event]: 1 });
    await attendance.markAthlete(
      {
        idempotencyKey: idem(),
        eventId: event,
        athleteId: second!,
        status: "late",
        method: "manual",
        note: null,
        minutesLate: 4,
      },
      { authData: C.coach },
    );
    expect(
      (await attendance.checkedInCountsFor({ eventIds: [event] }, { authData: C.owner })).counts,
    ).toEqual({ [event]: 2 });
  });
});
