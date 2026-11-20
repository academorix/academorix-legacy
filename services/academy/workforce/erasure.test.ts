import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import {
  AssignmentRow,
  AvailabilityRow,
  ClockEventRow,
  LeaveBalanceRow,
  LeaveRequestRow,
  ShiftRow,
  SwapRow,
  TemplateRow,
  TemplateSlotRow,
} from "./entities";
import { onTenantErasure } from "./erasure";
import { onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";

// Every audit the account-erasure handler publishes is captured (no audit service needed).
const audits: { tenantID: string; input: Record<string, unknown> }[] = [];
vi.mock("./audit-publish", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  recordSystemAudit: vi.fn(async (tenantID: string, _label: string, input: unknown) => {
    audits.push({ tenantID, input: input as Record<string, unknown> });
  }),
}));

/*
 * workforce's erasures. Tenant erasure (`erasure.ts`): `requested` / `cancelled` delete nothing,
 * `due` deletes this academy's rows in every table and no other academy's, a redelivery is a
 * no-op. Account erasure (`member-erasure.ts`): the person's staff links are cleared in every
 * academy that holds records about them, the rows stay (history), other people's and other
 * academies' rows are untouched, a redelivery changes nothing.
 */

const MIN = 60_000;
const DAY = 1440;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const dateOffset = (days: number) =>
  new Date(Date.now() + days * DAY * MIN).toISOString().slice(0, 10);

const TABLES = [
  "workforce_shifts",
  "workforce_assignments",
  "workforce_swaps",
  "workforce_availability",
  "workforce_leave_requests",
  "workforce_leave_balances",
  "workforce_clock_events",
  "workforce_shift_templates",
  "workforce_shift_template_slots",
];

const user = () => newPublicId("user");

interface Seeded {
  s1: string;
  s2: string;
  asgnSubject: string;
  asgnOther: string;
  swapLive: string;
  swapDecided: string;
  availSubject: string;
  availOther: string;
  leaveSubject: string;
  leaveOther: string;
  balSubject: string;
  balOther: string;
  clockSubject: string;
  clockOther: string;
}

/**
 * One academy's records. `subject` is the person whose account is erased in some tests, `other` a
 * colleague, `manager` the one who assigned / decided / entered things (and, in the account test,
 * `subject` also acts as a manager on `other`'s records).
 */
async function seed(
  tenantId: string,
  p: { manager: string; subject: string; other: string; subjectManages: boolean },
): Promise<Seeded> {
  const s: Seeded = {
    s1: newPublicId("workforceShift"),
    s2: newPublicId("workforceShift"),
    asgnSubject: newPublicId("workforceAssignment"),
    asgnOther: newPublicId("workforceAssignment"),
    swapLive: newPublicId("workforceSwap"),
    swapDecided: newPublicId("workforceSwap"),
    availSubject: newPublicId("workforceAvailability"),
    availOther: newPublicId("workforceAvailability"),
    leaveSubject: newPublicId("workforceLeave"),
    leaveOther: newPublicId("workforceLeave"),
    balSubject: newPublicId("workforceLeaveBalance"),
    balOther: newPublicId("workforceLeaveBalance"),
    clockSubject: newPublicId("workforceClockEvent"),
    clockOther: newPublicId("workforceClockEvent"),
  };
  const boss = p.subjectManages ? p.subject : p.manager;
  const now = new Date();
  const venue = newPublicId("resource");
  const shift = (id: string, startsInMin: number) => {
    const starts = minutesFromNow(startsInMin);
    return {
      id: id as never,
      tenantId: tenantId as never,
      venueId: venue as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + 240 * MIN),
      status: "assigned",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: p.manager as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
      publishedAt: null,
      publishedBy: null,
      templateSlotId: null,
    };
  };
  const templateId = newPublicId("workforceTemplate");
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    em.create(ShiftRow, shift(s.s1, 2 * DAY));
    em.create(ShiftRow, shift(s.s2, 3 * DAY));
    em.create(TemplateRow, {
      id: templateId as never,
      tenantId: tenantId as never,
      name: "A normal Saturday",
      venueId: venue as never,
      note: null,
      archivedAt: null,
      createdBy: p.manager as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    // Parents first: the ids are scalar public-id columns, so the ORM does not order the inserts.
    await em.flush();
    em.create(TemplateSlotRow, {
      id: newPublicId("workforceTemplateSlot") as never,
      tenantId: tenantId as never,
      templateId: templateId as never,
      weekday: 6,
      startMinute: 540,
      endMinute: 780,
      role: "Coach",
      requiredStaff: 1,
      requiredCredential: null,
      offSite: false,
      remoteAllowed: false,
      createdAt: now,
    });
    em.create(AssignmentRow, {
      id: s.asgnSubject as never,
      tenantId: tenantId as never,
      shiftId: s.s1 as never,
      staffId: p.subject as never,
      status: "assigned",
      assignedBy: p.manager as never,
      createdAt: now,
    });
    em.create(AssignmentRow, {
      id: s.asgnOther as never,
      tenantId: tenantId as never,
      shiftId: s.s2 as never,
      staffId: p.other as never,
      status: "assigned",
      assignedBy: boss as never,
      createdAt: now,
    });
    // The subject asks Other to cover (live), and approved a request of Other's as a manager.
    em.create(SwapRow, {
      id: s.swapLive as never,
      tenantId: tenantId as never,
      shiftId: s.s1 as never,
      fromStaffId: p.subject as never,
      toStaffId: p.other as never,
      kind: "swap",
      offeredShiftId: null,
      state: "asked",
      reason: "Family matter",
      respondedBy: null,
      respondedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    em.create(SwapRow, {
      id: s.swapDecided as never,
      tenantId: tenantId as never,
      shiftId: s.s2 as never,
      fromStaffId: p.other as never,
      toStaffId: null,
      kind: "cover",
      offeredShiftId: null,
      state: "approved",
      reason: "Exam",
      respondedBy: boss as never,
      respondedAt: now,
      decidedBy: boss as never,
      decidedAt: now,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    for (const [id, who] of [
      [s.availSubject, p.subject],
      [s.availOther, p.other],
    ] as const)
      em.create(AvailabilityRow, {
        id: id as never,
        tenantId: tenantId as never,
        staffId: who as never,
        kind: "weekly",
        weekday: 1,
        onDate: null,
        fromMinute: 480,
        toMinute: 1020,
        available: true,
        note: "Mornings only",
        createdAt: now,
        updatedAt: now,
      });
    em.create(LeaveRequestRow, {
      id: s.leaveSubject as never,
      tenantId: tenantId as never,
      staffId: p.subject as never,
      kind: "sick",
      fromDate: dateOffset(10),
      toDate: dateOffset(11),
      days: 2,
      note: "Flu",
      state: "requested",
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    em.create(LeaveRequestRow, {
      id: s.leaveOther as never,
      tenantId: tenantId as never,
      staffId: p.other as never,
      kind: "annual",
      fromDate: dateOffset(20),
      toDate: dateOffset(22),
      days: 3,
      note: "Holiday",
      state: "approved",
      decidedBy: boss as never,
      decidedAt: now,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    const year = new Date().getUTCFullYear();
    em.create(LeaveBalanceRow, {
      id: s.balSubject as never,
      tenantId: tenantId as never,
      staffId: p.subject as never,
      year,
      kind: "annual",
      entitledDays: 25,
      setBy: p.manager as never,
      createdAt: now,
      updatedAt: now,
    });
    em.create(LeaveBalanceRow, {
      id: s.balOther as never,
      tenantId: tenantId as never,
      staffId: p.other as never,
      year,
      kind: "annual",
      entitledDays: 20,
      setBy: boss as never,
      createdAt: now,
      updatedAt: now,
    });
    em.create(ClockEventRow, {
      id: s.clockSubject as never,
      tenantId: tenantId as never,
      staffId: p.subject as never,
      shiftId: s.s1 as never,
      kind: "in",
      method: "own_phone",
      at: now,
      phoneSeenAt: now,
      recordedOffline: true,
      atVenue: true,
      distanceM: 35,
      flags: ["offline"],
      reason: "Phone was offline at the gate",
      enteredBy: null,
      proof: { station: "x" },
      createdAt: now,
    });
    em.create(ClockEventRow, {
      id: s.clockOther as never,
      tenantId: tenantId as never,
      staffId: p.other as never,
      shiftId: s.s2 as never,
      kind: "in",
      method: "manager",
      at: now,
      phoneSeenAt: null,
      recordedOffline: false,
      atVenue: null,
      distanceM: null,
      flags: ["manual"],
      reason: "Phone died on the way to the pitch",
      enteredBy: boss as never,
      proof: {},
      createdAt: now,
    });
    await em.flush();
  });
  return s;
}

/** Every row of every table the academy holds, as JSON, ordered (a before / after comparison). */
async function snapshot(tenantId: string): Promise<Record<string, unknown[]>> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES)
      out[t] = (
        await em.execute<{ j: unknown }[]>(`SELECT to_jsonb(x) AS j FROM ${t} x ORDER BY id`)
      ).map((r) => r.j);
    return out;
  });
}

const sizes = (snap: Record<string, unknown[]>) =>
  Object.fromEntries(Object.entries(snap).map(([t, rows]) => [t, rows.length]));

// --- tenant erasure ----------------------------------------------------------------------------------

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

describe("workforce tenant erasure", () => {
  const TA = newPublicId("tenant");
  const TB = newPublicId("tenant");
  let before: Record<string, number> = {};
  let bSnapshot: Record<string, unknown[]> = {};

  beforeAll(async () => {
    for (const t of [TA, TB])
      await seed(t, { manager: user(), subject: user(), other: user(), subjectManages: false });
    before = sizes(await snapshot(TA));
    bSnapshot = await snapshot(TB);
  });

  it("holds a row in every table to begin with", () => {
    for (const t of TABLES) expect(before[t], t).toBeGreaterThan(0);
  });

  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(TA, "requested"));
    await onTenantErasure(msg(TA, "cancelled"));
    expect(sizes(await snapshot(TA))).toEqual(before);
  });

  it("due erases this academy's rows in every table, and only this academy's", async () => {
    const r = await onTenantErasure(msg(TA, "due"));
    for (const t of TABLES) expect(r?.deleted[t] ?? 0, t).toBe(before[t]);
    expect(r?.retained ?? []).toEqual([]);
    expect(sizes(await snapshot(TA))).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
    expect(await snapshot(TB)).toEqual(bSnapshot);
  });

  it("a redelivery is a no-op", async () => {
    const r = await onTenantErasure(msg(TA, "due"));
    expect(Object.values(r?.deleted ?? {}).reduce((s, n) => s + n, 0)).toBe(0);
    expect(sizes(await snapshot(TA))).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
    expect(await snapshot(TB)).toEqual(bSnapshot);
  });
});

// --- account erasure ---------------------------------------------------------------------------------

describe("workforce account erasure", () => {
  // The erased person works in academies A and C; academy B holds nothing about them.
  const TA = newPublicId("tenant");
  const TB = newPublicId("tenant");
  const TC = newPublicId("tenant");
  const subject = user();
  const manager = user();
  const other = user();
  const bPerson = user();
  const subjectUuid = fromPublicId("user", subject);
  let a: Seeded;
  let c: Seeded;
  let bBefore: Record<string, unknown[]> = {};
  let aBefore: Record<string, number> = {};
  const erase = () => onAccountErased({ version: 1, userId: subject });

  beforeAll(async () => {
    a = await seed(TA, { manager, subject, other, subjectManages: true });
    await seed(TB, { manager, subject: bPerson, other, subjectManages: false });
    c = await seed(TC, { manager, subject, other, subjectManages: false });
    bBefore = await snapshot(TB);
    aBefore = sizes(await snapshot(TA));
  });

  it("the tenants-of-user function finds exactly the academies with the person's records", async () => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ workforce_tenants_of_user: string }[]>(
        `SELECT workforce_tenants_of_user(?::uuid)`,
        [subjectUuid],
      ),
    );
    expect(rows.map((r) => r.workforce_tenants_of_user).sort()).toEqual(
      [TA, TC].map((t) => fromPublicId("tenant", t)).sort(),
    );
  });

  it("a message of another version does nothing", async () => {
    expect(await onAccountErased({ version: 2, userId: subject } as never)).toEqual({
      tenants: 0,
      rows: 0,
    });
    expect(sizes(await snapshot(TA))).toEqual(aBefore);
  });

  it("clears the person's links in every academy that holds records, and keeps the rows", async () => {
    const r = await erase();
    expect(r.tenants).toBe(2);
    expect(r.rows).toBeGreaterThan(0);

    for (const [tenant, s, subjectManages] of [
      [TA, a, true],
      [TC, c, false],
    ] as const)
      await withTenant(await getOrm(), { tenantID: tenant }, async (em) => {
        // Deleted: the person's own preferences and allowances.
        expect(await em.findOne(AvailabilityRow, { id: s.availSubject as never })).toBeNull();
        expect(await em.findOne(LeaveBalanceRow, { id: s.balSubject as never })).toBeNull();
        expect(await em.findOne(AvailabilityRow, { id: s.availOther as never })).not.toBeNull();
        expect(await em.findOne(LeaveBalanceRow, { id: s.balOther as never })).not.toBeNull();

        // Released: the assignment stays as a row, the shift left with nobody goes back to open.
        const asg = await em.findOneOrFail(AssignmentRow, { id: s.asgnSubject as never });
        expect(asg.status).toBe("released");
        expect(asg.staffId).toBeNull();
        expect((await em.findOneOrFail(ShiftRow, { id: s.s1 as never })).status).toBe("open");
        const asgOther = await em.findOneOrFail(AssignmentRow, { id: s.asgnOther as never });
        expect(asgOther).toMatchObject({ status: "assigned", staffId: other });
        expect((await em.findOneOrFail(ShiftRow, { id: s.s2 as never })).status).toBe("assigned");

        // The unfinished swap is cancelled and loses the person link and the reason.
        const swap = await em.findOneOrFail(SwapRow, { id: s.swapLive as never });
        expect(swap).toMatchObject({
          state: "cancelled",
          fromStaffId: null,
          reason: null,
          toStaffId: other,
        });
        const decided = await em.findOneOrFail(SwapRow, { id: s.swapDecided as never });
        expect(decided).toMatchObject({ state: "approved", fromStaffId: other, reason: "Exam" });

        // Leave: a waiting request is cancelled, the link and the note go, the dates stay.
        const leave = await em.findOneOrFail(LeaveRequestRow, { id: s.leaveSubject as never });
        expect(leave).toMatchObject({ state: "cancelled", staffId: null, note: null, days: 2 });
        expect(leave.fromDate).toBeTruthy();
        const leaveOther = await em.findOneOrFail(LeaveRequestRow, { id: s.leaveOther as never });
        expect(leaveOther).toMatchObject({ state: "approved", staffId: other, note: "Holiday" });

        // Clock events: the link, place result, phone time, reason and proof go; the shape stays.
        const ev = await em.findOneOrFail(ClockEventRow, { id: s.clockSubject as never });
        expect(ev).toMatchObject({
          staffId: null,
          atVenue: null,
          distanceM: null,
          phoneSeenAt: null,
          reason: null,
          proof: {},
          kind: "in",
          method: "own_phone",
          recordedOffline: true,
          flags: ["offline"],
          shiftId: s.s1,
        });
        const evOther = await em.findOneOrFail(ClockEventRow, { id: s.clockOther as never });
        expect(evOther).toMatchObject({
          staffId: other,
          reason: "Phone died on the way to the pitch",
        });

        // The person as the manager on other people's records is cleared; others' stay.
        const boss = subjectManages ? null : manager;
        expect(asgOther.assignedBy).toBe(boss);
        expect(decided.decidedBy).toBe(boss);
        expect(decided.respondedBy).toBe(boss);
        expect(leaveOther.decidedBy).toBe(boss);
        expect((await em.findOneOrFail(LeaveBalanceRow, { id: s.balOther as never })).setBy).toBe(
          boss,
        );
        expect(evOther.enteredBy).toBe(boss);
        // Shifts keep created_by (an id that points at the anonymised user).
        expect((await em.findOneOrFail(ShiftRow, { id: s.s1 as never })).createdBy).toBe(manager);
      });

    // Nothing but availability and balances was removed.
    const after = sizes(await snapshot(TA));
    expect(after).toEqual({
      ...aBefore,
      workforce_availability: aBefore.workforce_availability! - 1,
      workforce_leave_balances: aBefore.workforce_leave_balances! - 1,
    });
  });

  it("no row names the erased person any more", async () => {
    for (const t of [TA, TC])
      await withTenant(await getOrm(), { tenantID: t }, async (em) => {
        const checks: [string, string[]][] = [
          ["workforce_assignments", ["staff_id", "assigned_by"]],
          ["workforce_swaps", ["from_staff_id", "to_staff_id", "responded_by", "decided_by"]],
          ["workforce_availability", ["staff_id"]],
          ["workforce_leave_requests", ["staff_id", "decided_by"]],
          ["workforce_leave_balances", ["staff_id", "set_by"]],
          ["workforce_clock_events", ["staff_id", "entered_by"]],
        ];
        for (const [table, cols] of checks) {
          const where = cols.map((col) => `${col} = ?::uuid`).join(" OR ");
          const [row] = await em.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM ${table} WHERE ${where}`,
            cols.map(() => subjectUuid),
          );
          expect(row!.n, `${t} ${table}`).toBe(0);
        }
      });
  });

  it("leaves the academy that held nothing about the person untouched", async () => {
    expect(await snapshot(TB)).toEqual(bBefore);
  });

  it("records one counts-only audit per academy, with a stable dedupe key", () => {
    const mine = audits.filter((x) => [TA, TC].includes(x.tenantID));
    expect(mine.map((x) => x.tenantID).sort()).toEqual([TA, TC].sort());
    expect(audits.some((x) => x.tenantID === TB)).toBe(false);
    for (const x of mine) {
      expect(x.input).toMatchObject({
        action: "workforce_member.erased",
        dedupeKey: `workforce.erased:${x.tenantID}:${subject}`,
      });
      const changes = x.input.changes as { after: unknown }[];
      expect(changes.length).toBeGreaterThan(0);
      for (const ch of changes) expect(typeof ch.after).toBe("number");
    }
  });

  it("a redelivery changes nothing and audits nothing more", async () => {
    const snapA = await snapshot(TA);
    const snapC = await snapshot(TC);
    const auditsBefore = audits.length;
    expect(await erase()).toEqual({ tenants: 0, rows: 0 });
    expect(await snapshot(TA)).toEqual(snapA);
    expect(await snapshot(TC)).toEqual(snapC);
    expect(await snapshot(TB)).toEqual(bBefore);
    expect(audits.length).toBe(auditsBefore);
  });
});
