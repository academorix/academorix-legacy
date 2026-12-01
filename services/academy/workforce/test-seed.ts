import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";

/*
 * Raw rows for the foundation tests (migrations, isolation, erasure): one of everything workforce
 * keeps, written straight under the academy's RLS context so the tests need no other service.
 * Test-only; never imported by an endpoint.
 */

/** Every workforce table, children before parents (the order a count or a cleanup reads them). */
export const WORKFORCE_TABLES = [
  "workforce_presence_proofs",
  "workforce_presence_challenges",
  "workforce_devices",
  "workforce_tasks",
  "workforce_task_templates",
  "workforce_handovers",
  "workforce_staff_status",
  "workforce_clock_events",
  "workforce_swaps",
  "workforce_assignments",
  "workforce_availability",
  "workforce_leave_requests",
  "workforce_leave_balances",
  "workforce_shifts",
  "workforce_shift_template_slots",
  "workforce_shift_templates",
] as const;

export interface SeededAcademy {
  /** The academy's public id (`ten_…`). */
  tenantId: string;
  /** The row ids written, by table. */
  shiftId: string;
  pastShiftId: string;
  assignmentId: string;
  swapId: string;
  availabilityId: string;
  leaveId: string;
  oldLeaveId: string;
  balanceId: string;
  clockId: string;
  manualClockId: string;
  /** A duty task given to `staff` with no shift (open). */
  taskId: string;
  /** A duty task on the future shift naming `staff` (open). */
  shiftTaskId: string;
  /** A duty task on the past shift for whoever was on it, ticked by `staff`. */
  doneTaskId: string;
  /** A shift template for the venue, made by `manager` (ACA-1340). */
  templateId: string;
  /** Its one slot (Saturday morning, a coach). */
  templateSlotId: string;
  /** An opening checklist template for the venue, made by `manager` (ACA-937). */
  taskTemplateId: string;
  /** Its first line, applied to the future shift for whoever is on it (open). */
  checklistTaskId: string;
  /** The staff member's handover of the past shift to the colleague (read by them). */
  handoverId: string;
  /** The colleague's handover to the staff member (no shift, read by the staff member). */
  receivedHandoverId: string;
  statusId: string;
}

/**
 * One academy's rows about `staff` (a user uuid), managed by `manager` (a user uuid), with
 * `colleague` (a user uuid) named in the swap: a future assigned shift, a past one, a live swap,
 * a weekly availability window, a waiting and an approved leave request, a balance, an own-phone
 * clock-in with a place result, a manager-entered clock-out with a reason, three duty tasks (one
 * given to the person, one on the future shift naming them, one on the past shift they ticked),
 * a shift template with one slot for the venue, an opening checklist template with its first line
 * applied to the future shift, two handovers (the staff member's of the past shift to the
 * colleague, and the colleague's to the staff member) and a live staff status (a session word that
 * clears in an hour, with the automatic choice on).
 */
export async function seedAcademy(
  orm: MikroORM,
  people: { staff: string; manager: string; colleague: string },
  tenantId = newPublicId("tenant"),
): Promise<SeededAcademy> {
  const t = fromPublicId("tenant", tenantId);
  const { staff, manager, colleague } = people;
  const ids = {
    shiftId: randomUUID(),
    pastShiftId: randomUUID(),
    assignmentId: randomUUID(),
    swapId: randomUUID(),
    availabilityId: randomUUID(),
    leaveId: randomUUID(),
    oldLeaveId: randomUUID(),
    balanceId: randomUUID(),
    clockId: randomUUID(),
    manualClockId: randomUUID(),
    taskId: randomUUID(),
    shiftTaskId: randomUUID(),
    doneTaskId: randomUUID(),
    templateId: randomUUID(),
    templateSlotId: randomUUID(),
    taskTemplateId: randomUUID(),
    checklistTaskId: randomUUID(),
    handoverId: randomUUID(),
    receivedHandoverId: randomUUID(),
    statusId: randomUUID(),
  };
  const venue = randomUUID();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO workforce_shifts (id, tenant_id, venue_id, role, starts_at, ends_at, status, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'Coach', now() + interval '1 day', now() + interval '1 day 2 hours', 'assigned', ?::uuid, now(), now()),
              (?::uuid, ?::uuid, ?::uuid, 'Coach', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', 'assigned', ?::uuid, now(), now())`,
      [ids.shiftId, t, venue, manager, ids.pastShiftId, t, venue, manager],
    );
    await em.execute(
      `INSERT INTO workforce_assignments (id, tenant_id, shift_id, staff_id, status, assigned_by, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'assigned', ?::uuid, now())`,
      [ids.assignmentId, t, ids.shiftId, staff, manager],
    );
    await em.execute(
      `INSERT INTO workforce_swaps (id, tenant_id, shift_id, from_staff_id, to_staff_id, kind, state, reason, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, 'swap', 'asked', 'A family wedding', now(), now())`,
      [ids.swapId, t, ids.shiftId, staff, colleague],
    );
    await em.execute(
      `INSERT INTO workforce_availability (id, tenant_id, staff_id, kind, weekday, from_minute, to_minute, available, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'weekly', 1, 540, 1020, true, now(), now())`,
      [ids.availabilityId, t, staff],
    );
    await em.execute(
      `INSERT INTO workforce_leave_requests (id, tenant_id, staff_id, kind, from_date, to_date, days, note, state, decided_by, decided_at, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'sick', current_date + 10, current_date + 11, 2, 'Back pain', 'requested', NULL, NULL, now(), now()),
              (?::uuid, ?::uuid, ?::uuid, 'annual', current_date - 30, current_date - 28, 3, 'Holiday', 'approved', ?::uuid, now(), now(), now())`,
      [ids.leaveId, t, staff, ids.oldLeaveId, t, staff, manager],
    );
    await em.execute(
      `INSERT INTO workforce_leave_balances (id, tenant_id, staff_id, year, kind, entitled_days, set_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 2026, 'annual', 22, ?::uuid, now(), now())`,
      [ids.balanceId, t, staff, manager],
    );
    await em.execute(
      `INSERT INTO workforce_clock_events (id, tenant_id, staff_id, shift_id, kind, method, at, phone_seen_at, recorded_offline, at_venue, distance_m, flags, reason, entered_by, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'in', 'own_phone', now() - interval '2 days', now() - interval '2 days', true, true, 40, '{offline}', NULL, NULL, now()),
              (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'out', 'manager', now() - interval '2 days' + interval '2 hours', NULL, false, NULL, NULL, '{manual}', 'Forgot to clock out at the gate', ?::uuid, now())`,
      [
        ids.clockId,
        t,
        staff,
        ids.pastShiftId,
        ids.manualClockId,
        t,
        staff,
        ids.pastShiftId,
        manager,
      ],
    );
    await em.execute(
      `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, done_by, done_at, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, NULL, ?::uuid, 'Renew first aid', current_date + 3, 'open', NULL, NULL, ?::uuid, now(), now()),
              (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'Set out the cones', current_date + 1, 'open', NULL, NULL, ?::uuid, now(), now()),
              (?::uuid, ?::uuid, ?::uuid, NULL, 'Lock the gate', current_date - 2, 'done', ?::uuid, now() - interval '2 days', ?::uuid, now(), now())`,
      [
        ids.taskId,
        t,
        staff,
        manager,
        ids.shiftTaskId,
        t,
        ids.shiftId,
        staff,
        manager,
        ids.doneTaskId,
        t,
        ids.pastShiftId,
        staff,
        manager,
      ],
    );
    await em.execute(
      `INSERT INTO workforce_shift_templates (id, tenant_id, name, venue_id, note, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'A normal Saturday', ?::uuid, NULL, ?::uuid, now(), now())`,
      [ids.templateId, t, venue, manager],
    );
    await em.execute(
      `INSERT INTO workforce_shift_template_slots (id, tenant_id, template_id, weekday, start_minute, end_minute, role, required_staff, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 6, 540, 720, 'Coach', 1, now())`,
      [ids.templateSlotId, t, ids.templateId],
    );
    await em.execute(
      `INSERT INTO workforce_task_templates (id, tenant_id, name, kind, venue_id, items, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'Opening', 'opening', ?::uuid, ARRAY['Unlock the gate', 'Check the first-aid kit'], ?::uuid, now(), now())`,
      [ids.taskTemplateId, t, venue, manager],
    );
    await em.execute(
      `INSERT INTO workforce_tasks (id, tenant_id, shift_id, staff_id, title, due_on, state, template_id, checklist, position, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, NULL, 'Unlock the gate', current_date + 1, 'open', ?::uuid, 'opening', 0, ?::uuid, now(), now())`,
      [ids.checklistTaskId, t, ids.shiftId, ids.taskTemplateId, manager],
    );
    await em.execute(
      `INSERT INTO workforce_handovers (id, tenant_id, shift_id, venue_id, from_staff_id, to_staff_id, clock_event_id,
                                        keys_returned, pickups_done, issue_reported, equipment_back, note,
                                        created_at, expires_at, read_at, read_by)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, true, true, false, true,
               'Keys with the front desk', now() - interval '2 days', now() + interval '88 days',
               now() - interval '2 days', ?::uuid),
              (?::uuid, ?::uuid, NULL, ?::uuid, ?::uuid, ?::uuid, NULL, true, false, true, true,
               'Net torn on the east side', now() - interval '1 day', now() + interval '89 days',
               now() - interval '1 day', ?::uuid)`,
      [
        ids.handoverId,
        t,
        ids.pastShiftId,
        venue,
        staff,
        colleague,
        ids.manualClockId,
        colleague,
        ids.receivedHandoverId,
        t,
        venue,
        colleague,
        staff,
        staff,
      ],
    );
    await em.execute(
      `INSERT INTO workforce_staff_status (id, tenant_id, staff_id, word, set_at, clears_at, auto_from_schedule, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'in_a_session', now(), now() + interval '1 hour', true, now(), now())`,
      [ids.statusId, t, staff],
    );
  });
  return { tenantId, ...ids };
}

/** Row counts per workforce table, read under the academy's own RLS context. */
export async function countsIn(orm: MikroORM, tenantId: string): Promise<Record<string, number>> {
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const out: Record<string, number> = {};
    for (const table of WORKFORCE_TABLES) {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
      out[table] = r?.n ?? 0;
    }
    return out;
  });
}

/** A fresh user uuid (the stored form of a `usr_…` id). */
export const userUuid = (): string => fromPublicId("user", newPublicId("user"));
