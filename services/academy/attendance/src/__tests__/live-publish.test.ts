import { beforeAll, describe, expect, it, vi } from "vitest";
import { attendance } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { recordChanged } from "../../../../platform/live/src/infra/topics";

/*
 * Live table invalidation: every committed write publishes a record-changed v1 notice
 * (ids only). The test spies on the topic's publish method.
 */

let w: OpsWorld;
let sessionId = "";

beforeAll(async () => {
  w = await opsWorld("attlive");
  sessionId = await soonSession(w, 20);
});

describe("attendance live publish", () => {
  it("saveAttendance (submit false) publishes one attendance update", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");

    const sheet = await attendance.attendance({ eventId: sessionId }, { authData: w.headCoach });
    expect(sheet.state).toBe("draft");

    const saved = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: sessionId,
        marks: [],
        version: sheet.version,
        submit: false,
      },
      { authData: w.headCoach },
    );

    expect(saved.version).toBe(sheet.version + 1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "attendance",
        id: sessionId,
        op: "update",
      }),
    );
    expect(spy.mock.calls[0]?.[0]).toHaveProperty("scopePath");
    expect(typeof spy.mock.calls[0]?.[0]?.scopePath).toBe("string");

    const callsJson = JSON.stringify(spy.mock.calls);
    expect(callsJson).not.toContain("Olivia");
    expect(callsJson).not.toContain("Omar");
    expect(callsJson).not.toContain("Lina");
    expect(callsJson).not.toContain("Sara");
    expect(callsJson).not.toContain("Khalid");

    spy.mockRestore();
  });

  it("markAthlete publishes one attendance update", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");

    await attendance.attendance({ eventId: sessionId }, { authData: w.headCoach });
    const athleteId = w.u10.athletes[0]!;

    await attendance.markAthlete(
      {
        idempotencyKey: idem(),
        eventId: sessionId,
        athleteId,
        status: "present",
        method: "manual",
      },
      { authData: w.headCoach },
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "attendance",
        id: sessionId,
        op: "update",
      }),
    );

    const callsJson = JSON.stringify(spy.mock.calls);
    expect(callsJson).not.toContain("Olivia");
    expect(callsJson).not.toContain("Omar");
    expect(callsJson).not.toContain("Lina");

    spy.mockRestore();
  });

  it("lockAttendance on a submitted register publishes one attendance update", async () => {
    const sheet = await attendance.attendance({ eventId: sessionId }, { authData: w.headCoach });

    const submitted = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: sessionId,
        marks: [],
        version: sheet.version,
        submit: true,
      },
      { authData: w.coach },
    );
    expect(submitted.state).toBe("submitted");

    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");

    const locked = await attendance.lockAttendance(
      {
        idempotencyKey: idem(),
        eventId: sessionId,
      },
      { authData: w.headCoach },
    );
    expect(locked.state).toBe("confirmed");

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "attendance",
        id: sessionId,
        op: "update",
      }),
    );

    const callsJson = JSON.stringify(spy.mock.calls);
    expect(callsJson).not.toContain("Olivia");
    expect(callsJson).not.toContain("Omar");
    expect(callsJson).not.toContain("Lina");

    spy.mockRestore();
  });

  it("lockAttendance replay (same idempotency key) publishes nothing", async () => {
    const key = idem();

    const locked = await attendance.lockAttendance(
      {
        idempotencyKey: key,
        eventId: sessionId,
      },
      { authData: w.headCoach },
    );
    expect(locked.state).toBe("confirmed");

    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");

    const replay = await attendance.lockAttendance(
      {
        idempotencyKey: key,
        eventId: sessionId,
      },
      { authData: w.headCoach },
    );
    expect(replay.state).toBe("confirmed");

    expect(spy).not.toHaveBeenCalled();

    spy.mockRestore();
  });

  it("lockAttendance refused (assistant coach) publishes nothing", async () => {
    const anotherSessionId = await soonSession(w, 25);

    const sheet = await attendance.attendance({ eventId: anotherSessionId }, { authData: w.coach });

    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: anotherSessionId,
        marks: [],
        version: sheet.version,
        submit: true,
      },
      { authData: w.coach },
    );

    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");

    await expect(
      attendance.lockAttendance(
        {
          idempotencyKey: idem(),
          eventId: anotherSessionId,
        },
        { authData: w.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });

    expect(spy).not.toHaveBeenCalled();

    spy.mockRestore();
  });
});
