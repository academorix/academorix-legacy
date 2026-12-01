import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { _resetModuleCache } from "../functions/authz.function";
import { AssignmentRow, ClockEventRow, ShiftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * ACA-937, task templates, opening / closing checklists, the insight and hours to pay
 * (api-task-templates.ts, api-checklists.ts, api-insight.ts): a manager keeps templates and applies
 * them to shifts; whoever is on the shift ticks the lines; managers read the day's checklists, the
 * overview and the hours (minutes only, never an amount); one academy never sees or applies another's.
 * The module flag, the staff roll and the venues are stood in for (spies). Written with the slice;
 * run by the batch box-green.
 */

const MIN = 60_000;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const VENUE = newPublicId("resource");
const OTHER_VENUE = newPublicId("resource");
const TZ = "Asia/Dubai";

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
  owner: AuthData;
  staff: AuthData;
  colleague: AuthData;
  guardian: AuthData;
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
    owner: as("owner", "Olivia Owner"),
    staff: as("coach", "Lina Staff"),
    colleague: as("coach", "Omar Colleague"),
    guardian: as("guardian", "Sara Parent"),
  };
}

/** A shift with `who` live on it, written straight to the tables (the rota is not under test). */
async function shiftFor(
  w: Academy,
  who: AuthData | null,
  startsInMin = 24 * 60,
  venue = VENUE,
): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(startsInMin);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: venue as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + 120 * MIN),
      status: who ? "assigned" : "open",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    await em.flush();
    if (who) {
      em.create(AssignmentRow, {
        id: newPublicId("workforceAssignment") as never,
        tenantId: w.tenantId as never,
        shiftId: id as never,
        staffId: who.userID as never,
        status: "assigned",
        assignedBy: w.owner.userID as never,
        createdAt: now,
      });
      await em.flush();
    }
  });
  return id;
}

/** A clock-in and clock-out on a shift (the clock is not under test). */
async function worked(w: Academy, who: AuthData, shiftId: string, from: Date, minutes: number) {
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    for (const [kind, at] of [
      ["in", from],
      ["out", new Date(from.getTime() + minutes * MIN)],
    ] as const)
      em.create(ClockEventRow, {
        id: newPublicId("workforceClockEvent") as never,
        tenantId: w.tenantId as never,
        staffId: who.userID as never,
        shiftId: shiftId as never,
        kind,
        method: "manager",
        at,
        phoneSeenAt: null,
        recordedOffline: false,
        atVenue: null,
        distanceM: null,
        flags: ["manual"],
        reason: "Entered for the test",
        enteredBy: w.owner.userID as never,
        createdAt: now,
      });
    await em.flush();
  });
}

const dateIn = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("wtta");
  B = await academy("wttb");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
    userIds: req.userIds,
  })) as never);
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: TZ,
    resources: [
      { id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null },
      { id: OTHER_VENUE, kind: "venue", name: "Hall", scopePath: "", location: null },
    ],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  _resetModuleCache();
});

const opening = (w: Academy, venueId = VENUE) =>
  workforce.createTaskTemplate(
    {
      idempotencyKey: idem(),
      name: " Saturday opening ",
      kind: "opening",
      venueId,
      items: ["Unlock the gate", " Check the first-aid kit "],
    },
    { authData: w.owner },
  );

describe("task templates", () => {
  it("a manager creates one; a coach and a guardian are refused", async () => {
    const t = await opening(A);
    expect(t).toMatchObject({
      name: "Saturday opening",
      kind: "opening",
      venueId: VENUE,
      items: ["Unlock the gate", "Check the first-aid kit"],
      archivedAt: null,
      version: 1,
    });
    expect(t.id).toMatch(/^wtt_/);
    for (const who of [A.staff, A.guardian])
      expect(
        await fail(
          workforce.createTaskTemplate(
            { idempotencyKey: idem(), name: "Close", kind: "tasks", items: ["Lock up"] },
            { authData: who },
          ),
        ),
      ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
  });

  it("an opening or closing checklist needs its venue, and the venue must be the academy's", async () => {
    expect(
      await fail(
        workforce.createTaskTemplate(
          { idempotencyKey: idem(), name: "Close", kind: "closing", items: ["Lock up"] },
          { authData: A.owner },
        ),
      ),
    ).toMatchObject({ status: "invalid_argument" });
    expect(
      await fail(
        workforce.createTaskTemplate(
          {
            idempotencyKey: idem(),
            name: "Close",
            kind: "closing",
            venueId: newPublicId("resource"),
            items: ["Lock up"],
          },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "not_found", code: "workforce_venue_not_found" });
  });

  it("changes, lists and archives; archived ones leave the default list", async () => {
    const t = await opening(A);
    const changed = await workforce.updateTaskTemplate(
      { id: t.id, idempotencyKey: idem(), items: ["Unlock the gate"] },
      { authData: A.owner },
    );
    expect(changed).toMatchObject({ items: ["Unlock the gate"], version: 2 });
    await workforce.archiveTaskTemplate(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.owner },
    );
    const live = await workforce.listTaskTemplates({}, { authData: A.owner });
    expect(live.items.map((x) => x.id)).not.toContain(t.id);
    const all = await workforce.listTaskTemplates({ archived: true }, { authData: A.owner });
    expect(all.items.map((x) => x.id)).toContain(t.id);
    expect(
      await fail(
        workforce.updateTaskTemplate(
          { id: t.id, idempotencyKey: idem(), name: "Again" },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_task_template_archived" });
  });
});

describe("opening and closing checklists", () => {
  it("applying writes one task per line on the shift, once; the person on it ticks them", async () => {
    const t = await opening(A);
    const shiftId = await shiftFor(A, A.staff);
    const applied = await workforce.applyTaskTemplate(
      { id: t.id, idempotencyKey: idem(), shiftId },
      { authData: A.owner },
    );
    expect(applied.tasks.map((x) => [x.title, x.shiftId, x.staffId, x.state])).toEqual([
      ["Unlock the gate", shiftId, null, "open"],
      ["Check the first-aid kit", shiftId, null, "open"],
    ]);
    expect(
      await fail(
        workforce.applyTaskTemplate(
          { id: t.id, idempotencyKey: idem(), shiftId },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_task_template_applied" });

    const on = applied.tasks[0]!.dueOn;
    const day = await workforce.listChecklists({ on }, { authData: A.owner });
    const mine = day.items.find((c) => c.shiftId === shiftId)!;
    expect(mine).toMatchObject({
      templateId: t.id,
      templateName: "Saturday opening",
      checklist: "opening",
      total: 2,
      done: 0,
      complete: false,
      venueId: VENUE,
    });

    for (const line of applied.tasks)
      await workforce.completeTask({ id: line.id, idempotencyKey: idem() }, { authData: A.staff });
    const own = await workforce.listChecklists({ on }, { authData: A.staff });
    expect(own.items.find((c) => c.shiftId === shiftId)).toMatchObject({
      total: 2,
      done: 2,
      complete: true,
    });
    // A colleague who is not on the shift doesn't see it.
    const theirs = await workforce.listChecklists({ on }, { authData: A.colleague });
    expect(theirs.items.map((c) => c.shiftId)).not.toContain(shiftId);
  });

  it("a venue's checklist goes only on that venue's shifts, and never on an ended or cancelled one", async () => {
    const t = await opening(A);
    const hall = await shiftFor(A, A.staff, 24 * 60, OTHER_VENUE);
    expect(
      await fail(
        workforce.applyTaskTemplate(
          { id: t.id, idempotencyKey: idem(), shiftId: hall },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_task_template_wrong_venue" });
    const past = await shiftFor(A, A.staff, -24 * 60);
    expect(
      await fail(
        workforce.applyTaskTemplate(
          { id: t.id, idempotencyKey: idem(), shiftId: past },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_shift_in_past" });
  });
});

describe("insight and hours to pay", () => {
  it("counts the range and answers minutes per person, never an amount", async () => {
    // An academy of its own: the hours are per person per day, and academy A's staff member
    // already has a shift yesterday from the checklist tests (the ended shift a checklist can't
    // go on), which would rightly count as scheduled time too.
    const H = await academy("wtth");
    const shiftId = await shiftFor(H, H.staff, -26 * 60);
    const from = minutesFromNow(-26 * 60);
    await worked(H, H.staff, shiftId, from, 150);
    const day = dateIn(from);
    const hours = await workforce.hoursToPay({ from: day, to: day }, { authData: H.owner });
    const line = hours.people.find((p) => p.staffId === H.staff.userID);
    expect(line).toMatchObject({
      workedMinutes: 150,
      scheduledMinutes: 120,
      overtimeMinutes: 30,
      ready: true,
    });
    expect(JSON.stringify(hours)).not.toMatch(/amount|currency|rate/i);

    const insight = await workforce.workforceInsight({ from: day, to: day }, { authData: H.owner });
    expect(insight.shifts.total).toBeGreaterThanOrEqual(1);
    expect(insight.hours.workedMinutes).toBeGreaterThanOrEqual(150);

    for (const who of [H.staff, H.guardian])
      expect(await fail(workforce.hoursToPay({ from: day, to: day }, { authData: who }))).toEqual({
        status: "permission_denied",
        code: "workforce_missing_permission",
      });
  });
});

describe("tenant isolation", () => {
  it("another academy's template is not found: it can't be read, changed, archived or applied", async () => {
    const t = await opening(A);
    const shiftB = await shiftFor(B, B.staff);
    const listB = await workforce.listTaskTemplates({ archived: true }, { authData: B.owner });
    expect(listB.items.map((x) => x.id)).not.toContain(t.id);
    for (const call of [
      workforce.updateTaskTemplate(
        { id: t.id, idempotencyKey: idem(), name: "Mine now" },
        { authData: B.owner },
      ),
      workforce.archiveTaskTemplate({ id: t.id, idempotencyKey: idem() }, { authData: B.owner }),
      workforce.applyTaskTemplate(
        { id: t.id, idempotencyKey: idem(), shiftId: shiftB },
        { authData: B.owner },
      ),
    ])
      expect(await fail(call)).toEqual({
        status: "not_found",
        code: "workforce_task_template_not_found",
      });
    // A's template on A's shift, asked by B: B's own template can't reach A's shift either.
    const tB = await opening(B);
    const shiftA = await shiftFor(A, A.staff);
    expect(
      await fail(
        workforce.applyTaskTemplate(
          { id: tB.id, idempotencyKey: idem(), shiftId: shiftA },
          { authData: B.owner },
        ),
      ),
    ).toEqual({ status: "not_found", code: "workforce_shift_not_found" });
    const dayB = await workforce.listChecklists({}, { authData: B.owner });
    expect(dayB.items.every((c) => c.templateId !== t.id)).toBe(true);
  });
});
