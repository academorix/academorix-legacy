import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { attendanceCorrected, attendanceRecorded } from "../infra/topics";
import { getOrm } from "../database/orm";
import { attendanceEventId } from "../modules/attendance/functions/outcomes.function";
import { flushOutcomes, pendingOutboxTenants } from "../modules/attendance/actions/outbox";

/*
 * Spec 058 E.13 / E.14 (row 15.17): the outcomes commerce bills by are staged in the register
 * write's transaction and published after commit. A publish that fails right after the commit
 * loses nothing: the write still succeeds, the outcome waits in the outbox and the relay
 * publishes it with the same id (commerce dedupes on it). A replayed write stages nothing new.
 */

let w: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("attobx");
});

afterEach(() => vi.restoreAllMocks());

/** Outcomes still waiting in this academy's outbox. */
async function pending(): Promise<{ topic: string; key: string }[]> {
  return withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ topic: string; key: string }[]>(
      `SELECT topic, payload->>'dedupeKey' AS key FROM event_outbox
        WHERE published_at IS NULL ORDER BY seq`,
    ),
  );
}

describe("attendance outcomes outbox (E.13 / E.14)", () => {
  it("a failed publish after the commit waits in the outbox; the relay sends it once", async () => {
    // Inside the register window (it opens 30 minutes before the start; starts are whole minutes).
    const eventId = await soonSession(w, 21);
    const athleteId = w.u10.athletes[0]!;
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    const recorded = vi.spyOn(attendanceRecorded, "publish").mockRejectedValue(new Error("down"));

    const req = {
      idempotencyKey: idem(),
      eventId,
      marks: [{ athleteId, status: "present" }],
      version: sheet.version,
      submit: true,
    };
    const done = await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(done.state).not.toBe("draft");
    const id = attendanceEventId(eventId, athleteId, 0);
    const waiting = await pending();
    expect(waiting.length).toBe(done.marks.length);
    expect(waiting).toContainEqual({ topic: "attendance-recorded", key: id });
    expect(await pendingOutboxTenants()).toContain(w.tenantId);

    // The bus is back: the relay publishes every waiting outcome, in order, once.
    recorded.mockReset().mockResolvedValue("msg");
    expect(await flushOutcomes(w.tenantId)).toBe(done.marks.length);
    expect(recorded).toHaveBeenCalledTimes(done.marks.length);
    expect(recorded).toHaveBeenCalledWith(
      expect.objectContaining({ attendanceEventId: id, dedupeKey: id, athleteId, revision: 0 }),
    );
    expect(await pending()).toEqual([]);
    expect(await flushOutcomes(w.tenantId)).toBe(0);

    // The offline queue's replay returns the first result and stages nothing.
    await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(await pending()).toEqual([]);
    expect(recorded).toHaveBeenCalledTimes(done.marks.length);
  });

  it("a correction commits its outcome with the mark; the relay endpoint sends it", async () => {
    const eventId = await soonSession(w, 22);
    const athleteId = w.u10.athletes[0]!;
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    vi.spyOn(attendanceRecorded, "publish").mockResolvedValue("msg");
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [{ athleteId, status: "present" }],
        version: sheet.version,
        submit: true,
      },
      { authData: w.headCoach },
    );
    expect(await pending()).toEqual([]);

    const corrected = vi.spyOn(attendanceCorrected, "publish").mockRejectedValue(new Error("down"));
    await attendance.correctMark(
      { eventId, athleteId, status: "absent", idempotencyKey: idem(), reason: "left early" },
      { authData: w.headCoach },
    );
    const id = attendanceEventId(eventId, athleteId, 1);
    expect(await pending()).toEqual([{ topic: "attendance-corrected", key: id }]);

    corrected.mockReset().mockResolvedValue("msg");
    const relayed = await attendance.relayAttendanceOutbox();
    expect(relayed.published).toBeGreaterThanOrEqual(1);
    expect(corrected).toHaveBeenCalledWith(
      expect.objectContaining({
        attendanceEventId: id,
        supersedesEventId: attendanceEventId(eventId, athleteId, 0),
        previousStatus: "present",
        status: "absent",
        source: "correction",
      }),
    );
    expect(JSON.stringify(corrected.mock.calls)).not.toContain("left early");
    expect(await pending()).toEqual([]);
  });
});
