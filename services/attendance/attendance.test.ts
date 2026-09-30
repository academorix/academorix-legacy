import { beforeAll, describe, expect, it } from "vitest";
import { attendance, scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../lib/testing";
import { oneOff, opsWorld, soonSession, type OpsWorld } from "../scheduling/test-world";
import { MarkRow, RegisterRow } from "./entities";
import { getOrm } from "./orm";

/* Ported from the attendance cases of packages/api/src/fixtures/client.test.ts. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("att");
});

describe("attendance", () => {
  it("pre-fills from RSVPs; head coach submit confirms; a stale version is rejected", async () => {
    const id = await soonSession(w);
    await scheduling.respondRsvp(
      { idempotencyKey: idem(), id, athleteId: w.u10.athletes[0]!, status: "confirmed" },
      { authData: w.guardian },
    );
    await scheduling.respondRsvp(
      { idempotencyKey: idem(), id, athleteId: w.u10.athletes[1]!, status: "declined" },
      { authData: w.otherGuardian },
    );
    const sheet = await attendance.attendance({ eventId: id }, { authData: w.headCoach });
    expect(sheet.state).toBe("draft");
    expect(sheet.version).toBe(0);
    expect(sheet.marks).toHaveLength(6);
    expect(sheet.marks[0]).toMatchObject({ status: "present", firstName: "Adam" });
    expect(sheet.marks[1]!.status).toBe("excused");
    expect(sheet.marks[2]!.status).toBe("absent");
    const saved = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: id,
        marks: [{ athleteId: w.u10.athletes[2]!, status: "late", minutesLate: 10 }],
        version: sheet.version,
        submit: false,
      },
      { authData: w.headCoach },
    );
    expect(saved.version).toBe(1);
    expect(saved.marks[2]).toMatchObject({ status: "late", minutesLate: 10 });
    expect(
      await code(
        attendance.saveAttendance(
          { idempotencyKey: idem(), eventId: id, marks: [], version: sheet.version, submit: true },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("aborted");
    const done = await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: id, marks: [], version: saved.version, submit: true },
      { authData: w.headCoach },
    );
    expect(done.state).toBe("confirmed");
    expect(done.locked).toBe(true);
    expect(
      await code(
        attendance.markAthlete(
          { idempotencyKey: idem(), eventId: id, athleteId: w.u10.athletes[3]!, status: "present" },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("an assistant's submit waits for the head coach's lock", async () => {
    const id = await soonSession(w, 25);
    const sheet = await attendance.attendance({ eventId: id }, { authData: w.coach });
    expect(sheet.canConfirm).toBe(false);
    const sub = await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: id, marks: [], version: 0, submit: true },
      { authData: w.coach },
    );
    expect(sub.state).toBe("submitted");
    expect(
      await code(
        attendance.lockAttendance({ idempotencyKey: idem(), eventId: id }, { authData: w.coach }),
      ),
    ).toBe("permission_denied");
    const locked = await attendance.lockAttendance(
      { idempotencyKey: idem(), eventId: id },
      { authData: w.headCoach },
    );
    expect(locked.state).toBe("confirmed");
    const again = await attendance.lockAttendance(
      { idempotencyKey: idem(), eventId: id },
      { authData: w.headCoach },
    );
    expect(again.version).toBe(locked.version);
  });

  it("replays from the offline queue return the first result and change nothing", async () => {
    const id = await soonSession(w, 26);
    const key = idem();
    const a1 = await attendance.markAthlete(
      { idempotencyKey: key, eventId: id, athleteId: w.u10.athletes[4]!, status: "absent" },
      { authData: w.coach },
    );
    const b = await attendance.markAthlete(
      { idempotencyKey: idem(), eventId: id, athleteId: w.u10.athletes[5]!, status: "late" },
      { authData: w.coach },
    );
    const replay = await attendance.markAthlete(
      { idempotencyKey: key, eventId: id, athleteId: w.u10.athletes[4]!, status: "absent" },
      { authData: w.coach },
    );
    expect(replay).toEqual(a1);
    const now = await attendance.attendance({ eventId: id }, { authData: w.coach });
    expect(now.version).toBe(b.version);
    // The durable key survives the cache: it is a row, committed with the write.
    const orm = await getOrm();
    const { withTenant } = await import("@academorix/db");
    const { IdempotencyRow } = await import("./entities");
    const rows = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.find(IdempotencyRow, { key }),
    );
    expect(rows).toHaveLength(1);
  });

  it("opens 30 minutes before the start; not for cancelled sessions", async () => {
    const later = await oneOff(w, 3, "17:00");
    expect(
      await code(
        attendance.saveAttendance(
          { idempotencyKey: idem(), eventId: later, marks: [], version: 0, submit: false },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("rejects marks for athletes not on the roster", async () => {
    const id = await soonSession(w, 27);
    expect(
      await code(
        attendance.saveAttendance(
          {
            idempotencyKey: idem(),
            eventId: id,
            marks: [{ athleteId: w.u12.athletes[0]!, status: "present" }],
            version: 0,
            submit: false,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("families can't read the register; front desk reads but can't take", async () => {
    const id = await soonSession(w, 28);
    expect(await code(attendance.attendance({ eventId: id }, { authData: w.guardian }))).toBe(
      "not_found",
    );
    const desk = await attendance.attendance({ eventId: id }, { authData: w.frontDesk });
    expect(desk.canTake).toBe(false);
    expect(
      await code(
        attendance.saveAttendance(
          { idempotencyKey: idem(), eventId: id, marks: [], version: 0, submit: false },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("rates count present + late over confirmed registers", async () => {
    const r = await attendance.athleteAttendance(
      { athleteId: w.u10.athletes[2]! },
      { authData: w.owner },
    );
    // Late in the first (confirmed) register, absent in the assistant's (locked) one.
    expect(r.counts).toMatchObject({ late: 1, absent: 1 });
    expect(r.rate).toBe(50);
  });
});

describe("attendance isolation", () => {
  let B: OpsWorld;
  let eventA: string;
  beforeAll(async () => {
    B = await opsWorld("attb");
    eventA = await soonSession(w, 29);
    await attendance.saveAttendance(
      { idempotencyKey: idem(), eventId: eventA, marks: [], version: 0, submit: false },
      { authData: w.headCoach },
    );
  });

  it("get / update / lock: B on A's register is not_found", async () => {
    expect(await code(attendance.attendance({ eventId: eventA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        attendance.saveAttendance(
          { idempotencyKey: idem(), eventId: eventA, marks: [], version: 1, submit: true },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        attendance.lockAttendance(
          { idempotencyKey: idem(), eventId: eventA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("list: B's rates see none of A's marks", async () => {
    const r = await attendance.athleteAttendance(
      { athleteId: w.u10.athletes[2]! },
      { authData: B.owner },
    );
    expect(r.rate).toBeNull();
  });

  it("register summaries: the team's coach and staff see it; B and another team's coach don't", async () => {
    const mine = await attendance.registerSummaries(
      { eventIds: [eventA] },
      { authData: w.headCoach },
    );
    expect(mine.registers).toEqual([expect.objectContaining({ eventId: eventA, state: "draft" })]);
    expect(
      (await attendance.registerSummaries({ eventIds: [eventA] }, { authData: w.owner })).registers,
    ).toHaveLength(1);
    expect(
      (await attendance.registerSummaries({ eventIds: [eventA] }, { authData: B.owner })).registers,
    ).toEqual([]);
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect(
      (await attendance.registerSummaries({ eventIds: [eventA] }, { authData: u12Coach }))
        .registers,
    ).toEqual([]);
  });

  it("a coach of another team can't read the register", async () => {
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect(await code(attendance.attendance({ eventId: eventA }, { authData: u12Coach }))).toBe(
      "not_found",
    );
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["registers", "marks", "idempotency_keys"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(RegisterRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(MarkRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
