import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import {
  ClockEventRow,
  HandoverRow,
  LeaveRequestRow,
  ShiftRow,
  TaskRow,
  TaskTemplateRow,
} from "../../../database/entities/entities";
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
      // The presence tables (migration 6, ACA-1975): RLS ENABLE + FORCE, none seeded here.
      workforce_presence_proofs: 0,
      workforce_presence_challenges: 0,
      workforce_devices: 0,
      workforce_tasks: 4,
      workforce_task_templates: 1,
      workforce_handovers: 2,
      workforce_staff_status: 1,
      workforce_clock_events: 2,
      workforce_swaps: 1,
      workforce_assignments: 1,
      workforce_availability: 1,
      workforce_leave_requests: 2,
      workforce_leave_balances: 1,
      workforce_shifts: 2,
      workforce_shift_template_slots: 1,
      workforce_shift_templates: 1,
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
      expect(await em.findOne(TaskTemplateRow, { id: B.taskTemplateId })).toBeNull();
      expect(await em.findOne(TaskRow, { id: B.checklistTaskId })).toBeNull();
      expect(await em.findOne(HandoverRow, { id: B.handoverId })).toBeNull();
      expect(await em.findOne(HandoverRow, { id: A.handoverId })).not.toBeNull();
      expect(await em.findOne(ShiftRow, { id: A.shiftId })).not.toBeNull();
      expect(await em.findOne(TaskTemplateRow, { id: A.taskTemplateId })).not.toBeNull();
    });
  });

  it("an update or delete from A on B's rows touches nothing", async () => {
    const bBefore = await countsIn(orm, B.tenantId);
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      for (const table of WORKFORCE_TABLES)
        await em.execute(`DELETE FROM ${table} WHERE tenant_id = ?::uuid`, [
          fromPublicId("tenant", B.tenantId),
        ]);
      await em.execute(`UPDATE workforce_shifts SET status = 'cancelled' WHERE id = ?::uuid`, [
        B.shiftId,
      ]);
      await em.execute(
        `UPDATE workforce_task_templates SET archived_at = now() WHERE id = ?::uuid`,
        [B.taskTemplateId],
      );
    });
    expect(await countsIn(orm, B.tenantId)).toEqual(bBefore);
    const [template] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ archived_at: Date | null }[]>(
        `SELECT archived_at FROM workforce_task_templates WHERE id = ?::uuid`,
        [B.taskTemplateId],
      ),
    );
    expect(template).toEqual({ archived_at: null });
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
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO workforce_task_templates (id, tenant_id, name, kind, venue_id, items, created_by, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, 'Closing', 'closing', ?::uuid, ARRAY['Lock up'], ?::uuid, now(), now())`,
          [randomUUID(), bTenant, randomUUID(), staffA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO workforce_handovers (id, tenant_id, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at)
           VALUES (?::uuid, ?::uuid, true, true, true, true, now(), now() + interval '90 days')`,
          [randomUUID(), bTenant],
        ),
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
