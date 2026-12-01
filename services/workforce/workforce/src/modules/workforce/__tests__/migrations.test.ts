import { randomUUID } from "node:crypto";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";
import { seedAcademy, userUuid, WORKFORCE_TABLES } from "../services/test-seed.service";

/*
 * ACA-1965, the workforce migrations: every table is tenant-owned (RLS ENABLE + FORCE with the
 * tenant policy, no global table), the entities match the SQL, the closed word lists and the
 * "one live row" rules hold in the database itself, and the erasure lookup returns tenant ids
 * only.
 */

let orm: MikroORM;
beforeAll(async () => {
  orm = await getOrm();
});

/** The error a statement raises, or "ok". */
const refusal = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

describe("workforce migrations", () => {
  it("every table is tenant-owned: RLS enabled + forced with a tenant policy, none global", async () => {
    const s = await rlsState(orm);
    expect([...s.values()].map((t) => t.table).sort()).toEqual([...WORKFORCE_TABLES].sort());
    for (const [t, st] of s)
      expect(st, t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(orm)).toBe("");
  });

  describe("constraints", () => {
    const tenantId = newPublicId("tenant");
    const t = fromPublicId("tenant", tenantId);
    const staff = userUuid();
    const manager = userUuid();
    let shiftId = "";

    beforeAll(async () => {
      shiftId = (await seedAcademy(orm, { staff, manager, colleague: userUuid() }, tenantId))
        .shiftId;
    });

    const inA = (sql: string, params: unknown[]) =>
      withTenant(orm, { tenantID: tenantId }, (em) => em.execute(sql, params));

    it("a shift ends after it starts and keeps a known status", async () => {
      const insert = (window: string, status: string) =>
        inA(
          `INSERT INTO workforce_shifts (id, tenant_id, venue_id, role, starts_at, ends_at, status, created_by, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'Coach', now(), ${window}, ?, ?::uuid, now(), now())`,
          [randomUUID(), t, randomUUID(), status, manager],
        );
      expect(await refusal(insert("now()", "open"))).toMatch(/workforce_shifts_window_chk/);
      expect(await refusal(insert("now() + interval '1 hour'", "paused"))).toMatch(
        /workforce_shifts_status_chk/,
      );
      expect(await refusal(insert("now() + interval '1 hour'", "open"))).toBe("ok");
    });

    it("one live assignment per staff member per shift; a released one does not count", async () => {
      const assign = (status: string) =>
        inA(
          `INSERT INTO workforce_assignments (id, tenant_id, shift_id, staff_id, status, created_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, now())`,
          [randomUUID(), t, shiftId, staff, status],
        );
      expect(await refusal(assign("confirmed"))).toMatch(/workforce_assignments_live_uq/);
      expect(await refusal(assign("released"))).toBe("ok");
      expect(await refusal(assign("gone"))).toMatch(/workforce_assignments_status_chk/);
    });

    it("one live swap per shift and kind; a closed one does not count", async () => {
      const ask = (kind: string, state: string) =>
        inA(
          `INSERT INTO workforce_swaps (id, tenant_id, shift_id, from_staff_id, kind, state, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?, now(), now())`,
          [randomUUID(), t, shiftId, staff, kind, state],
        );
      expect(await refusal(ask("swap", "accepted"))).toMatch(/workforce_swaps_live_uq/);
      expect(await refusal(ask("swap", "declined"))).toBe("ok");
      expect(await refusal(ask("cover", "asked"))).toBe("ok");
      expect(await refusal(ask("trade", "asked"))).toMatch(/workforce_swaps_kind_chk/);
      expect(await refusal(ask("swap", "pending"))).toMatch(/workforce_swaps_state_chk/);
    });

    it("an availability window is weekly (a weekday) or dated (a date), inside the day", async () => {
      const window = (
        kind: string,
        weekday: number | null,
        onDate: string | null,
        from: number,
        to: number,
      ) =>
        inA(
          `INSERT INTO workforce_availability (id, tenant_id, staff_id, kind, weekday, on_date, from_minute, to_minute, available, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?::date, ?, ?, true, now(), now())`,
          [randomUUID(), t, staff, kind, weekday, onDate, from, to],
        );
      expect(await refusal(window("weekly", null, "2026-12-01", 540, 600))).toMatch(
        /workforce_availability_shape_chk/,
      );
      expect(await refusal(window("date", 2, null, 540, 600))).toMatch(
        /workforce_availability_shape_chk/,
      );
      expect(await refusal(window("weekly", 7, null, 540, 600))).toMatch(
        /workforce_availability_weekday_chk/,
      );
      expect(await refusal(window("weekly", 2, null, 600, 600))).toMatch(
        /workforce_availability_minutes_chk/,
      );
      expect(await refusal(window("weekly", 2, null, 0, 1441))).toMatch(
        /workforce_availability_minutes_chk/,
      );
      expect(await refusal(window("date", null, "2026-12-01", 0, 1440))).toBe("ok");
    });

    it("leave has a known kind, an end on or after its start and at least a day", async () => {
      const leave = (kind: string, from: string, to: string, days: number) =>
        inA(
          `INSERT INTO workforce_leave_requests (id, tenant_id, staff_id, kind, from_date, to_date, days, state, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::date, ?::date, ?, 'requested', now(), now())`,
          [randomUUID(), t, staff, kind, from, to, days],
        );
      expect(await refusal(leave("sabbatical", "2026-12-01", "2026-12-01", 1))).toMatch(
        /workforce_leave_kind_chk/,
      );
      expect(await refusal(leave("annual", "2026-12-02", "2026-12-01", 1))).toMatch(
        /workforce_leave_dates_chk/,
      );
      expect(await refusal(leave("annual", "2026-12-01", "2026-12-01", 0))).toMatch(
        /workforce_leave_days_chk/,
      );
    });

    it("one balance per staff member, year and kind, never negative", async () => {
      const balance = (days: number) =>
        inA(
          `INSERT INTO workforce_leave_balances (id, tenant_id, staff_id, year, kind, entitled_days, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 2026, 'annual', ?, now(), now())`,
          [randomUUID(), t, staff, days],
        );
      expect(await refusal(balance(10))).toMatch(/workforce_leave_balances_uq/);
      expect(await refusal(balance(-1))).toMatch(/workforce_leave_balances_days_chk/);
    });

    it("a clock event has a known kind and method and never a negative distance", async () => {
      const clock = (kind: string, method: string, distance: number | null) =>
        inA(
          `INSERT INTO workforce_clock_events (id, tenant_id, staff_id, kind, method, at, distance_m, created_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, now(), ?, now())`,
          [randomUUID(), t, staff, kind, method, distance],
        );
      expect(await refusal(clock("break", "own_phone", null))).toMatch(/workforce_clock_kind_chk/);
      expect(await refusal(clock("in", "badge", null))).toMatch(/workforce_clock_method_chk/);
      expect(await refusal(clock("in", "own_phone", -1))).toMatch(/workforce_clock_distance_chk/);
    });

    it("a duty task has a shift or a person, a known state, a one-to-120 title and done_at exactly when done", async () => {
      const task = (
        shift: string | null,
        who: string | null,
        title: string,
        state: string,
        doneAt: string,
      ) =>
        inA(
          `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, done_at, created_by, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, current_date, ?, ${doneAt}, ?::uuid, now(), now())`,
          [randomUUID(), t, shift, who, title, state, manager],
        );
      expect(await refusal(task(null, null, "Open the store", "open", "NULL"))).toMatch(
        /workforce_tasks_target_chk/,
      );
      expect(await refusal(task(shiftId, null, "Open the store", "paused", "NULL"))).toMatch(
        /workforce_tasks_state_chk/,
      );
      expect(await refusal(task(shiftId, null, "", "open", "NULL"))).toMatch(
        /workforce_tasks_title_chk/,
      );
      expect(await refusal(task(shiftId, null, "x".repeat(121), "open", "NULL"))).toMatch(
        /workforce_tasks_title_chk/,
      );
      expect(await refusal(task(shiftId, null, "Open the store", "done", "NULL"))).toMatch(
        /workforce_tasks_done_chk/,
      );
      expect(await refusal(task(shiftId, null, "Open the store", "open", "now()"))).toMatch(
        /workforce_tasks_done_chk/,
      );
      expect(await refusal(task(null, staff, "Renew first aid", "done", "now()"))).toBe("ok");
    });

    it("a task template has a known kind, a venue on a checklist, 1 to 30 lines and a 1-to-80 name (ACA-937)", async () => {
      const template = (name: string, kind: string, venue: string | null, items: string) =>
        inA(
          `INSERT INTO workforce_task_templates (id, tenant_id, name, kind, venue_id, items, created_by, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?, ?, ?::uuid, ${items}, ?::uuid, now(), now())`,
          [randomUUID(), t, name, kind, venue, manager],
        );
      const venue = randomUUID();
      expect(await refusal(template("Opening", "lunch", venue, "ARRAY['Unlock']"))).toMatch(
        /workforce_task_templates_kind_chk/,
      );
      expect(await refusal(template("Opening", "opening", null, "ARRAY['Unlock']"))).toMatch(
        /workforce_task_templates_venue_chk/,
      );
      expect(await refusal(template("Opening", "opening", venue, "ARRAY[]::text[]"))).toMatch(
        /workforce_task_templates_items_chk/,
      );
      expect(await refusal(template("", "tasks", null, "ARRAY['Unlock']"))).toMatch(
        /workforce_task_templates_name_chk/,
      );
      expect(await refusal(template("Weekly", "tasks", null, "ARRAY['Count the bibs']"))).toBe(
        "ok",
      );
    });

    it("a template line is on a shift once while live; a checklist line names its template (ACA-937)", async () => {
      const templateId = randomUUID();
      const line = (
        position: number | null,
        checklist: string | null,
        state = "open",
        tpl = templateId,
      ) =>
        inA(
          `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, done_at, template_id, checklist, position, created_by, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, NULL, 'Unlock', current_date, ?, NULL, ?::uuid, ?, ?, ?::uuid, now(), now())`,
          [randomUUID(), t, shiftId, state, tpl, checklist, position, manager],
        );
      expect(await refusal(line(0, "opening"))).toBe("ok");
      expect(await refusal(line(0, "opening"))).toMatch(/workforce_tasks_template_once_uq/);
      expect(await refusal(line(0, "opening", "cancelled"))).toBe("ok");
      expect(await refusal(line(1, "lunch"))).toMatch(/workforce_tasks_checklist_chk/);
      expect(await refusal(line(null, "opening"))).toMatch(/workforce_tasks_template_chk/);
      expect(await refusal(line(null, "opening", "open", null as never))).toMatch(
        /workforce_tasks_template_chk/,
      );
    });

    it("a handover: one per shift and person, a short note, not to its author, read with a time, to the next shift only with nobody named", async () => {
      const hand = (
        from: string,
        to: string | null,
        note: string | null,
        readBy: string | null = null,
        readAt = "NULL",
      ) =>
        inA(
          `INSERT INTO workforce_handovers (id, tenant_id, shift_id, from_staff_id, to_staff_id, keys_returned, pickups_done, issue_reported, equipment_back, note, created_at, expires_at, read_at, read_by)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, true, true, false, true, ?, now(), now() + interval '90 days', ${readAt}, ?::uuid)`,
          [randomUUID(), t, shiftId, from, to, note, readBy],
        );
      const author = userUuid();
      expect(await refusal(hand(author, null, "Keys with the desk"))).toBe("ok");
      expect(await refusal(hand(author, null, "Again"))).toMatch(
        /workforce_handovers_one_per_shift_uq/,
      );
      expect(await refusal(hand(userUuid(), null, "x".repeat(1001)))).toMatch(
        /workforce_handover_note_chk/,
      );
      expect(await refusal(hand(userUuid(), null, ""))).toMatch(/workforce_handover_note_chk/);
      const self = userUuid();
      expect(await refusal(hand(self, self, null))).toMatch(/workforce_handover_self_chk/);
      expect(await refusal(hand(userUuid(), null, null, userUuid()))).toMatch(
        /workforce_handover_read_chk/,
      );
      expect(await refusal(hand(userUuid(), null, null, userUuid(), "now()"))).toBe("ok");
      // To the next shift only with no recipient; a row written without it is not (fail closed).
      const toNext = (to: string | null) =>
        inA(
          `INSERT INTO workforce_handovers (id, tenant_id, from_staff_id, to_staff_id, to_next_shift, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, true, true, true, true, true, now(), now() + interval '90 days')`,
          [randomUUID(), t, userUuid(), to],
        );
      expect(await refusal(toNext(userUuid()))).toMatch(/workforce_handover_next_shift_chk/);
      expect(await refusal(toNext(null))).toBe("ok");
      const plain = randomUUID();
      await inA(
        `INSERT INTO workforce_handovers (id, tenant_id, from_staff_id, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, true, true, true, true, now(), now() + interval '90 days')`,
        [plain, t, userUuid()],
      );
      const [row] = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ to_next_shift: boolean }[]>(
          `SELECT to_next_shift FROM workforce_handovers WHERE id = ?::uuid`,
          [plain],
        ),
      );
      expect(row).toEqual({ to_next_shift: false });
    });

    it("a staff status is one of four words, set with both its instants and clearing after it was set", async () => {
      const status = (word: string | null, setAt: string | null, clearsAt: string | null) =>
        inA(
          `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, word, set_at, clears_at, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::timestamptz, ?::timestamptz, now(), now())`,
          [randomUUID(), t, userUuid(), word, setAt, clearsAt],
        );
      expect(
        await refusal(status("on_the_venue", "2026-12-01T10:00Z", "2026-12-01T11:00Z")),
      ).toMatch(/workforce_staff_status_word_chk/);
      expect(await refusal(status("in_a_session", "2026-12-01T10:00Z", null))).toMatch(
        /workforce_staff_status_shape_chk/,
      );
      expect(await refusal(status(null, "2026-12-01T10:00Z", "2026-12-01T11:00Z"))).toMatch(
        /workforce_staff_status_shape_chk/,
      );
      expect(
        await refusal(status("in_a_session", "2026-12-01T11:00Z", "2026-12-01T11:00Z")),
      ).toMatch(/workforce_staff_status_shape_chk/);
      expect(await refusal(status("in_a_session", "2026-12-01T10:00Z", "2026-12-01T11:00Z"))).toBe(
        "ok",
      );
      // No word is allowed (a row that only holds the automatic choice).
      expect(await refusal(status(null, null, null))).toBe("ok");
    });

    it("one status row per staff member and academy", async () => {
      const again = () =>
        inA(
          `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, now(), now())`,
          [randomUUID(), t, staff],
        );
      expect(await refusal(again())).toMatch(/workforce_staff_status_uq/);
    });

    it("deleting a shift takes its assignments and swaps and keeps its clock events unlinked", async () => {
      // A staff member of its own: the beforeAll above already seeded staff, and the second seed
      // would repeat the 2026 annual balance (workforce_leave_balances_uq).
      const own = await seedAcademy(
        orm,
        { staff: userUuid(), manager, colleague: userUuid() },
        tenantId,
      );
      await inA(`DELETE FROM workforce_shifts WHERE id = ?::uuid`, [own.pastShiftId]);
      const [left] = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ shift_id: string | null }[]>(
          `SELECT shift_id FROM workforce_clock_events WHERE id = ?::uuid`,
          [own.clockId],
        ),
      );
      expect(left).toEqual({ shift_id: null });
      await inA(`DELETE FROM workforce_shifts WHERE id = ?::uuid`, [own.shiftId]);
      const [gone] = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ a: number; s: number }[]>(
          `SELECT (SELECT count(*)::int FROM workforce_assignments WHERE id = ?::uuid) AS a,
                  (SELECT count(*)::int FROM workforce_swaps WHERE id = ?::uuid) AS s`,
          [own.assignmentId, own.swapId],
        ),
      );
      expect(gone).toEqual({ a: 0, s: 0 });
    });
  });

  describe("workforce_handover_tenants_due (the 90-day purge lookup)", () => {
    it("names only academies with a handover past its date, tenant ids only, and turns the bypass off", async () => {
      const due = await seedAcademy(orm, {
        staff: userUuid(),
        manager: userUuid(),
        colleague: userUuid(),
      });
      await seedAcademy(orm, { staff: userUuid(), manager: userUuid(), colleague: userUuid() });
      await withTenant(orm, { tenantID: due.tenantId }, (em) =>
        em.execute(
          `UPDATE workforce_handovers SET created_at = now() - interval '91 days', expires_at = now() - interval '1 day' WHERE id = ?::uuid`,
          [due.handoverId],
        ),
      );
      const r = await withGlobal(orm, async (em) => {
        const rows = await em.execute<Record<string, string>[]>(
          `SELECT workforce_handover_tenants_due(now())`,
        );
        const [after] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM workforce_handovers`,
        );
        return { rows, after };
      });
      expect(r.rows.every((x) => Object.keys(x).length === 1)).toBe(true);
      expect(r.rows.map((x) => x.workforce_handover_tenants_due)).toContain(
        fromPublicId("tenant", due.tenantId),
      );
      expect(r.after).toEqual({ n: 0 });
    });
  });

  describe("workforce_status_expired_tenants (the status sweep lookup)", () => {
    it("names the academies that hold a word past its end or an empty row, tenant ids only", async () => {
      const a = newPublicId("tenant");
      const b = newPublicId("tenant");
      const c = newPublicId("tenant");
      // `clears` is a SQL expression of this test's own (never input): null = a row with no word.
      const put = (tenantId: string, word: string | null, clears: string | null, auto: boolean) =>
        withTenant(orm, { tenantID: tenantId }, (em) =>
          em.execute(
            `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, word, set_at, clears_at, auto_from_schedule, created_at, updated_at)
             VALUES (?::uuid, ?::uuid, ?::uuid, ?, ${clears ? "now() - interval '3 hours'" : "NULL"}, ${clears ?? "NULL"}, ?, now(), now())`,
            [randomUUID(), fromPublicId("tenant", tenantId), userUuid(), word, auto],
          ),
        );
      await put(a, "in_a_session", "now() - interval '1 hour'", false);
      await put(b, "in_a_session", "now() + interval '1 hour'", true);
      await put(c, null, null, false);
      const rows = await withGlobal(orm, (em) =>
        em.execute<Record<string, string>[]>(
          `SELECT workforce_status_expired_tenants(now() + interval '1 second')`,
        ),
      );
      const names = rows.map((r) => r.workforce_status_expired_tenants);
      expect(rows.every((r) => Object.keys(r).length === 1)).toBe(true);
      expect(names).toContain(fromPublicId("tenant", a));
      expect(names).toContain(fromPublicId("tenant", c));
      expect(names).not.toContain(fromPublicId("tenant", b));
    });
  });

  describe("workforce_tenants_of_user (member erasure lookup)", () => {
    it("names every academy that holds a row about the person, tenant ids only", async () => {
      const staff = userUuid();
      const manager = userUuid();
      const a = await seedAcademy(orm, { staff, manager, colleague: userUuid() });
      const b = await seedAcademy(orm, { staff, manager: userUuid(), colleague: userUuid() });
      const lookup = (u: string) =>
        withGlobal(orm, (em) =>
          em.execute<Record<string, string>[]>(`SELECT workforce_tenants_of_user(?::uuid)`, [u]),
        );

      const rows = await lookup(staff);
      expect(rows.every((r) => Object.keys(r).length === 1)).toBe(true);
      expect(rows.map((r) => r.workforce_tenants_of_user).sort()).toEqual(
        [fromPublicId("tenant", a.tenantId), fromPublicId("tenant", b.tenantId)].sort(),
      );
      // The manager of academy A only: links as a manager count too.
      expect((await lookup(manager)).map((r) => r.workforce_tenants_of_user)).toEqual([
        fromPublicId("tenant", a.tenantId),
      ]);
      expect(await lookup(userUuid())).toEqual([]);
    });

    /*
     * Migrations 7 and 9 redefine the function: the latest must keep every union of migrations 2,
     * 4, 6 and 7, or a member whose only rows in an academy are a duty task, a bound phone, a
     * presence record or a handover is never erased there. No seedAcademy here: it writes assignments, which would hide a dropped
     * union.
     */
    const lookupOf = (u: string) =>
      withGlobal(orm, (em) =>
        em.execute<Record<string, string>[]>(`SELECT workforce_tenants_of_user(?::uuid)`, [u]),
      ).then((rows) => rows.map((r) => r.workforce_tenants_of_user).sort());
    /** A fresh academy holding only the row `sql` writes (its first two params: id, tenant). */
    const academyWith = async (sql: string, params: unknown[]): Promise<string> => {
      const tenantId = newPublicId("tenant");
      const t = fromPublicId("tenant", tenantId);
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute(sql, [randomUUID(), t, ...params]),
      );
      return t;
    };

    it("names an academy where the person has only a duty task, a phone, a presence challenge or a proof", async () => {
      const person = userUuid();
      const manager = userUuid();
      const task = await academyWith(
        `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, done_by, done_at, created_by, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, NULL, ?::uuid, 'Renew first aid', current_date, 'done', ?::uuid, now(), ?::uuid, now(), now())`,
        [person, manager, userUuid()],
      );
      const device = await academyWith(
        `INSERT INTO workforce_devices (id, tenant_id, staff_id, label, platform, public_key, fingerprint, status, requested_at, decided_by, decided_at, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'Work phone', 'ios', 'cHVibGljLWtleQ', '0123456789abcdef', 'active', now(), ?::uuid, now(), now(), now())`,
        [person, manager],
      );
      const challenge = await academyWith(
        `INSERT INTO workforce_presence_challenges (id, tenant_id, staff_id, device_id, purpose, nonce, expires_at, created_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'clock_in', 'bm9uY2U', now() + interval '60 seconds', now())`,
        [person, randomUUID()],
      );
      const proof = await academyWith(
        `INSERT INTO workforce_presence_proofs (id, tenant_id, staff_id, method, verified, purpose, at, recorded_by, reason, created_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'manual', false, 'clock_in', now(), ?::uuid, 'Phone left at home today', now())`,
        [person, manager],
      );

      expect(await lookupOf(person)).toEqual([task, device, challenge, proof].sort());
      // The manager's links count too: the tick on the task, the phone decision, the manual entry.
      expect(await lookupOf(manager)).toEqual([task, device, proof].sort());
    });

    it("names an academy where the person has only a handover: written, received or read", async () => {
      const author = userUuid();
      const recipient = userUuid();
      const handover = await academyWith(
        `INSERT INTO workforce_handovers (id, tenant_id, from_staff_id, to_staff_id, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at, read_at, read_by)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, true, true, false, true, now(), now() + interval '90 days', now(), ?::uuid)`,
        [author, recipient, recipient],
      );
      const reader = userUuid();
      const readOnly = await academyWith(
        `INSERT INTO workforce_handovers (id, tenant_id, from_staff_id, to_next_shift, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at, read_at, read_by)
         VALUES (?::uuid, ?::uuid, ?::uuid, true, true, true, false, true, now(), now() + interval '90 days', now(), ?::uuid)`,
        [author, reader],
      );

      expect(await lookupOf(author)).toEqual([handover, readOnly].sort());
      expect(await lookupOf(recipient)).toEqual([handover]);
      expect(await lookupOf(reader)).toEqual([readOnly]);
    });

    it("names an academy where the person has only a staff status row (migration 9), keeping every earlier union", async () => {
      const person = userUuid();
      const status = await academyWith(
        `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, auto_from_schedule, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, true, now(), now())`,
        [person],
      );
      const task = await academyWith(
        `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, created_by, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, NULL, ?::uuid, 'Renew first aid', current_date, 'open', ?::uuid, now(), now())`,
        [person, userUuid()],
      );
      const handover = await academyWith(
        `INSERT INTO workforce_handovers (id, tenant_id, from_staff_id, to_next_shift, keys_returned, pickups_done, issue_reported, equipment_back, created_at, expires_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, true, true, true, false, true, now(), now() + interval '90 days')`,
        [person],
      );

      expect(await lookupOf(person)).toEqual([status, task, handover].sort());
    });

    it("turns the bypass off before it returns: the next statement sees no rows", async () => {
      const staff = userUuid();
      await seedAcademy(orm, { staff, manager: userUuid(), colleague: userUuid() });
      const after = await withGlobal(orm, async (em) => {
        await em.execute(`SELECT workforce_tenants_of_user(?::uuid)`, [staff]);
        const [r] = await em.execute<{ n: number; bypass: string | null }[]>(
          `SELECT (SELECT count(*)::int FROM workforce_shifts) AS n,
                  NULLIF(current_setting('app.bypass_rls', true), '') AS bypass`,
        );
        return r;
      });
      expect(after).toEqual({ n: 0, bypass: null });
    });
  });
});
