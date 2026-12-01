import { toPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import type * as AuditPublish from "../functions/audit-publish.function";
import { onTenantErasure } from "../listeners/erasure.listener";
import { eraseMemberIn, onAccountErased, totalOf } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { countsIn, type SeededAcademy, seedAcademy, userUuid } from "../services/test-seed.service";

// Every audit the member erasure publishes is recorded by its dedupe key.
const published: { key: string; action: string }[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      await m.recordSystemAudit(...args);
      published.push({ key: args[2].dedupeKey ?? "", action: args[2].action });
    }),
  };
});

/*
 * ACA-1965, erasure: an academy's erasure (`due`) hard-deletes every workforce row of that academy
 * and only it; `requested` / `cancelled` change nothing; a redelivery is a no-op. A member's
 * account erasure removes their availability, balances and staff status, releases and cancels what is live,
 * clears their link on what history keeps, in every academy, leaves other people's rows alone
 * and publishes one audit per academy; a redelivery changes nothing.
 */

let orm: MikroORM;
beforeAll(async () => {
  orm = await getOrm();
});

const tenantMsg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const accountMsg = (userUuidValue: string) => ({
  version: 1 as const,
  userId: toPublicId("user", userUuidValue),
});

describe("workforce tenant erasure", () => {
  let A: SeededAcademy;
  let B: SeededAcademy;

  beforeAll(async () => {
    A = await seedAcademy(orm, { staff: userUuid(), manager: userUuid(), colleague: userUuid() });
    B = await seedAcademy(orm, { staff: userUuid(), manager: userUuid(), colleague: userUuid() });
  });

  it("requested and cancelled delete nothing", async () => {
    const before = await countsIn(orm, A.tenantId);
    await onTenantErasure(tenantMsg(A.tenantId, "requested"));
    await onTenantErasure(tenantMsg(A.tenantId, "cancelled"));
    expect(await countsIn(orm, A.tenantId)).toEqual(before);
  });

  it("due empties every workforce table of this academy only, and a redelivery is a no-op", async () => {
    const bBefore = await countsIn(orm, B.tenantId);
    const first = await onTenantErasure(tenantMsg(A.tenantId, "due"));
    expect(first?.retained ?? []).toEqual([]);
    expect(Object.values(await countsIn(orm, A.tenantId)).every((n) => n === 0)).toBe(true);
    const again = await onTenantErasure(tenantMsg(A.tenantId, "due"));
    expect(Object.values(again?.deleted ?? {}).every((n) => n === 0)).toBe(true);
    expect(await countsIn(orm, B.tenantId)).toEqual(bBefore);
  });
});

describe("workforce member erasure", () => {
  const erased = userUuid();
  const managerA = userUuid();
  const colleague = userUuid();
  let A: SeededAcademy;
  let B: SeededAcademy;
  let other: SeededAcademy;
  const otherStaff = userUuid();

  beforeAll(async () => {
    A = await seedAcademy(orm, { staff: erased, manager: managerA, colleague });
    // In B the erased person is the manager of someone else's records.
    B = await seedAcademy(orm, { staff: otherStaff, manager: erased, colleague: userUuid() });
    other = await seedAcademy(orm, {
      staff: userUuid(),
      manager: userUuid(),
      colleague: userUuid(),
    });
  });

  it("reaches every academy that holds a row about the person, with one audit each", async () => {
    const otherBefore = await countsIn(orm, other.tenantId);
    const r = await onAccountErased(accountMsg(erased));
    expect(r.tenants).toBe(2);
    expect(r.rows).toBeGreaterThan(0);
    const keys = published
      .filter((p) => p.action === "workforce_member.erased")
      .map((p) => p.key)
      .sort();
    expect(keys).toEqual(
      [A.tenantId, B.tenantId]
        .map((t) => `workforce.erased:${t}:${toPublicId("user", erased)}`)
        .sort(),
    );
    expect(await countsIn(orm, other.tenantId)).toEqual(otherBefore);
  });

  it("as the staff member: own preferences deleted, live work released or cancelled, history unlinked", async () => {
    await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      const q = async <T>(sql: string, params: unknown[] = []) =>
        (await em.execute<T[]>(sql, params))[0];
      expect(
        await q<{ a: number; b: number; c: number }>(
          `SELECT (SELECT count(*)::int FROM workforce_availability) AS a,
                  (SELECT count(*)::int FROM workforce_leave_balances) AS b,
                  (SELECT count(*)::int FROM workforce_staff_status) AS c`,
        ),
      ).toEqual({ a: 0, b: 0, c: 0 });
      expect(
        await q(
          `SELECT status, staff_id, assigned_by FROM workforce_assignments WHERE id = ?::uuid`,
          [A.assignmentId],
        ),
      ).toEqual({ status: "released", staff_id: null, assigned_by: managerA });
      // The future shift left with nobody goes back to open; the past one keeps its status.
      expect(
        await q(`SELECT status FROM workforce_shifts WHERE id = ?::uuid`, [A.shiftId]),
      ).toEqual({ status: "open" });
      expect(
        await q(`SELECT status FROM workforce_shifts WHERE id = ?::uuid`, [A.pastShiftId]),
      ).toEqual({ status: "assigned" });
      expect(
        await q(
          `SELECT state, from_staff_id, to_staff_id, reason FROM workforce_swaps WHERE id = ?::uuid`,
          [A.swapId],
        ),
      ).toEqual({ state: "cancelled", from_staff_id: null, to_staff_id: colleague, reason: null });
      expect(
        await q(`SELECT state, staff_id, note FROM workforce_leave_requests WHERE id = ?::uuid`, [
          A.leaveId,
        ]),
      ).toEqual({ state: "cancelled", staff_id: null, note: null });
      expect(
        await q(
          `SELECT state, staff_id, note, decided_by FROM workforce_leave_requests WHERE id = ?::uuid`,
          [A.oldLeaveId],
        ),
      ).toEqual({ state: "approved", staff_id: null, note: null, decided_by: managerA });
      // The hours record keeps its shape: instant, kind, method, flags and shift stay.
      const clock = await em.execute<Record<string, unknown>[]>(
        `SELECT kind, method, shift_id, flags, staff_id, at_venue, distance_m, phone_seen_at, reason, entered_by
           FROM workforce_clock_events ORDER BY kind`,
      );
      expect(clock).toEqual([
        {
          kind: "in",
          method: "own_phone",
          shift_id: A.pastShiftId,
          flags: ["offline"],
          staff_id: null,
          at_venue: null,
          distance_m: null,
          phone_seen_at: null,
          reason: null,
          entered_by: null,
        },
        {
          kind: "out",
          method: "manager",
          shift_id: A.pastShiftId,
          flags: ["manual"],
          staff_id: null,
          at_venue: null,
          distance_m: null,
          phone_seen_at: null,
          reason: null,
          entered_by: managerA,
        },
      ]);
      // Duty tasks: the personal to-do is gone; the open shift task is withdrawn; names and ticks cleared.
      expect(
        await q(`SELECT count(*)::int AS n FROM workforce_tasks WHERE id = ?::uuid`, [A.taskId]),
      ).toEqual({ n: 0 });
      expect(
        await q(`SELECT state, staff_id, created_by FROM workforce_tasks WHERE id = ?::uuid`, [
          A.shiftTaskId,
        ]),
      ).toEqual({ state: "cancelled", staff_id: null, created_by: managerA });
      const doneTask = await q<Record<string, unknown>>(
        `SELECT state, staff_id, done_by, done_at IS NOT NULL AS ticked FROM workforce_tasks WHERE id = ?::uuid`,
        [A.doneTaskId],
      );
      expect(doneTask).toEqual({ state: "done", staff_id: null, done_by: null, ticked: true });
      // Handovers: the person's own is deleted; on the one they received, their links go.
      expect(
        await q(`SELECT count(*)::int AS n FROM workforce_handovers WHERE id = ?::uuid`, [
          A.handoverId,
        ]),
      ).toEqual({ n: 0 });
      expect(
        await q(
          `SELECT from_staff_id, to_staff_id, to_next_shift, read_by, note FROM workforce_handovers WHERE id = ?::uuid`,
          [A.receivedHandoverId],
        ),
      ).toEqual({
        from_staff_id: colleague,
        to_staff_id: null,
        // Never re-addressed to the venue's next shift by the erasure.
        to_next_shift: false,
        read_by: null,
        note: "Net torn on the east side",
      });
    });
  });

  it("as the manager: only the manager links go; the staff member's own records stay", async () => {
    const counts = await countsIn(orm, B.tenantId);
    expect(counts.workforce_availability).toBe(1);
    expect(counts.workforce_leave_balances).toBe(1);
    // The status row is about the staff member, not the manager: it stays.
    expect(counts.workforce_staff_status).toBe(1);
    await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
      const [a] = await em.execute(
        `SELECT status, staff_id, assigned_by FROM workforce_assignments WHERE id = ?::uuid`,
        [B.assignmentId],
      );
      expect(a).toEqual({ status: "assigned", staff_id: otherStaff, assigned_by: null });
      const [bal] = await em.execute(`SELECT staff_id, set_by FROM workforce_leave_balances`);
      expect(bal).toEqual({ staff_id: otherStaff, set_by: null });
      const [leave] = await em.execute(
        `SELECT staff_id, note, decided_by FROM workforce_leave_requests WHERE id = ?::uuid`,
        [B.oldLeaveId],
      );
      expect(leave).toEqual({ staff_id: otherStaff, note: "Holiday", decided_by: null });
      const [manual] = await em.execute(
        `SELECT staff_id, reason, entered_by FROM workforce_clock_events WHERE id = ?::uuid`,
        [B.manualClockId],
      );
      expect(manual).toEqual({
        staff_id: otherStaff,
        reason: "Forgot to clock out at the gate",
        entered_by: null,
      });
      const [swap] = await em.execute(`SELECT state FROM workforce_swaps WHERE id = ?::uuid`, [
        B.swapId,
      ]);
      expect(swap).toEqual({ state: "asked" });
      // The tasks the erased manager created stay (created_by is kept, as on shifts).
      const [tasks] = await em.execute(
        `SELECT count(*)::int AS n FROM workforce_tasks WHERE staff_id = ?::uuid OR done_by = ?::uuid`,
        [otherStaff, otherStaff],
      );
      expect(tasks).toEqual({ n: 3 });
      const [handovers] = await em.execute(`SELECT count(*)::int AS n FROM workforce_handovers`);
      expect(handovers).toEqual({ n: 2 });
    });
  });

  it("a redelivery changes nothing and publishes nothing", async () => {
    const before = published.length;
    expect(await onAccountErased(accountMsg(erased))).toEqual({ tenants: 0, rows: 0 });
    expect(published.length).toBe(before);
    const again = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      eraseMemberIn(em, erased),
    );
    expect(totalOf(again)).toBe(0);
  });

  it("a person with no workforce rows reaches no academy; an unknown version is ignored", async () => {
    expect(await onAccountErased(accountMsg(userUuid()))).toEqual({ tenants: 0, rows: 0 });
    const msg = { ...accountMsg(erased), version: 2 } as unknown as Parameters<
      typeof onAccountErased
    >[0];
    expect(await onAccountErased(msg)).toEqual({ tenants: 0, rows: 0 });
  });

  it("the erasure runs inside one academy: a call under A never touches B", async () => {
    const someone = userUuid();
    const c = await seedAcademy(orm, {
      staff: someone,
      manager: userUuid(),
      colleague: userUuid(),
    });
    const d = await seedAcademy(orm, {
      staff: someone,
      manager: userUuid(),
      colleague: userUuid(),
    });
    const dBefore = await countsIn(orm, d.tenantId);
    const done = await withTenant(orm, { tenantID: c.tenantId }, (em) =>
      eraseMemberIn(em, someone),
    );
    expect(done.availabilityDeleted).toBe(1);
    expect(await countsIn(orm, d.tenantId)).toEqual(dBefore);
  });
});
