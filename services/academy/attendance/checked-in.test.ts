import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../scheduling/test-world";

/*
 * The checked-in counts for the live Venue page (L1): counts of athletes marked present or late per session, never an
 * athlete; the tenant's rules apply (B sees nothing of A's); bad input is refused.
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
});
