import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../scheduling/test-world";
import { attendanceCorrected } from "./events";

/*
 * The offline queue replays a mark long after the coach made it. The rule: a mark carries when it
 * was observed on the device; the newest observation of an athlete on a session stays, and an
 * older one that says something else is `aborted` (it lands in the phone's conflict list). A
 * change made by staff after the queued mark wins. Nothing is published for a refused mark, so a
 * replay can neither draw nor return a session unit a second time.
 */

let w: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("attstale");
});

afterEach(() => vi.restoreAllMocks());

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const statusOf = (sheet: { marks: { athleteId: string; status: string }[] }, athleteId: string) =>
  sheet.marks.find((m) => m.athleteId === athleteId)?.status;

describe("a queued mark replayed late", () => {
  it("a staff change made after the queued mark wins: the replay is aborted", async () => {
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
    await expect(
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
    ).rejects.toMatchObject({ code: "aborted" });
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
    // An older one arriving afterwards (a second phone) is refused.
    await expect(mark("absent", ago(8))).rejects.toMatchObject({ code: "aborted" });
    // An older one that agrees with the register changes nothing and is not a conflict.
    const same = await mark("present", ago(9));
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

  it("a correction after submit wins, and the refused replay publishes no outcome", async () => {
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
    await expect(attendance.markAthlete(replay, { authData: w.coach })).rejects.toMatchObject({
      code: "aborted",
    });
    // The queue's own retry of the same entry is refused the same way.
    await expect(attendance.markAthlete(replay, { authData: w.coach })).rejects.toMatchObject({
      code: "aborted",
    });
    // One correction only: the unit drawn for "present" is neither returned nor drawn again.
    expect(corrected).toHaveBeenCalledTimes(1);
    const after = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(statusOf(after, athleteId)).toBe("present");
  });
});
