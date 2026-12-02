import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, people } from "~encore/clients";

import { idem } from "#lib/testing";
import { letters } from "../../../people/src/__tests__/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { MarkRow, RegisterRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's attendance
 * registers and marks; RLS is fail-closed.
 */
describe("attendance isolation", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  let eventA: string;
  let athleteA: string;

  beforeAll(async () => {
    A = await opsWorld("atta");
    B = await opsWorld("attb");
    eventA = await soonSession(A, 20);
    athleteA = A.u10.athletes[0]!;
    const sheet = await attendance.attendance({ eventId: eventA }, { authData: A.coach });
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: eventA,
        marks: [
          {
            athleteId: athleteA,
            status: "present",
            method: "manual",
            note: null,
            minutesLate: null,
          },
        ],
        version: sheet.version,
        submit: false,
      },
      { authData: A.coach },
    );
  });

  it("list: B's staff see none of A's registers", async () => {
    const mine = await attendance.registerSummaries({ eventIds: [eventA] }, { authData: B.owner });
    expect(mine.registers).toEqual([]);
    const theirs = await attendance.registerSummaries(
      { eventIds: [eventA] },
      { authData: A.owner },
    );
    expect(theirs.registers.length).toBe(1);
  });

  it("get: B reading A's register is not_found", async () => {
    await expect(
      attendance.attendance({ eventId: eventA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B marking / saving A's register is not_found", async () => {
    await expect(
      attendance.markAthlete(
        {
          idempotencyKey: idem(),
          eventId: eventA,
          athleteId: athleteA,
          status: "absent",
          method: "manual",
          note: null,
          minutesLate: null,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      attendance.saveAttendance(
        { idempotencyKey: idem(), eventId: eventA, marks: [], version: 0, submit: false },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("get: B reading A's athlete rate is not_found; A still reads it", async () => {
    const made = await people.createAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Tariq",
          lastName: `Nasser${letters()}`,
          dateOfBirth: "2017-03-02",
          gender: "male",
        },
        guardians: [
          {
            firstName: "Mona",
            lastName: "Nasser",
            email: `mona.${letters()}@example.com`,
            phone: "+971 50 111 2222",
            relationship: "mother",
            // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
            communication: { channels: ["email"], language: "en" },
          },
        ],
        documents: [],
        enrollment: null,
        membership: null,
      },
      { authData: A.owner },
    );
    const real = made.athlete.id;
    await expect(
      attendance.athleteAttendance({ athleteId: real }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    const mine = await attendance.athleteAttendance({ athleteId: real }, { authData: A.owner });
    expect(mine.athleteId).toBe(real);
  });

  it("lock: B locking A's register is not_found", async () => {
    await expect(
      attendance.lockAttendance({ idempotencyKey: idem(), eventId: eventA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) sees A's register and mark, withTenant(B) sees none", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, async (em) => ({
      registers: await em.count(RegisterRow, {}),
      marks: await em.count(MarkRow, {}),
    }));
    expect(inA.registers).toBeGreaterThan(0);
    expect(inA.marks).toBeGreaterThan(0);
    const inB = await withTenant(orm, B.owner, async (em) => ({
      registers: await em.count(RegisterRow, {}),
      marks: await em.count(MarkRow, {}),
    }));
    expect(inB).toEqual({ registers: 0, marks: 0 });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM registers) + (SELECT COUNT(*) FROM marks) AS n`,
      ),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(RegisterRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot insert a register for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO registers (event_id, tenant_id, scope_id, scope_path, team_id, state, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'draft', 0, now(), now())`,
          [
            fromPublicId("event", newPublicId("event")),
            fromPublicId("tenant", A.tenantId),
            fromPublicId("scope", newPublicId("scope")),
            A.u10.path,
            fromPublicId("team", A.u10.id),
          ],
        ),
      ),
    ).rejects.toThrow();
  });
});
