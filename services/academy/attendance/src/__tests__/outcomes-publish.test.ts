import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "#lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { attendanceCorrected, attendanceRecorded } from "../modules/attendance/events/events.event";
import { attendanceEventId } from "../modules/attendance/functions/outcomes.function";

/*
 * Spec 058 E.13: a submitted register publishes one `attendance-recorded` per athlete; a
 * correction (reason mandatory, `attendance.correct`) publishes `attendance-corrected`
 * superseding the previous outcome id. A replayed write publishes nothing new.
 */

let w: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("attout");
});

afterEach(() => vi.restoreAllMocks());

async function submitted(minutes: number) {
  const eventId = await soonSession(w, minutes);
  const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
  const athleteId = w.u10.athletes[0]!;
  const done = await attendance.saveAttendance(
    {
      idempotencyKey: idem(),
      eventId,
      marks: [{ athleteId, status: "present" }],
      version: sheet.version,
      submit: true,
    },
    { authData: w.headCoach },
  );
  return { eventId, athleteId, sheet: done };
}

describe("attendance outcomes (E.13)", () => {
  it("submit records every athlete once, with a stable id; a draft save records nothing", async () => {
    const recorded = vi.spyOn(attendanceRecorded, "publish").mockResolvedValue("msg");
    const eventId = await soonSession(w, 21);
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    const draft = await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId, marks: [], version: sheet.version, submit: false },
      { authData: w.headCoach },
    );
    expect(recorded).not.toHaveBeenCalled();
    const key = idem();
    const req = { idempotencyKey: key, eventId, marks: [], version: draft.version, submit: true };
    const done = await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(recorded).toHaveBeenCalledTimes(done.marks.length);
    const athleteId = done.marks[0]!.athleteId;
    expect(recorded).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        eventId,
        athleteId,
        revision: 0,
        attendanceEventId: attendanceEventId(eventId, athleteId, 0),
      }),
    );
    // The offline queue's replay maps to the first result and publishes nothing.
    await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(recorded).toHaveBeenCalledTimes(done.marks.length);
  });

  it("correctMark supersedes the recorded outcome; reason and permission are required", async () => {
    const { eventId, athleteId } = await submitted(22);
    const corrected = vi.spyOn(attendanceCorrected, "publish").mockResolvedValue("msg");
    const base = { eventId, athleteId, status: "absent" };
    await expect(
      attendance.correctMark(
        { ...base, idempotencyKey: idem(), reason: "" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      attendance.correctMark(
        { ...base, idempotencyKey: idem(), reason: "was not there" },
        { authData: w.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const sheet = await attendance.correctMark(
      { ...base, idempotencyKey: idem(), reason: "was not there" },
      { authData: w.headCoach },
    );
    expect(sheet.marks.find((m) => m.athleteId === athleteId)?.status).toBe("absent");
    expect(corrected).toHaveBeenCalledTimes(1);
    expect(corrected).toHaveBeenCalledWith(
      expect.objectContaining({
        athleteId,
        previousStatus: "present",
        status: "absent",
        chargeable: false,
        revision: 1,
        source: "correction",
        supersedesEventId: attendanceEventId(eventId, athleteId, 0),
        attendanceEventId: attendanceEventId(eventId, athleteId, 1),
      }),
    );
    expect(JSON.stringify(corrected.mock.calls)).not.toContain("was not there");
  });

  it("a draft register is not corrected; an unchanged status is refused", async () => {
    const eventId = await soonSession(w, 23);
    const athleteId = w.u10.athletes[0]!;
    await expect(
      attendance.correctMark(
        { eventId, athleteId, status: "absent", idempotencyKey: idem(), reason: "late entry" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const done = await submitted(24);
    await expect(
      attendance.correctMark(
        {
          eventId: done.eventId,
          athleteId: done.athleteId,
          status: "present",
          idempotencyKey: idem(),
          reason: "same again",
        },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});
