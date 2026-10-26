import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { opsWorld, soonSession, type OpsWorld } from "../scheduling/test-world";

/*
 * Coach scoping on registers: a coach reads and takes attendance only for the teams they hold a
 * coach / head_coach grant on. Another team's register is not_found (no existence leak) — for a
 * plain coach and for a coach who is also a parent (tenant-wide guardian grant). Staff keep
 * their scope; families never see a register.
 */
describe("attendance · coach scoping", () => {
  let w: OpsWorld;
  let u10Now = "";
  let u12Now = "";

  beforeAll(async () => {
    w = await opsWorld("attscope");
    u10Now = await soonSession(w, 20);
    u12Now = await soonSession(w, 25, { teamId: w.u12.id });
  });

  it("a coach reads and saves their own team's register", async () => {
    const sheet = await attendance.attendance({ eventId: u10Now }, { authData: w.coach });
    expect(sheet.canTake).toBe(true);
    const saved = await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: u10Now, marks: [], version: sheet.version, submit: false },
      { authData: w.coach },
    );
    expect(saved.version).toBe(sheet.version + 1);
  });

  it("a mark for an athlete who left the roster is skipped, not the whole save (CXF-010)", async () => {
    const sheet = await attendance.attendance({ eventId: u10Now }, { authData: w.coach });
    const gone = newPublicId("athlete");
    const saved = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: u10Now,
        marks: [{ athleteId: gone, status: "present" }],
        version: sheet.version,
        submit: false,
      },
      { authData: w.coach },
    );
    expect(saved.version).toBe(sheet.version + 1);
    expect(saved.skipped).toEqual([gone]);
  });

  it("another team's register is not_found — reads and writes", async () => {
    const coachParent = authAs({
      tenantID: w.tenantId,
      userID: newPublicId("user"),
      grants: [grant("coach", w.u10.path), grant("guardian", w.rootPath)],
      name: "Karim Coach-Parent",
    });
    for (const who of [w.coach, w.headCoach, coachParent]) {
      await expect(
        attendance.attendance({ eventId: u12Now }, { authData: who }),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        attendance.saveAttendance(
          { idempotencyKey: idem(), eventId: u12Now, marks: [], version: 0, submit: false },
          { authData: who },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("an unknown session is not_found (only a scheduling outage stays an internal error)", async () => {
    await expect(
      attendance.attendance({ eventId: newPublicId("event") }, { authData: w.coach }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("staff read every register in scope; a guardian reads none", async () => {
    const desk = await attendance.attendance({ eventId: u12Now }, { authData: w.frontDesk });
    expect(desk.eventId).toBe(u12Now);
    await expect(
      attendance.attendance({ eventId: u10Now }, { authData: w.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
