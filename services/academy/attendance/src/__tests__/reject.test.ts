import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";

/*
 * 2.61 (a): a head coach / manager sends a submitted register back for correction.
 */

let w: OpsWorld;
let toReject = "";
let toConfirm = "";
let neverSubmitted = "";

beforeAll(async () => {
  w = await opsWorld("attrej");
  toReject = await soonSession(w, 20);
  toConfirm = await soonSession(w, 25);
  neverSubmitted = await soonSession(w, 30);
});

async function assistantSubmits(eventId: string) {
  const sheet = await attendance.attendance({ eventId }, { authData: w.coach });
  return attendance.saveAttendance(
    { idempotencyKey: idem(), eventId, marks: [], version: sheet.version, submit: true },
    { authData: w.coach },
  );
}

describe("register send-back", () => {
  it("submitted → draft with the note; version bumped; resubmit clears it", async () => {
    const submitted = await assistantSubmits(toReject);
    expect(submitted.state).toBe("submitted");

    await expect(
      attendance.rejectAttendance(
        { idempotencyKey: idem(), eventId: toReject, reason: "   " },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      attendance.rejectAttendance(
        { idempotencyKey: idem(), eventId: toReject, reason: "Check the late arrivals" },
        { authData: w.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });

    const key = idem();
    const back = await attendance.rejectAttendance(
      { idempotencyKey: key, eventId: toReject, reason: "Check the late arrivals" },
      { authData: w.headCoach },
    );
    expect(back.state).toBe("draft");
    expect(back.rejectReason).toBe("Check the late arrivals");
    expect(back.rejectedAt).not.toBeNull();
    expect(back.version).toBe(submitted.version + 1);

    // A replay returns the first result and changes nothing.
    const replay = await attendance.rejectAttendance(
      { idempotencyKey: key, eventId: toReject, reason: "Check the late arrivals" },
      { authData: w.headCoach },
    );
    expect(replay.version).toBe(back.version);

    const again = await assistantSubmits(toReject);
    expect(again.state).toBe("submitted");
    expect(again.rejectReason).toBeNull();
    expect(again.rejectedAt).toBeNull();
  });

  it("a confirmed register cannot be sent back", async () => {
    await assistantSubmits(toConfirm);
    await attendance.lockAttendance(
      { idempotencyKey: idem(), eventId: toConfirm },
      { authData: w.headCoach },
    );
    await expect(
      attendance.rejectAttendance(
        { idempotencyKey: idem(), eventId: toConfirm, reason: "Wrong" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a draft cannot be sent back", async () => {
    await expect(
      attendance.rejectAttendance(
        { idempotencyKey: idem(), eventId: neverSubmitted, reason: "Wrong" },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("the register summary carries the send-back for the Needs correction badge", async () => {
    const { registers } = await attendance.registerSummaries(
      { eventIds: [toReject] },
      { authData: w.owner },
    );
    expect(registers[0]?.state).toBe("submitted");
    expect(registers[0]?.rejectedAt).toBeNull();
  });
});
