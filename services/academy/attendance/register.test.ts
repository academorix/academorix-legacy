import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../scheduling/test-world";

/*
 * Ported from packages/academorix/api/src/fixtures/client.test.ts ("head coach submit confirms; stale
 * version is rejected; assistants only submit"), against the real attendance handlers.
 */

let w: OpsWorld;
let forHead = "";
let forAssistant = "";
let u12Now = "";

beforeAll(async () => {
  w = await opsWorld("attreg");
  forHead = await soonSession(w, 20);
  forAssistant = await soonSession(w, 30);
  u12Now = await soonSession(w, 25, { teamId: w.u12.id });
});

describe("register submit", () => {
  it("a head coach's submit confirms; a stale version is aborted", async () => {
    const sheet = await attendance.attendance({ eventId: forHead }, { authData: w.headCoach });
    expect(sheet.state).toBe("draft");
    const saved = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: forHead,
        marks: [],
        version: sheet.version,
        submit: false,
      },
      { authData: w.headCoach },
    );
    expect(saved.version).toBe(sheet.version + 1);
    // CON-043: a draft save keeps unmarked athletes as suggestions, not saved marks.
    expect(saved.marks.every((m) => m.prefilled)).toBe(true);
    await expect(
      attendance.saveAttendance(
        {
          idempotencyKey: idem(),
          eventId: forHead,
          marks: [],
          version: sheet.version,
          submit: true,
        },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    const done = await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: forHead, marks: [], version: saved.version, submit: true },
      { authData: w.headCoach },
    );
    expect(done.state).toBe("confirmed");
    // …and submit saves the suggestions for everyone left unmarked.
    expect(done.marks.some((m) => m.prefilled)).toBe(false);
  });

  it("an assistant coach's submit only submits", async () => {
    const sheet = await attendance.attendance({ eventId: forAssistant }, { authData: w.coach });
    const done = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: forAssistant,
        marks: [],
        version: sheet.version,
        submit: true,
      },
      { authData: w.coach },
    );
    expect(done.state).toBe("submitted");
  });

  // Ported from console-pages.test.ts ("registers"): the register list's saved state, a coach
  // only for their own teams (the late / open status is derived by the console's HTTP route).
  it("register summaries: staff see every register's state; a coach only their team's", async () => {
    const u12 = await attendance.attendance({ eventId: u12Now }, { authData: w.owner });
    await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: u12Now, marks: [], version: u12.version, submit: false },
      { authData: w.owner },
    );
    const all = await attendance.registerSummaries(
      { eventIds: [forHead, u12Now] },
      { authData: w.owner },
    );
    expect(Object.fromEntries(all.registers.map((r) => [r.eventId, r.state]))).toEqual({
      [forHead]: "confirmed",
      [u12Now]: "draft",
    });
    const mine = await attendance.registerSummaries(
      { eventIds: [forHead, u12Now] },
      { authData: w.coach },
    );
    expect(mine.registers.map((r) => r.eventId)).toEqual([forHead]);
  });
});

describe("per-athlete mark (offline queue unit)", () => {
  it("same idempotencyKey twice returns equal sheets and bumps version once", async () => {
    const eventId = await soonSession(w, 15);
    const key = idem();
    const mark = {
      athleteId: w.u10.athletes[0]!,
      status: "present" as const,
      method: "manual" as const,
      note: null,
    };
    const before = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(before.version).toBe(0);
    const first = await attendance.markAthlete(
      { eventId, idempotencyKey: key, ...mark },
      { authData: w.headCoach },
    );
    const after = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(after.version).toBe(1);
    const second = await attendance.markAthlete(
      { eventId, idempotencyKey: key, ...mark },
      { authData: w.headCoach },
    );
    expect(second).toEqual(first);
    const final = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(final.version).toBe(1);
  });

  it("an offline mark replayed later doesn't overwrite a newer correction (CXF-017)", async () => {
    const eventId = await soonSession(w, 17);
    const athleteId = w.u10.athletes[1]!;
    const taken = new Date(Date.now() - 60_000).toISOString();
    // The manager corrects to late now; the coach's offline "absent" from a minute ago lands after.
    await attendance.markAthlete(
      { eventId, idempotencyKey: idem(), athleteId, status: "late", method: "manual", note: null },
      { authData: w.headCoach },
    );
    const replay = await attendance.markAthlete(
      {
        eventId,
        idempotencyKey: idem(),
        athleteId,
        status: "absent",
        method: "manual",
        note: null,
        observedAt: taken,
      },
      { authData: w.headCoach },
    );
    expect(replay.marks.find((m) => m.athleteId === athleteId)?.status).toBe("late");
  });

  it("a mark observed just before another call created the register still applies (CXF-017)", async () => {
    const eventId = await soonSession(w, 18);
    const before = new Date(Date.now() - 5_000).toISOString();
    // The first tap creates the register (pre-filling every athlete) …
    await attendance.markAthlete(
      {
        eventId,
        idempotencyKey: idem(),
        athleteId: w.u10.athletes[0]!,
        status: "present",
        method: "manual",
        note: null,
      },
      { authData: w.headCoach },
    );
    // … a second tap on another athlete, taken a moment earlier on the device, lands after.
    const athleteId = w.u10.athletes[1]!;
    const second = await attendance.markAthlete(
      {
        eventId,
        idempotencyKey: idem(),
        athleteId,
        status: "late",
        method: "manual",
        note: null,
        observedAt: before,
      },
      { authData: w.headCoach },
    );
    expect(second.marks.find((m) => m.athleteId === athleteId)?.status).toBe("late");
  });

  it("confirmed register rejects markAthlete with failed_precondition", async () => {
    const eventId = await soonSession(w, 16);
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [],
        version: sheet.version,
        submit: true,
      },
      { authData: w.headCoach },
    );
    await expect(
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[0]!,
          status: "present",
          method: "manual",
        },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("cancelled session rejects markAthlete with failed_precondition", async () => {
    const { scheduling } = await import("~encore/clients");
    const eventId = await soonSession(w, 17);
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId, scope: "this", reason: "Pitch closed" },
      { authData: w.owner },
    );
    await expect(
      attendance.markAthlete(
        {
          eventId,
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[0]!,
          status: "present",
          method: "manual",
        },
        { authData: w.headCoach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: "this session was cancelled" });
  });
});
