import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "#lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import {
  attendanceConflictDetected,
  attendanceCorrected,
} from "../modules/attendance/events/events.event";

/*
 * The offline queue replays a mark long after the coach made it. The rule: a mark carries when it
 * was observed on the device (corrected onto the server's clock with the device's send time); the
 * newest observation of an athlete on a session stays. An older one that says something else is
 * kept out of the register and reported as an attendance conflict for the exceptions queue (spec
 * 058 E.31): the sync succeeds, nothing is overwritten, and no outcome is published for it, so a
 * replay can neither draw nor return a session unit a second time.
 */

let w: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("attstale");
});

afterEach(() => vi.restoreAllMocks());

/** Conflicts reported for the exceptions queue while `run` ran. */
async function conflicts(run: () => Promise<unknown>) {
  const spy = vi.spyOn(attendanceConflictDetected, "publish").mockResolvedValue("msg");
  try {
    await run();
    return spy.mock.calls.map((c) => c[0]);
  } finally {
    // A second spyOn on a live spy would return it with this run's calls still recorded.
    spy.mockRestore();
  }
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const statusOf = (sheet: { marks: { athleteId: string; status: string }[] }, athleteId: string) =>
  sheet.marks.find((m) => m.athleteId === athleteId)?.status;

describe("a queued mark replayed late", () => {
  it("a staff change made after the queued mark wins: the replay goes to the exceptions queue", async () => {
    const eventId = await soonSession(w, 11);
    const athleteId = w.u10.athletes[0]!;
    // 17:20 — the manager corrects the draft register on the console.
    const sheet = await attendance.attendance({ eventId }, { authData: w.owner });
    const fixed = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [{ athleteId, status: "present" }],
        version: sheet.version,
        submit: false,
      },
      { authData: w.owner },
    );
    expect(statusOf(fixed, athleteId)).toBe("present");
    // 18:00 — the coach's phone reconnects and replays the mark it took at 17:00.
    const lost = await conflicts(() =>
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId,
          status: "absent",
          method: "manual",
          observedAt: ago(20),
        },
        { authData: w.headCoach },
      ),
    );
    expect(lost).toMatchObject([
      { athleteId, keptStatus: "present", incomingStatus: "absent", reason: "newer_mark" },
    ]);
    const after = await attendance.attendance({ eventId }, { authData: w.owner });
    expect(statusOf(after, athleteId)).toBe("present");
    expect(after.version).toBe(fixed.version);
  });

  it("queued marks apply in the order they were observed, not the order they arrive", async () => {
    const eventId = await soonSession(w, 12);
    const athleteId = w.u10.athletes[1]!;
    const mark = (status: string, observedAt: string) =>
      attendance.markAthlete(
        { eventId, idempotencyKey: idem(), athleteId, status, method: "manual", observedAt },
        { authData: w.headCoach },
      );
    expect(statusOf(await mark("late", ago(10)), athleteId)).toBe("late");
    // A newer observation replaces it.
    expect(statusOf(await mark("present", ago(5)), athleteId)).toBe("present");
    // An older one arriving afterwards (a second phone) is kept out and reported.
    expect(await conflicts(() => mark("absent", ago(8)))).toMatchObject([
      { keptStatus: "present", incomingStatus: "absent", reason: "newer_mark" },
    ]);
    // An older one that agrees with the register changes nothing and is not a conflict.
    let same!: Awaited<ReturnType<typeof mark>>;
    expect(
      await conflicts(async () => {
        same = await mark("present", ago(9));
      }),
    ).toEqual([]);
    expect(statusOf(same, athleteId)).toBe("present");
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(statusOf(sheet, athleteId)).toBe("present");
    expect(sheet.version).toBe(2);
  });

  it("a mark without a time is observed now; a time in the future counts as now", async () => {
    const eventId = await soonSession(w, 13);
    const athleteId = w.u10.athletes[0]!;
    const mark = (status: string, observedAt?: string) =>
      attendance.markAthlete(
        { eventId, idempotencyKey: idem(), athleteId, status, method: "manual", observedAt },
        { authData: w.headCoach },
      );
    // A phone whose clock runs a day ahead must not lock everyone else out.
    await mark("late", new Date(Date.now() + 86_400_000).toISOString());
    expect(statusOf(await mark("absent", new Date().toISOString()), athleteId)).toBe("absent");
    expect(statusOf(await mark("present"), athleteId)).toBe("present");
    await expect(mark("present", "yesterday-ish")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("a correction after submit wins, and the lost replay publishes no outcome", async () => {
    const eventId = await soonSession(w, 14);
    const athleteId = w.u10.athletes[0]!;
    const sheet = await attendance.attendance({ eventId }, { authData: w.coach });
    // The assistant submits (not confirmed): a coach may still edit it.
    const submitted = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [{ athleteId, status: "absent" }],
        version: sheet.version,
        submit: true,
      },
      { authData: w.coach },
    );
    expect(submitted.state).toBe("submitted");
    const corrected = vi.spyOn(attendanceCorrected, "publish").mockResolvedValue("msg");
    await attendance.correctMark(
      { eventId, athleteId, status: "present", idempotencyKey: idem(), reason: "was on the pitch" },
      { authData: w.headCoach },
    );
    expect(corrected).toHaveBeenCalledTimes(1);
    const replay = {
      eventId,
      idempotencyKey: idem(),
      athleteId,
      status: "absent",
      method: "manual",
      observedAt: ago(20),
    };
    const first = await conflicts(() => attendance.markAthlete(replay, { authData: w.coach }));
    expect(first).toMatchObject([{ keptStatus: "present", reason: "newer_mark" }]);
    // The queue's own retry of the same entry replays the stored answer: no second report.
    expect(await conflicts(() => attendance.markAthlete(replay, { authData: w.coach }))).toEqual(
      [],
    );
    // One correction only: the unit drawn for "present" is neither returned nor drawn again.
    expect(corrected).toHaveBeenCalledTimes(1);
    const after = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(statusOf(after, athleteId)).toBe("present");
  });

  it("a phone clock 10 minutes fast is corrected by its send time, so a later correction wins", async () => {
    const eventId = await soonSession(w, 15);
    const athleteId = w.u10.athletes[1]!;
    const FAST = 10 * 60_000;
    // Real 5 minutes ago the coach marked absent offline; the phone, 10 minutes fast, says +5.
    const phoneObserved = new Date(Date.now() - 5 * 60_000 + FAST).toISOString();
    // Now the manager corrects the athlete to present (stamped with the server's clock).
    const sheet = await attendance.attendance({ eventId }, { authData: w.owner });
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [{ athleteId, status: "present" }],
        version: sheet.version,
        submit: false,
      },
      { authData: w.owner },
    );
    // The phone replays with its own (fast) clock as the send time: the mark lands 5 minutes ago,
    // before the correction, so the correction stays and the old mark is reported.
    const lost = await conflicts(() =>
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId,
          status: "absent",
          method: "manual",
          observedAt: phoneObserved,
          sentAt: new Date(Date.now() + FAST).toISOString(),
        },
        { authData: w.headCoach },
      ),
    );
    expect(lost).toMatchObject([{ keptStatus: "present", incomingStatus: "absent" }]);
    const after = await attendance.attendance({ eventId }, { authData: w.owner });
    expect(statusOf(after, athleteId)).toBe("present");
    // A send time that isn't a date is refused.
    await expect(
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId,
          status: "absent",
          method: "manual",
          observedAt: phoneObserved,
          sentAt: "soon",
        },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
