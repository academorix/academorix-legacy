import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { _resetModuleCache } from "./authz";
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
import { getOrm } from "./orm";

/*
 * Tenant isolation (service checklist): academy B gets not_found / nothing for academy A's shifts,
 * assignments, swaps, availability, leave, balances, clock events and templates on list / get /
 * write (never permission_denied for a foreign id); RLS is fail-closed (a query outside
 * `withTenant` sees zero rows in every table); a caller without `workforce.manage` can't write the
 * rota; the module flag gates every endpoint; the same Idempotency-Key replays the same answer.
 * The module flag, the staff roll and the venue are stood in for (spies), so the tests need no
 * other service's data. Needs the generated client (`gen:client`) for `workforce`.
 */

const MIN = 60_000;
const DAY = 1440;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const dateOffset = (days: number) =>
  new Date(Date.now() + days * DAY * MIN).toISOString().slice(0, 10);
const VENUE = newPublicId("resource");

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

interface Fail {
  status: string;
  code: string | undefined;
}
const fail = async (p: Promise<unknown>): Promise<Fail> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { status: err.code ?? String(e), code: stableCodeIn(err.details) };
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  coach: AuthData;
  guardian: AuthData;
  viewOnly: AuthData;
}

async function academy(prefix: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: as("owner", "Olivia Owner"),
    coach: as("coach", "Lina Coach"),
    guardian: as("guardian", "Sara Parent"),
    viewOnly: authAs({
      tenantID: t.tenantId,
      name: "Vera Viewer",
      grants: [{ ...grant("owner", t.rootPath), role: null, permission: "workforce.view" }],
    }),
  };
}

interface Seeded {
  shiftId: string;
  assignmentId: string;
  swapId: string;
  availabilityId: string;
  leaveId: string;
  balanceId: string;
  clockId: string;
  templateId: string;
  slotId: string;
}

/** One row of every table for `w`, with `w.coach` as the staff member, written straight to the tables. */
async function seed(w: Academy): Promise<Seeded> {
  const s: Seeded = {
    shiftId: newPublicId("workforceShift"),
    assignmentId: newPublicId("workforceAssignment"),
    swapId: newPublicId("workforceSwap"),
    availabilityId: newPublicId("workforceAvailability"),
    leaveId: newPublicId("workforceLeave"),
    balanceId: newPublicId("workforceLeaveBalance"),
    clockId: newPublicId("workforceClockEvent"),
    templateId: newPublicId("workforceTemplate"),
    slotId: newPublicId("workforceTemplateSlot"),
  };
  const now = new Date();
  const starts = minutesFromNow(2 * DAY);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: s.shiftId as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + 240 * MIN),
      status: "assigned",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
      publishedAt: null,
      publishedBy: null,
      templateSlotId: null,
    });
    em.create(TemplateRow, {
      id: s.templateId as never,
      tenantId: w.tenantId as never,
      name: "A normal Saturday",
      venueId: VENUE as never,
      note: null,
      archivedAt: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    // Parents first: the ids are scalar public-id columns, so the ORM does not order the inserts.
    await em.flush();
    em.create(AssignmentRow, {
      id: s.assignmentId as never,
      tenantId: w.tenantId as never,
      shiftId: s.shiftId as never,
      staffId: w.coach.userID as never,
      status: "assigned",
      assignedBy: w.owner.userID as never,
      createdAt: now,
    });
    em.create(SwapRow, {
      id: s.swapId as never,
      tenantId: w.tenantId as never,
      shiftId: s.shiftId as never,
      fromStaffId: w.coach.userID as never,
      toStaffId: null,
      kind: "cover",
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
    em.create(AvailabilityRow, {
      id: s.availabilityId as never,
      tenantId: w.tenantId as never,
      staffId: w.coach.userID as never,
      kind: "weekly",
      weekday: 1,
      onDate: null,
      fromMinute: 480,
      toMinute: 1020,
      available: true,
      note: null,
      createdAt: now,
      updatedAt: now,
    });
    em.create(LeaveRequestRow, {
      id: s.leaveId as never,
      tenantId: w.tenantId as never,
      staffId: w.coach.userID as never,
      kind: "annual",
      fromDate: dateOffset(30),
      toDate: dateOffset(32),
      days: 3,
      note: "Holiday",
      state: "requested",
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    em.create(LeaveBalanceRow, {
      id: s.balanceId as never,
      tenantId: w.tenantId as never,
      staffId: w.coach.userID as never,
      year: new Date().getUTCFullYear(),
      kind: "annual",
      entitledDays: 25,
      setBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
    });
    em.create(ClockEventRow, {
      id: s.clockId as never,
      tenantId: w.tenantId as never,
      staffId: w.coach.userID as never,
      shiftId: s.shiftId as never,
      kind: "in",
      method: "own_phone",
      at: now,
      phoneSeenAt: null,
      recordedOffline: false,
      atVenue: true,
      distanceM: 20,
      flags: [],
      reason: null,
      enteredBy: null,
      proof: {},
      createdAt: now,
    });
    em.create(TemplateSlotRow, {
      id: s.slotId as never,
      tenantId: w.tenantId as never,
      templateId: s.templateId as never,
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
    await em.flush();
  });
  return s;
}

/** The rows of every table that `w` can see, by table. */
async function countsIn(w: Academy): Promise<Record<string, number>> {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const out: Record<string, number> = {};
    for (const t of TABLES) {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`);
      out[t] = r!.n;
    }
    return out;
  });
}

const futureShift = (startsInMin = 3 * DAY) => ({
  venueId: VENUE,
  role: "Coach",
  startsAt: minutesFromNow(startsInMin).toISOString(),
  endsAt: minutesFromNow(startsInMin + 120).toISOString(),
});

let A: Academy;
let B: Academy;
let sA: Seeded;
let sB: Seeded;

beforeAll(async () => {
  A = await academy("wiza");
  B = await academy("wizb");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({ on: true } as never);
  vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
    userIds: req.userIds,
  })) as never);
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: "Asia/Dubai",
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null }],
  })) as never);
  sA = await seed(A);
  sB = await seed(B);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => _resetModuleCache());

describe("workforce isolation: lists", () => {
  it("B's rota, own shifts, swaps and clock log hold none of A's records", async () => {
    const shifts = await workforce.listShifts({}, { authData: B.owner });
    expect(shifts.items.map((s) => s.id)).toEqual([sB.shiftId]);
    expect(shifts.items.map((s) => s.id)).not.toContain(sA.shiftId);
    expect((await workforce.myShifts({}, { authData: B.coach })).items.map((s) => s.id)).toEqual([
      sB.shiftId,
    ]);

    const swaps = await workforce.listSwaps({}, { authData: B.owner });
    expect(swaps.items.map((s) => s.id)).toEqual([sB.swapId]);
    expect(
      (await workforce.listSwaps({ shiftId: sA.shiftId }, { authData: B.owner })).items,
    ).toEqual([]);

    const clock = await workforce.listClock({}, { authData: B.owner });
    expect(clock.items.map((e) => e.id)).toEqual([sB.clockId]);
    expect(
      (await workforce.listClock({ staffId: A.coach.userID }, { authData: B.owner })).items,
    ).toEqual([]);
  });

  it("B's leave, balances and availability hold none of A's, even asked for by A's person", async () => {
    expect((await workforce.listLeave({}, { authData: B.owner })).items.map((l) => l.id)).toEqual([
      sB.leaveId,
    ]);
    expect(
      (await workforce.listLeave({ staffId: A.coach.userID }, { authData: B.owner })).items,
    ).toEqual([]);
    expect(
      (await workforce.listLeaveBalances({ staffId: A.coach.userID }, { authData: B.owner })).items,
    ).toEqual([]);
    expect(
      (await workforce.listLeaveBalances({}, { authData: B.owner })).items.map((b) => b.staffId),
    ).toEqual([B.coach.userID]);
    expect(
      (await workforce.getAvailability({ staffId: A.coach.userID }, { authData: B.owner })).items,
    ).toEqual([]);
    expect(
      (await workforce.getAvailability({ staffId: A.coach.userID }, { authData: B.viewOnly }))
        .items,
    ).toEqual([]);
  });

  it("A still sees its own rows (so the empty answers above mean something)", async () => {
    expect((await workforce.listShifts({}, { authData: A.owner })).items.map((s) => s.id)).toEqual([
      sA.shiftId,
    ]);
    expect((await workforce.listSwaps({}, { authData: A.owner })).items.map((s) => s.id)).toEqual([
      sA.swapId,
    ]);
    expect((await workforce.listClock({}, { authData: A.owner })).items.map((e) => e.id)).toEqual([
      sA.clockId,
    ]);
    expect((await workforce.listLeave({}, { authData: A.owner })).items.map((l) => l.id)).toEqual([
      sA.leaveId,
    ]);
    expect(
      (await workforce.listLeaveBalances({}, { authData: A.owner })).items.map((b) => b.staffId),
    ).toEqual([A.coach.userID]);
    expect(
      (await workforce.getAvailability({ staffId: A.coach.userID }, { authData: A.owner })).items,
    ).toHaveLength(1);
  });
});

describe("workforce isolation: get and write on a foreign id", () => {
  const NOT_FOUND = "not_found";

  it("B acting on A's shift or assignment is not_found", async () => {
    expect(
      (
        await fail(
          workforce.assignShift(
            { id: sA.shiftId, idempotencyKey: idem(), staffId: B.coach.userID },
            { authData: B.owner },
          ),
        )
      ).status,
    ).toBe(NOT_FOUND);
    expect(
      (
        await fail(
          workforce.cancelShift({ id: sA.shiftId, idempotencyKey: idem() }, { authData: B.owner }),
        )
      ).status,
    ).toBe(NOT_FOUND);
    expect(
      (
        await fail(
          workforce.confirmAssignment(
            { id: sA.assignmentId, idempotencyKey: idem() },
            { authData: B.coach },
          ),
        )
      ).status,
    ).toBe(NOT_FOUND);
  });

  it("B acting on A's swaps is not_found, as asker, responder or manager", async () => {
    const as = { authData: B.coach };
    const req = () => ({ id: sA.swapId, idempotencyKey: idem() });
    expect((await fail(workforce.acceptSwap(req(), as))).status).toBe(NOT_FOUND);
    expect((await fail(workforce.declineSwap(req(), as))).status).toBe(NOT_FOUND);
    expect((await fail(workforce.cancelSwap(req(), as))).status).toBe(NOT_FOUND);
    expect((await fail(workforce.approveSwap(req(), { authData: B.owner }))).status).toBe(
      NOT_FOUND,
    );
    expect((await fail(workforce.rejectSwap(req(), { authData: B.owner }))).status).toBe(NOT_FOUND);
    expect(
      (
        await fail(
          workforce.askSwap(
            { idempotencyKey: idem(), shiftId: sA.shiftId, kind: "cover" },
            { authData: B.coach },
          ),
        )
      ).status,
    ).toBe(NOT_FOUND);
  });

  it("B deciding or cancelling A's leave request is not_found", async () => {
    const req = () => ({ id: sA.leaveId, idempotencyKey: idem() });
    expect((await fail(workforce.approveLeave(req(), { authData: B.owner }))).status).toBe(
      NOT_FOUND,
    );
    expect((await fail(workforce.declineLeave(req(), { authData: B.owner }))).status).toBe(
      NOT_FOUND,
    );
    expect((await fail(workforce.cancelLeave(req(), { authData: B.coach }))).status).toBe(
      NOT_FOUND,
    );
  });

  it("B's manual clock entry that names A's shift is not_found", async () => {
    const r = await fail(
      workforce.clockManual(
        {
          idempotencyKey: idem(),
          staffId: B.coach.userID,
          kind: "in",
          at: minutesFromNow(-10).toISOString(),
          reason: "Phone died on the way to the pitch",
          shiftId: sA.shiftId,
        },
        { authData: B.owner },
      ),
    );
    expect(r.status).toBe(NOT_FOUND);
  });

  it("none of it changed A's rows", async () => {
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      expect(await em.findOneOrFail(ShiftRow, { id: sA.shiftId as never })).toMatchObject({
        status: "assigned",
        version: 1,
      });
      expect((await em.findOneOrFail(AssignmentRow, { id: sA.assignmentId as never })).status).toBe(
        "assigned",
      );
      expect((await em.findOneOrFail(SwapRow, { id: sA.swapId as never })).state).toBe("asked");
      expect((await em.findOneOrFail(LeaveRequestRow, { id: sA.leaveId as never })).state).toBe(
        "requested",
      );
    });
    expect(await countsIn(A)).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
  });

  it("templates: B's reads of A's template and slot find nothing", async () => {
    await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      expect(await em.findOne(TemplateRow, { id: sA.templateId as never })).toBeNull();
      expect(await em.findOne(TemplateSlotRow, { id: sA.slotId as never })).toBeNull();
      expect(await em.find(TemplateRow, {})).toHaveLength(1);
      expect(await em.find(TemplateSlotRow, {})).toHaveLength(1);
    });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      expect(await em.findOne(TemplateRow, { id: sA.templateId as never })).not.toBeNull();
    });
  });
});

describe("workforce isolation: RLS fail-closed", () => {
  it("a query outside withTenant sees zero rows in every table", async () => {
    // Positive control: both academies hold a row in each table.
    expect(await countsIn(A)).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
    expect(await countsIn(B)).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
    await withGlobal(await getOrm(), async (em) => {
      for (const t of TABLES) {
        const [r] = await em.execute<{ n: string }[]>(`SELECT COUNT(*) AS n FROM ${t}`);
        expect(Number(r!.n), t).toBe(0);
      }
    });
  });

  it("the tenants-of-user function answers ids only, and only for the person's own academy", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ workforce_tenants_of_user: string }[]>(
        `SELECT workforce_tenants_of_user(?::uuid)`,
        [fromPublicId("user", A.coach.userID)],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!)).toEqual(["workforce_tenants_of_user"]);
  });
});

describe("workforce isolation: permissions and the module gate", () => {
  it("without workforce.manage nobody creates a shift: a coach, a guardian and a viewer are refused", async () => {
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    for (const who of [A.coach, A.guardian, A.viewOnly])
      expect(
        await fail(
          workforce.createShift({ idempotencyKey: idem(), ...futureShift() }, { authData: who }),
        ),
      ).toEqual(refused);
    expect((await workforce.listShifts({}, { authData: A.owner })).items.map((s) => s.id)).toEqual([
      sA.shiftId,
    ]);
  });

  it("a guardian can't read the rota either", async () => {
    expect(await fail(workforce.listShifts({}, { authData: A.guardian }))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
  });

  it("every endpoint answers failed_precondition workforce_module_off while the flag is off", async () => {
    const off = { status: "failed_precondition", code: "workforce_module_off" };
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({ on: false } as never);
    expect(
      await fail(
        workforce.createShift({ idempotencyKey: idem(), ...futureShift() }, { authData: A.owner }),
      ),
    ).toEqual(off);

    _resetModuleCache();
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({ on: false } as never);
    expect(await fail(workforce.listShifts({}, { authData: A.owner }))).toEqual(off);

    _resetModuleCache();
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({ on: false } as never);
    expect(await fail(workforce.myShifts({}, { authData: A.coach }))).toEqual(off);
  });

  it("a flag that can't be read counts as off (fails closed)", async () => {
    vi.mocked(config.moduleFlag).mockRejectedValueOnce(new Error("config down"));
    expect(await fail(workforce.listShifts({}, { authData: A.owner }))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
  });

  it("the gate is per academy: A's flag being off does not switch B off", async () => {
    vi.mocked(config.moduleFlag).mockImplementation((async (
      _req: unknown,
      opts?: { authData?: AuthData },
    ) => ({ on: opts?.authData?.tenantID !== A.tenantId })) as never);
    try {
      expect((await fail(workforce.listShifts({}, { authData: A.owner }))).code).toBe(
        "workforce_module_off",
      );
      expect((await workforce.listShifts({}, { authData: B.owner })).items).toHaveLength(1);
    } finally {
      vi.mocked(config.moduleFlag).mockResolvedValue({ on: true } as never);
    }
  });
});

describe("workforce idempotency", () => {
  it("the same Idempotency-Key replays the same answer and creates one shift", async () => {
    const key = idem();
    const body = { idempotencyKey: key, ...futureShift(5 * DAY) };
    const one = await workforce.createShift(body, { authData: A.owner });
    const two = await workforce.createShift(body, { authData: A.owner });
    expect(two.id).toBe(one.id);
    expect(two).toEqual(one);
    const listed = await workforce.listShifts({}, { authData: A.owner });
    expect(listed.items.filter((s) => s.id === one.id)).toHaveLength(1);
    expect(listed.items).toHaveLength(2);
  });

  it("another academy using the same key gets its own answer, never A's", async () => {
    const key = idem();
    const a = await workforce.createShift(
      { idempotencyKey: key, ...futureShift(6 * DAY) },
      { authData: A.owner },
    );
    const b = await workforce.createShift(
      { idempotencyKey: key, ...futureShift(6 * DAY) },
      { authData: B.owner },
    );
    expect(b.id).not.toBe(a.id);
    const inB = await workforce.listShifts({}, { authData: B.owner });
    expect(inB.items.map((s) => s.id)).toContain(b.id);
    expect(inB.items.map((s) => s.id)).not.toContain(a.id);
  });
});
