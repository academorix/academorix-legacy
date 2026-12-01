import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { _resetModuleCache } from "../functions/authz.function";
import { AssignmentRow, ShiftRow, TaskRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { TASKS_PER_SHIFT_MAX } from "../functions/rules-tasks";

/*
 * ACA-1339, duty tasks (api-tasks.ts, the contract's `WorkforceTaskWire`): a manager puts tasks on a
 * shift or gives them to a person; the person (or whoever is on the shift, when nobody is named) ticks
 * and unticks them; someone else's task is not found; a cancelled shift cancels its open tasks; one
 * academy never sees another's. The module flag, the staff roll and the venues are stood in for
 * (spies). Written with the slice; run by the batch box-green.
 */

const MIN = 60_000;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const VENUE = newPublicId("resource");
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

/** A future shift with `who` live on it, written straight to the tables (the rota is not under test). */
async function shiftFor(w: Academy, who: AuthData | null, startsInMin = 24 * 60): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(startsInMin);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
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

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("wta");
  B = await academy("wtb");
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
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null }],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  _resetModuleCache();
});

describe("who may give a task", () => {
  it("needs workforce.manage: a coach and a guardian are refused", async () => {
    for (const who of [A.staff, A.guardian]) {
      const r = await fail(
        workforce.createTask(
          {
            idempotencyKey: idem(),
            staffId: A.staff.userID,
            title: "Pump the balls",
            dueOn: tomorrow(),
          },
          { authData: who },
        ),
      );
      expect(r).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
    }
  });

  it("refuses while the module is off", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    const r = await fail(
      workforce.createTask(
        {
          idempotencyKey: idem(),
          staffId: A.staff.userID,
          title: "Pump the balls",
          dueOn: tomorrow(),
        },
        { authData: A.owner },
      ),
    );
    expect(r).toEqual({ status: "failed_precondition", code: "workforce_module_off" });
  });

  it("needs a shift, a person or both", async () => {
    const r = await fail(
      workforce.createTask(
        { idempotencyKey: idem(), title: "Pump the balls", dueOn: tomorrow() },
        { authData: A.owner },
      ),
    );
    expect(r).toEqual({ status: "invalid_argument", code: "workforce_task_target_required" });
  });
});

describe("a task on a shift", () => {
  it("is due on the shift's start date and is for whoever is on it", async () => {
    const shiftId = await shiftFor(A, A.staff);
    const t = await workforce.createTask(
      { idempotencyKey: idem(), shiftId, title: "  Set out the cones " },
      { authData: A.owner },
    );
    expect(t).toMatchObject({
      shiftId,
      staffId: null,
      title: "Set out the cones",
      state: "open",
      doneBy: null,
      doneAt: null,
      createdBy: A.owner.userID,
    });
    expect(t.id).toMatch(/^wtk_/);
    expect(t.dueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // The person on the shift sees it and ticks it; a colleague who is not on it can't see or tick it.
    const mine = await workforce.listTasks({}, { authData: A.staff });
    expect(mine.items.map((i) => i.id)).toContain(t.id);
    const theirs = await workforce.listTasks({}, { authData: A.colleague });
    expect(theirs.items.map((i) => i.id)).not.toContain(t.id);
    expect(
      await fail(
        workforce.completeTask({ id: t.id, idempotencyKey: idem() }, { authData: A.colleague }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_task_not_found" });

    const done = await workforce.completeTask(
      { id: t.id, idempotencyKey: idem() },
      { authData: A.staff },
    );
    expect(done).toMatchObject({ state: "done", doneBy: A.staff.userID });
    expect(done.doneAt).not.toBeNull();
    // Ticking again changes nothing; reopening unticks it.
    expect(
      (await workforce.completeTask({ id: t.id, idempotencyKey: idem() }, { authData: A.staff }))
        .doneAt,
    ).toBe(done.doneAt);
    expect(
      await workforce.reopenTask({ id: t.id, idempotencyKey: idem() }, { authData: A.staff }),
    ).toMatchObject({ state: "open", doneBy: null, doneAt: null });
  });

  it("refuses a due date other than the shift's, a cancelled shift and an ended one", async () => {
    const shiftId = await shiftFor(A, A.staff);
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), shiftId, title: "Open the store", dueOn: "2099-01-01" },
          { authData: A.owner },
        ),
      ),
    ).toMatchObject({ status: "invalid_argument" });
    const past = await shiftFor(A, A.staff, -24 * 60);
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), shiftId: past, title: "Open the store" },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_shift_in_past" });
    await workforce.cancelShift({ id: shiftId, idempotencyKey: idem() }, { authData: A.owner });
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), shiftId, title: "Open the store" },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_shift_cancelled" });
  });

  it("cancelling the shift cancels its open tasks and leaves done ones", async () => {
    const shiftId = await shiftFor(A, A.staff);
    const open = await workforce.createTask(
      { idempotencyKey: idem(), shiftId, title: "Lock the gate" },
      { authData: A.owner },
    );
    const ticked = await workforce.createTask(
      { idempotencyKey: idem(), shiftId, title: "Fill the bottles" },
      { authData: A.owner },
    );
    await workforce.completeTask({ id: ticked.id, idempotencyKey: idem() }, { authData: A.staff });
    await workforce.cancelShift({ id: shiftId, idempotencyKey: idem() }, { authData: A.owner });
    const all = await workforce.listTasks({ shiftId }, { authData: A.owner });
    const stateOf = new Map(all.items.map((i) => [i.id, i.state]));
    expect(stateOf.get(open.id)).toBe("cancelled");
    expect(stateOf.get(ticked.id)).toBe("done");
  });

  it(`holds at most ${TASKS_PER_SHIFT_MAX} live tasks`, async () => {
    const shiftId = await shiftFor(A, null);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const now = new Date();
      for (let i = 0; i < TASKS_PER_SHIFT_MAX; i++)
        em.create(TaskRow, {
          id: newPublicId("workforceTask") as never,
          tenantId: A.tenantId as never,
          shiftId: shiftId as never,
          staffId: null,
          title: `Task ${i}`,
          dueOn: tomorrow(),
          state: "open",
          doneBy: null,
          doneAt: null,
          createdBy: A.owner.userID as never,
          createdAt: now,
          updatedAt: now,
        });
      await em.flush();
    });
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), shiftId, title: "One too many" },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "invalid_argument", code: "workforce_invalid_argument" });
  });
});

describe("a task given to a person", () => {
  it("needs a due date today or later and is that person's alone", async () => {
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), staffId: A.staff.userID, title: "Renew first aid" },
          { authData: A.owner },
        ),
      ),
    ).toMatchObject({ status: "invalid_argument" });
    const t = await workforce.createTask(
      {
        idempotencyKey: idem(),
        staffId: A.staff.userID,
        title: "Renew first aid",
        dueOn: tomorrow(),
      },
      { authData: A.owner },
    );
    expect(t).toMatchObject({ shiftId: null, staffId: A.staff.userID, dueOn: tomorrow() });
    expect(
      await fail(
        workforce.completeTask({ id: t.id, idempotencyKey: idem() }, { authData: A.colleague }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_task_not_found" });
    // A coach can't cancel, even their own; the manager can, and a cancelled task can't be ticked.
    expect(
      await fail(workforce.cancelTask({ id: t.id, idempotencyKey: idem() }, { authData: A.staff })),
    ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
    await workforce.cancelTask({ id: t.id, idempotencyKey: idem() }, { authData: A.owner });
    expect(
      await fail(
        workforce.completeTask({ id: t.id, idempotencyKey: idem() }, { authData: A.staff }),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_task_closed" });
  });

  it("a manager changes the title or the person of an open task", async () => {
    const t = await workforce.createTask(
      {
        idempotencyKey: idem(),
        staffId: A.staff.userID,
        title: "Count the bibs",
        dueOn: tomorrow(),
      },
      { authData: A.owner },
    );
    const moved = await workforce.updateTask(
      {
        id: t.id,
        idempotencyKey: idem(),
        title: "Count the bibs and cones",
        staffId: A.colleague.userID,
      },
      { authData: A.owner },
    );
    expect(moved).toMatchObject({ title: "Count the bibs and cones", staffId: A.colleague.userID });
    // With no shift it can't be left for nobody.
    expect(
      await fail(
        workforce.updateTask(
          { id: t.id, idempotencyKey: idem(), staffId: null },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "invalid_argument", code: "workforce_task_target_required" });
    expect(
      await fail(
        workforce.updateTask(
          { id: t.id, idempotencyKey: idem(), title: "x" },
          { authData: A.staff },
        ),
      ),
    ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
  });
});

describe("lists", () => {
  it("a coach sees only their own; a manager filters by person, state and dates", async () => {
    const due = tomorrow();
    const own = await workforce.createTask(
      { idempotencyKey: idem(), staffId: A.staff.userID, title: "Sweep the hall", dueOn: due },
      { authData: A.owner },
    );
    const other = await workforce.createTask(
      { idempotencyKey: idem(), staffId: A.colleague.userID, title: "Sweep the hall", dueOn: due },
      { authData: A.owner },
    );
    const coach = await workforce.listTasks({ from: due, to: due }, { authData: A.staff });
    expect(coach.items.every((i) => i.staffId === A.staff.userID || i.staffId === null)).toBe(true);
    expect(coach.items.map((i) => i.id)).toContain(own.id);
    expect(coach.items.map((i) => i.id)).not.toContain(other.id);
    expect(
      await fail(workforce.listTasks({ staffId: A.colleague.userID }, { authData: A.staff })),
    ).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });

    const byPerson = await workforce.listTasks(
      { staffId: A.colleague.userID, state: "open" },
      { authData: A.owner },
    );
    expect(byPerson.items.map((i) => i.id)).toContain(other.id);
    expect(byPerson.items.every((i) => i.staffId === A.colleague.userID)).toBe(true);
    expect(await fail(workforce.listTasks({ state: "paused" }, { authData: A.owner }))).toEqual({
      status: "invalid_argument",
      code: "workforce_invalid_argument",
    });
  });

  it("pages in due-date order with a cursor", async () => {
    for (let i = 0; i < 3; i++)
      await workforce.createTask(
        {
          idempotencyKey: idem(),
          staffId: A.colleague.userID,
          title: `Page ${i}`,
          dueOn: tomorrow(),
        },
        { authData: A.owner },
      );
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 100; guard++) {
      const page = await workforce.listTasks(
        { staffId: A.colleague.userID, limit: 2, ...(cursor ? { cursor } : {}) },
        { authData: A.owner },
      );
      seen.push(...page.items.map((i) => i.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(3);
  });
});

describe("isolation", () => {
  it("one academy never sees or ticks another's tasks", async () => {
    const t = await workforce.createTask(
      {
        idempotencyKey: idem(),
        staffId: A.staff.userID,
        title: "Check the nets",
        dueOn: tomorrow(),
      },
      { authData: A.owner },
    );
    const list = await workforce.listTasks({}, { authData: B.owner });
    expect(list.items.map((i) => i.id)).not.toContain(t.id);
    expect(
      await fail(workforce.cancelTask({ id: t.id, idempotencyKey: idem() }, { authData: B.owner })),
    ).toEqual({ status: "not_found", code: "workforce_task_not_found" });
    expect(
      await fail(
        workforce.createTask(
          { idempotencyKey: idem(), shiftId: await shiftFor(A, A.staff), title: "Not yours" },
          { authData: B.owner },
        ),
      ),
    ).toEqual({ status: "not_found", code: "workforce_shift_not_found" });
  });
});
