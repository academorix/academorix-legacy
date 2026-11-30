import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { ClockEventRow, LeaveRequestRow, ShiftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  countsIn,
  type SeededAcademy,
  seedAcademy,
  userUuid,
  WORKFORCE_TABLES,
} from "../services/test-seed.service";

/*
 * ACA-1965, tenant isolation in the database: one academy never reads, changes or writes into
 * another's workforce rows, and a statement with no academy context sees nothing (fail closed).
 * The endpoint-level checks (not_found for another academy's shift, swap or leave) live in the
 * area tests (clock, swaps, leave); this proves the floor under them.
 */

let orm: MikroORM;
let A: SeededAcademy;
let B: SeededAcademy;
const staffA = userUuid();
const staffB = userUuid();

beforeAll(async () => {
  orm = await getOrm();
  A = await seedAcademy(orm, { staff: staffA, manager: userUuid(), colleague: userUuid() });
  B = await seedAcademy(orm, { staff: staffB, manager: userUuid(), colleague: userUuid() });
});

describe("workforce tenant isolation", () => {
  it("each academy reads its own rows in every table, and none of the other's", async () => {
    const a = await countsIn(orm, A.tenantId);
    const b = await countsIn(orm, B.tenantId);
    const expected = {
      workforce_clock_events: 2,
      workforce_swaps: 1,
      workforce_assignments: 1,
      workforce_availability: 1,
      workforce_leave_requests: 2,
      workforce_leave_balances: 1,
      workforce_shifts: 2,
    };
    expect(a).toEqual(expected);
    expect(b).toEqual(expected);
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      const staff = await em.execute<{ staff_id: string }[]>(
        `SELECT DISTINCT staff_id FROM workforce_clock_events`,
      );
      expect(staff).toEqual([{ staff_id: staffA }]);
    });
  });

  it("the entity layer reads the same way: B's ids are not found from A", async () => {
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      expect(await em.findOne(ShiftRow, { id: B.shiftId })).toBeNull();
      expect(await em.findOne(LeaveRequestRow, { id: B.leaveId })).toBeNull();
      expect(await em.findOne(ClockEventRow, { id: B.clockId })).toBeNull();
      expect(await em.findOne(ShiftRow, { id: A.shiftId })).not.toBeNull();
    });
  });

  it("an update or delete from A on B's rows touches nothing", async () => {
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      for (const table of WORKFORCE_TABLES)
        await em.execute(`DELETE FROM ${table} WHERE tenant_id = ?::uuid`, [
          fromPublicId("tenant", B.tenantId),
        ]);
      await em.execute(`UPDATE workforce_shifts SET status = 'cancelled' WHERE id = ?::uuid`, [
        B.shiftId,
      ]);
    });
    const b = await countsIn(orm, B.tenantId);
    expect(Object.values(b).every((n) => n > 0)).toBe(true);
    const [shift] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ status: string }[]>(`SELECT status FROM workforce_shifts WHERE id = ?::uuid`, [
        B.shiftId,
      ]),
    );
    expect(shift).toEqual({ status: "assigned" });
  });

  it("A can't write a row that names B, nor attach to B's shift", async () => {
    const bTenant = fromPublicId("tenant", B.tenantId);
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO workforce_leave_requests (id, tenant_id, staff_id, kind, from_date, to_date, days, state, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'annual', current_date, current_date, 1, 'requested', now(), now())`,
          [randomUUID(), bTenant, staffA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute(`UPDATE workforce_availability SET tenant_id = ?::uuid`, [bTenant]),
      ),
    ).rejects.toThrow(/row-level security/);
    expect((await countsIn(orm, B.tenantId)).workforce_leave_requests).toBe(2);
  });

  it("fail closed: a statement with no academy context sees zero rows in every table", async () => {
    const conn = orm.em.fork().getConnection();
    for (const table of WORKFORCE_TABLES) {
      const [r] = await conn.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
      expect({ table, n: r?.n }).toEqual({ table, n: 0 });
    }
  });
});
