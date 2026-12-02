import { newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { _resetModuleCache } from "../functions/authz.function";

/*
 * W4, availability and leave with balances: a person replaces their own windows and the windows
 * are checked; leave is requested, approved, declined and cancelled by the right people, once; an
 * approval re-checks the entitlement; a manager decides someone else's request, never their own
 * (unless the only manager); used days come from approved requests; a view-only holder never
 * reads a leave note; one academy never reads another's. The module flag, the staff roll, the
 * manager list and the academy's time zone are stood in for (spies), so the tests need no other
 * service's data. Needs the generated client (`gen:client`) for `workforce`.
 *
 * Dates are fixed in 2031 so the year of a request (and its balance) never depends on the day
 * the tests run; the one request that must already have started is dated from today.
 */

const DAY_MS = 86_400_000;
const dayFromNow = (n: number) => new Date(Date.now() + n * DAY_MS).toISOString().slice(0, 10);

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
  /** A new staff member (coach: `workforce.self` only). */
  person: (name: string) => AuthData;
  /** A manager (`workforce.view`, `.manage`, `.self`). */
  manager: (name: string) => AuthData;
  /** `workforce.view` only: reads everything, writes nothing, has no rota of their own. */
  viewOnly: AuthData;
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
    rootPath: t.rootPath,
    person: (name) => as("coach", name),
    manager: (name) => as("branch_manager", name),
    viewOnly: authAs({
      tenantID: t.tenantId,
      name: "Vera Viewer",
      grants: [{ ...grant("owner", t.rootPath), role: null, permission: "workforce.view" }],
    }),
    guardian: as("guardian", "Sara Parent"),
  };
}

const win = (weekday: number, fromMinute: number, toMinute: number, available = true) => ({
  kind: "weekly" as const,
  weekday,
  fromMinute,
  toMinute,
  available,
});

const saveWindows = (by: AuthData, windows: ReturnType<typeof win>[] | unknown[]) =>
  workforce.saveAvailability(
    { idempotencyKey: idem(), windows: windows as never },
    { authData: by },
  );

const ask = (
  by: AuthData,
  body: {
    fromDate: string;
    toDate: string;
    days: number;
    kind?: "annual" | "sick" | "unpaid" | "other";
    note?: string | null;
  },
) => workforce.requestLeave({ idempotencyKey: idem(), kind: "annual", ...body }, { authData: by });

const approve = (by: AuthData, id: string, note?: string) =>
  workforce.approveLeave({ id, idempotencyKey: idem(), note }, { authData: by });
const decline = (by: AuthData, id: string, note?: string) =>
  workforce.declineLeave({ id, idempotencyKey: idem(), note }, { authData: by });
const cancel = (by: AuthData, id: string) =>
  workforce.cancelLeave({ id, idempotencyKey: idem() }, { authData: by });

const setBalance = (
  by: AuthData,
  staffId: string,
  year: number,
  entitledDays: number,
  kind: "annual" | "sick" | "unpaid" | "other" = "annual",
) =>
  workforce.setLeaveBalance(
    { staffId, idempotencyKey: idem(), year, kind, entitledDays },
    { authData: by },
  );

const mockManagers = (...users: AuthData[]) =>
  vi.mocked(iam.effectiveHolders).mockResolvedValue({ userIds: users.map((u) => u.userID) });

let A: Academy;
let B: Academy;
let mgr: AuthData;
let otherMgr: AuthData;

beforeAll(async () => {
  A = await academy("lva");
  B = await academy("lvb");
  mgr = A.manager("Mona Manager");
  otherMgr = A.manager("Omar Manager");
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
    userIds: req.userIds,
  })) as never);
  vi.spyOn(iam, "effectiveHolders").mockResolvedValue({ userIds: [mgr.userID, otherMgr.userID] });
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: "Asia/Dubai",
    resources: [],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  _resetModuleCache();
  mockManagers(mgr, otherMgr);
});

describe("availability", () => {
  it("a person's windows are replaced as one set, and an empty set clears them", async () => {
    const lina = A.person("Lina");
    const first = await saveWindows(lina, [
      win(1, 540, 1020),
      win(2, 540, 720),
      { kind: "date", onDate: "2031-03-04", fromMinute: 0, toMinute: 1440, available: false },
    ]);
    expect(first.items).toHaveLength(3);
    expect(first.items.every((w) => w.staffId === lina.userID)).toBe(true);

    const second = await saveWindows(lina, [win(3, 600, 900)]);
    expect(second.items).toHaveLength(1);
    expect(second.items[0]).toMatchObject({ kind: "weekly", weekday: 3, fromMinute: 600 });
    expect((await workforce.getAvailability({}, { authData: lina })).items).toHaveLength(1);

    expect((await saveWindows(lina, [])).items).toEqual([]);
    expect((await workforce.getAvailability({}, { authData: lina })).items).toEqual([]);
  });

  it("a replay of the same request does not double the windows", async () => {
    const lina = A.person("Lina");
    const body = { idempotencyKey: idem(), windows: [win(1, 0, 60), win(2, 0, 60)] };
    const one = await workforce.saveAvailability(body, { authData: lina });
    const two = await workforce.saveAvailability(body, { authData: lina });
    expect(two).toEqual(one);
    expect((await workforce.getAvailability({}, { authData: lina })).items).toHaveLength(2);
  });

  it("refuses windows that are not valid, with the registered code", async () => {
    const lina = A.person("Lina");
    const bad = (windows: unknown[]) => fail(saveWindows(lina, windows));
    expect(await bad([win(1, 600, 600)])).toEqual({
      status: "invalid_argument",
      code: "workforce_availability_invalid",
    });
    expect(await bad([{ kind: "weekly", fromMinute: 0, toMinute: 60, available: true }])).toEqual({
      status: "invalid_argument",
      code: "workforce_availability_invalid",
    });
    expect(
      await bad([
        { kind: "date", onDate: "2031-02-30", fromMinute: 0, toMinute: 60, available: true },
      ]),
    ).toEqual({ status: "invalid_argument", code: "workforce_availability_invalid" });
    expect(await bad([win(1, 0, 1441)])).toEqual({
      status: "invalid_argument",
      code: "workforce_availability_invalid",
    });
    expect(await bad([win(1, 540, 720), win(1, 700, 900)])).toEqual({
      status: "invalid_argument",
      code: "workforce_availability_overlap",
    });
    const forty = Array.from({ length: 41 }, (_, i) => win(i % 7, i * 10, i * 10 + 5));
    expect(await bad(forty)).toEqual({
      status: "invalid_argument",
      code: "workforce_availability_invalid",
    });
  });

  it("a refused set leaves the windows as they were", async () => {
    const lina = A.person("Lina");
    await saveWindows(lina, [win(1, 540, 1020)]);
    await fail(saveWindows(lina, [win(1, 540, 720), win(1, 700, 900)]));
    expect((await workforce.getAvailability({}, { authData: lina })).items).toHaveLength(1);
  });

  it("only a viewer or manager reads another person's windows (?staffId)", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    await saveWindows(lina, [win(1, 540, 1020)]);

    expect(
      (await workforce.getAvailability({ staffId: lina.userID }, { authData: mgr })).items,
    ).toHaveLength(1);
    expect(
      (await workforce.getAvailability({ staffId: lina.userID }, { authData: A.viewOnly })).items,
    ).toHaveLength(1);
    // Asking for yourself by id is fine; asking for someone else is not.
    expect(
      (await workforce.getAvailability({ staffId: lina.userID }, { authData: lina })).items,
    ).toHaveLength(1);
    expect(
      await fail(workforce.getAvailability({ staffId: lina.userID }, { authData: omar })),
    ).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    // Without ?staffId everyone reads their own.
    expect((await workforce.getAvailability({}, { authData: omar })).items).toEqual([]);
  });

  it("needs workforce.self to write: a viewer and a guardian are refused", async () => {
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    expect(await fail(saveWindows(A.viewOnly, [win(1, 0, 60)]))).toEqual(refused);
    expect(await fail(saveWindows(A.guardian, [win(1, 0, 60)]))).toEqual(refused);
    expect(await fail(workforce.getAvailability({}, { authData: A.guardian }))).toEqual(refused);
  });

  it("refuses while the module is off", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    expect(await fail(saveWindows(A.person("Lina"), [win(1, 0, 60)]))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
  });

  it("one academy never reads another's windows", async () => {
    const lina = A.person("Lina");
    await saveWindows(lina, [win(1, 540, 1020)]);
    const bMgr = B.manager("Bea Manager");
    expect(
      (await workforce.getAvailability({ staffId: lina.userID }, { authData: bMgr })).items,
    ).toEqual([]);
  });
});

describe("asking for leave", () => {
  it("creates a requested request for the caller, with no balance known yet", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, {
      fromDate: "2031-03-03",
      toDate: "2031-03-07",
      days: 5,
      note: " trip ",
    });
    expect(r).toMatchObject({
      staffId: lina.userID,
      kind: "annual",
      state: "requested",
      days: 5,
      note: "trip",
      decidedBy: null,
      balanceKnown: false,
      remainingDays: null,
    });
    const mine = await workforce.listLeave({}, { authData: lina });
    expect(mine.items.map((x) => x.id)).toEqual([r.id]);
  });

  it("a replay of the same request answers the same request", async () => {
    const lina = A.person("Lina");
    const body = {
      idempotencyKey: idem(),
      kind: "other" as const,
      fromDate: "2031-03-03",
      toDate: "2031-03-04",
      days: 2,
    };
    const one = await workforce.requestLeave(body, { authData: lina });
    const two = await workforce.requestLeave(body, { authData: lina });
    expect(two.id).toBe(one.id);
    expect((await workforce.listLeave({}, { authData: lina })).items).toHaveLength(1);
  });

  it("refuses dates and days that don't fit, with the registered code", async () => {
    const lina = A.person("Lina");
    const dates = { status: "invalid_argument", code: "workforce_leave_dates_invalid" };
    expect(
      await fail(ask(lina, { fromDate: "2031-03-05", toDate: "2031-03-03", days: 1 })),
    ).toEqual(dates);
    expect(
      await fail(ask(lina, { fromDate: "2031-03-03", toDate: "2031-03-05", days: 4 })),
    ).toEqual(dates);
    expect(
      await fail(ask(lina, { fromDate: "2031-03-03", toDate: "2031-03-05", days: 0 })),
    ).toEqual(dates);
    expect(
      await fail(ask(lina, { fromDate: "2031-02-30", toDate: "2031-03-05", days: 1 })),
    ).toEqual(dates);
    expect(
      await fail(
        ask(lina, {
          fromDate: "2031-03-03",
          toDate: "2031-03-04",
          days: 1,
          kind: "holiday" as never,
        }),
      ),
      // Encore's own request validation refuses a kind outside the explicit union before the handler runs,
      // so there is no workforce_* code on it: the status is the contract.
    ).toMatchObject({ status: "invalid_argument" });
    expect(
      await fail(
        ask(lina, { fromDate: "2031-03-03", toDate: "2031-03-04", days: 1, note: "x".repeat(501) }),
      ),
    ).toMatchObject({ status: "invalid_argument" });
    expect((await workforce.listLeave({}, { authData: lina })).items).toEqual([]);
  });

  it("refuses overlap with requested or approved leave, not adjacent days or a declined request", async () => {
    const lina = A.person("Lina");
    const first = await ask(lina, { fromDate: "2031-04-10", toDate: "2031-04-12", days: 3 });
    const overlap = { status: "failed_precondition", code: "workforce_leave_overlap" };
    expect(
      await fail(ask(lina, { fromDate: "2031-04-12", toDate: "2031-04-14", days: 3 })),
    ).toEqual(overlap);
    expect(
      await fail(ask(lina, { fromDate: "2031-04-08", toDate: "2031-04-10", days: 3 })),
    ).toEqual(overlap);
    expect((await ask(lina, { fromDate: "2031-04-13", toDate: "2031-04-14", days: 2 })).state).toBe(
      "requested",
    );
    await approve(mgr, first.id);
    expect(
      await fail(ask(lina, { fromDate: "2031-04-11", toDate: "2031-04-11", days: 1 })),
    ).toEqual(overlap);
    // Another person's leave on the same days is no conflict.
    expect(
      (await ask(A.person("Omar"), { fromDate: "2031-04-10", toDate: "2031-04-12", days: 3 }))
        .state,
    ).toBe("requested");
    // A declined request frees its days.
    const omar = A.person("Omar");
    const declined = await ask(omar, { fromDate: "2031-05-01", toDate: "2031-05-02", days: 2 });
    await decline(mgr, declined.id);
    expect((await ask(omar, { fromDate: "2031-05-01", toDate: "2031-05-02", days: 2 })).state).toBe(
      "requested",
    );
  });

  it("needs workforce.self: a guardian and a view-only holder are refused", async () => {
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    const body = { fromDate: "2031-03-03", toDate: "2031-03-04", days: 1 };
    expect(await fail(ask(A.guardian, body))).toEqual(refused);
    expect(await fail(ask(A.viewOnly, body))).toEqual(refused);
  });

  it("refuses while the module is off", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    expect(
      await fail(ask(A.person("Lina"), { fromDate: "2031-03-03", toDate: "2031-03-04", days: 1 })),
    ).toEqual({ status: "failed_precondition", code: "workforce_module_off" });
  });
});

describe("deciding", () => {
  it("a manager approves: the state, the decider and the note are recorded", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const done = await approve(mgr, r.id, "enjoy");
    expect(done).toMatchObject({
      id: r.id,
      state: "approved",
      decidedBy: mgr.userID,
      decisionNote: "enjoy",
    });
    expect(done.decidedAt).not.toBeNull();
  });

  it("a manager declines with a reason", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const done = await decline(mgr, r.id, "busy week");
    expect(done).toMatchObject({
      state: "declined",
      decisionNote: "busy week",
      decidedBy: mgr.userID,
    });
  });

  it("a request is decided once: a second decision, either way, is aborted", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    await approve(mgr, r.id);
    const closed = { status: "aborted", code: "workforce_leave_closed" };
    expect(await fail(approve(otherMgr, r.id))).toEqual(closed);
    expect(await fail(decline(otherMgr, r.id))).toEqual(closed);
    const d = await ask(lina, { fromDate: "2031-07-02", toDate: "2031-07-03", days: 2 });
    await decline(mgr, d.id);
    expect(await fail(approve(otherMgr, d.id))).toEqual(closed);
  });

  it("a replay of the same decision answers the same, and an unknown id is not found", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const body = { id: r.id, idempotencyKey: idem() };
    const one = await workforce.approveLeave(body, { authData: mgr });
    const two = await workforce.approveLeave(body, { authData: mgr });
    expect(two).toEqual(one);
    expect(await fail(approve(mgr, newPublicId("workforceLeave")))).toEqual({
      status: "not_found",
      code: "workforce_leave_not_found",
    });
    expect(await fail(approve(mgr, "nope"))).toMatchObject({ status: "invalid_argument" });
  });

  it("only workforce.manage decides: staff and view-only holders are refused", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    expect(await fail(approve(lina, r.id))).toEqual(refused);
    expect(await fail(approve(A.person("Omar"), r.id))).toEqual(refused);
    expect(await fail(decline(A.viewOnly, r.id))).toEqual(refused);
    expect(await fail(approve(A.guardian, r.id))).toEqual(refused);
    expect(
      (await workforce.listLeave({}, { authData: mgr })).items.find((x) => x.id === r.id)?.state,
    ).toBe("requested");
  });

  it("a manager can't decide their own request while another manager exists", async () => {
    const r = await ask(mgr, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    expect(await fail(approve(mgr, r.id))).toEqual(refused);
    expect(await fail(decline(mgr, r.id))).toEqual(refused);
    // The other manager can.
    expect((await approve(otherMgr, r.id)).state).toBe("approved");
  });

  it("the only manager may decide their own request", async () => {
    const solo = A.manager("Sol Solo");
    const r = await ask(solo, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    mockManagers(solo);
    expect((await approve(solo, r.id)).state).toBe("approved");
  });

  it("one academy's manager can't decide another academy's request", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    expect(await fail(approve(B.manager("Bea Manager"), r.id))).toEqual({
      status: "not_found",
      code: "workforce_leave_not_found",
    });
  });
});

describe("cancelling", () => {
  it("a person withdraws a requested request, and a second cancel changes nothing", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    expect((await cancel(lina, r.id)).state).toBe("cancelled");
    expect((await cancel(lina, r.id)).state).toBe("cancelled");
    // The days are free again.
    expect((await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 })).state).toBe(
      "requested",
    );
  });

  it("approved leave can be withdrawn before it starts", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    await approve(mgr, r.id);
    expect((await cancel(lina, r.id)).state).toBe("cancelled");
  });

  it("approved leave that has started can't be withdrawn", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: dayFromNow(-3), toDate: dayFromNow(2), days: 4 });
    await approve(mgr, r.id);
    expect(await fail(cancel(lina, r.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_leave_closed",
    });
    expect((await workforce.listLeave({}, { authData: lina })).items[0]?.state).toBe("approved");
  });

  it("a declined request can't be cancelled", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    await decline(mgr, r.id);
    expect(await fail(cancel(lina, r.id))).toEqual({
      status: "aborted",
      code: "workforce_leave_closed",
    });
  });

  it("only the person cancels: someone else's request, even a manager's, is not found", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-06-02", toDate: "2031-06-03", days: 2 });
    const notFound = { status: "not_found", code: "workforce_leave_not_found" };
    expect(await fail(cancel(A.person("Omar"), r.id))).toEqual(notFound);
    expect(await fail(cancel(mgr, r.id))).toEqual(notFound);
    expect(await fail(cancel(B.person("Bea"), r.id))).toEqual(notFound);
  });
});

describe("listing leave", () => {
  it("a person sees their own; a viewer and a manager see everyone's, filtered and paged", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const a1 = await ask(lina, { fromDate: "2031-08-04", toDate: "2031-08-05", days: 2 });
    const a2 = await ask(lina, {
      fromDate: "2031-08-11",
      toDate: "2031-08-12",
      days: 2,
      kind: "unpaid",
    });
    const o1 = await ask(omar, { fromDate: "2031-08-04", toDate: "2031-08-05", days: 2 });
    await approve(mgr, a1.id);

    const own = await workforce.listLeave({}, { authData: lina });
    expect(own.items.map((x) => x.id).sort()).toEqual([a1.id, a2.id].sort());

    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    expect(await fail(workforce.listLeave({ staffId: omar.userID }, { authData: lina }))).toEqual(
      refused,
    );
    expect(
      (await workforce.listLeave({ staffId: lina.userID }, { authData: lina })).items,
    ).toHaveLength(2);

    const all = await workforce.listLeave(
      { from: "2031-08-01", to: "2031-08-31" },
      { authData: A.viewOnly },
    );
    expect(all.items.map((x) => x.id).sort()).toEqual([a1.id, a2.id, o1.id].sort());
    const approved = await workforce.listLeave(
      { state: "approved", staffId: lina.userID },
      { authData: mgr },
    );
    expect(approved.items.map((x) => x.id)).toEqual([a1.id]);
    const unpaid = await workforce.listLeave(
      { kind: "unpaid", staffId: lina.userID },
      { authData: mgr },
    );
    expect(unpaid.items.map((x) => x.id)).toEqual([a2.id]);

    // Newest first, one at a time.
    const p1 = await workforce.listLeave({ staffId: lina.userID, limit: 1 }, { authData: mgr });
    expect(p1.items.map((x) => x.id)).toEqual([a2.id]);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = await workforce.listLeave(
      { staffId: lina.userID, limit: 1, cursor: p1.nextCursor! },
      { authData: mgr },
    );
    expect(p2.items.map((x) => x.id)).toEqual([a1.id]);
    expect(p2.nextCursor).toBeNull();
  });

  it("refuses an unknown state or kind, a bad date and a bad cursor", async () => {
    const bad = { status: "invalid_argument", code: "workforce_invalid_argument" };
    expect(await fail(workforce.listLeave({ state: "maybe" }, { authData: mgr }))).toEqual(bad);
    expect(await fail(workforce.listLeave({ kind: "holiday" }, { authData: mgr }))).toEqual(bad);
    expect(await fail(workforce.listLeave({ from: "2031-02-30" }, { authData: mgr }))).toEqual(bad);
    expect(await fail(workforce.listLeave({ to: "soon" }, { authData: mgr }))).toEqual(bad);
    expect(await fail(workforce.listLeave({ cursor: "garbage" }, { authData: mgr }))).toEqual({
      status: "invalid_argument",
      code: "workforce_invalid_cursor",
    });
  });

  it("a view-only holder never reads a leave note; the person and the managers do", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, {
      fromDate: "2031-09-01",
      toDate: "2031-09-02",
      days: 2,
      kind: "sick",
      note: "migraine",
    });
    await decline(mgr, r.id, "bring a letter");

    const seen = async (by: AuthData) =>
      (await workforce.listLeave({ staffId: lina.userID }, { authData: by })).items.find(
        (x) => x.id === r.id,
      )!;
    expect(await seen(A.viewOnly)).toMatchObject({ kind: "sick", note: null, decisionNote: null });
    expect(await seen(mgr)).toMatchObject({ note: "migraine", decisionNote: "bring a letter" });
    expect(await seen(lina)).toMatchObject({ note: "migraine", decisionNote: "bring a letter" });
  });

  it("one academy never reads another's leave", async () => {
    const lina = A.person("Lina");
    await ask(lina, { fromDate: "2031-09-08", toDate: "2031-09-09", days: 2 });
    const bMgr = B.manager("Bea Manager");
    expect((await workforce.listLeave({ staffId: lina.userID }, { authData: bMgr })).items).toEqual(
      [],
    );
    expect((await workforce.listLeave({}, { authData: bMgr })).items).toEqual([]);
  });
});

describe("balances", () => {
  it("a manager sets the entitlement; used days come from approved requests only", async () => {
    const lina = A.person("Lina");
    const set = await setBalance(mgr, lina.userID, 2031, 10);
    expect(set).toMatchObject({
      staffId: lina.userID,
      year: 2031,
      kind: "annual",
      entitledDays: 10,
      usedDays: 0,
      remainingDays: 10,
      setBy: mgr.userID,
    });

    const r = await ask(lina, { fromDate: "2031-10-06", toDate: "2031-10-10", days: 5 });
    expect(r).toMatchObject({ balanceKnown: true, remainingDays: 10 });
    // Requested days are not used yet.
    expect((await workforce.listLeaveBalances({}, { authData: lina })).items[0]).toMatchObject({
      usedDays: 0,
      remainingDays: 10,
    });
    await approve(mgr, r.id);
    expect((await workforce.listLeaveBalances({}, { authData: lina })).items[0]).toMatchObject({
      entitledDays: 10,
      usedDays: 5,
      remainingDays: 5,
    });

    // A declined or cancelled request is never used.
    const d = await ask(lina, { fromDate: "2031-10-13", toDate: "2031-10-14", days: 2 });
    await decline(mgr, d.id);
    expect((await workforce.listLeaveBalances({}, { authData: lina })).items[0]?.usedDays).toBe(5);

    // Setting it again changes the same entitlement, not a second one.
    const again = await setBalance(mgr, lina.userID, 2031, 12);
    expect(again).toMatchObject({ entitledDays: 12, usedDays: 5, remainingDays: 7 });
    expect((await workforce.listLeaveBalances({}, { authData: lina })).items).toHaveLength(1);
  });

  it("annual leave over the remaining days is refused; within them it is allowed", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 10);
    const first = await ask(lina, { fromDate: "2031-10-06", toDate: "2031-10-12", days: 6 });
    await approve(mgr, first.id);
    expect(
      await fail(ask(lina, { fromDate: "2031-10-20", toDate: "2031-10-24", days: 5 })),
    ).toEqual({
      status: "failed_precondition",
      code: "workforce_leave_balance_exceeded",
    });
    const fits = await ask(lina, { fromDate: "2031-10-20", toDate: "2031-10-23", days: 4 });
    expect(fits).toMatchObject({ state: "requested", balanceKnown: true, remainingDays: 4 });
  });

  it("only annual leave is held to the entitlement; sick leave is always allowed", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 1);
    expect(
      (await ask(lina, { fromDate: "2031-11-03", toDate: "2031-11-07", days: 5, kind: "sick" }))
        .balanceKnown,
    ).toBe(false);
  });

  it("with no entitlement set annual leave is allowed and says the balance is unknown", async () => {
    const lina = A.person("Lina");
    const r = await ask(lina, { fromDate: "2031-11-03", toDate: "2031-11-12", days: 8 });
    expect(r).toMatchObject({ state: "requested", balanceKnown: false, remainingDays: null });
  });

  it("an approval re-checks the entitlement: the second of two requests can't overdraw it", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 10);
    const r1 = await ask(lina, { fromDate: "2031-03-03", toDate: "2031-03-10", days: 6 });
    const r2 = await ask(lina, { fromDate: "2031-03-17", toDate: "2031-03-24", days: 6 });
    // Both fit while nothing is approved.
    expect([r1.state, r2.state]).toEqual(["requested", "requested"]);
    expect((await approve(mgr, r1.id)).state).toBe("approved");
    expect(await fail(approve(mgr, r2.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_leave_balance_exceeded",
    });
    const rows = (await workforce.listLeave({ staffId: lina.userID }, { authData: mgr })).items;
    expect(rows.find((x) => x.id === r2.id)?.state).toBe("requested");
    // Declining it is still possible.
    expect((await decline(mgr, r2.id)).state).toBe("declined");
  });

  it("two approvals at once can't both spend the last days", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 10);
    const r1 = await ask(lina, { fromDate: "2031-03-03", toDate: "2031-03-10", days: 6 });
    const r2 = await ask(lina, { fromDate: "2031-03-17", toDate: "2031-03-24", days: 6 });
    const results = await Promise.all([fail(approve(mgr, r1.id)), fail(approve(otherMgr, r2.id))]);
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
    expect(results.find((r) => r.status !== "ok")).toEqual({
      status: "failed_precondition",
      code: "workforce_leave_balance_exceeded",
    });
    expect((await workforce.listLeaveBalances({}, { authData: lina })).items[0]?.usedDays).toBe(6);
  });

  it("a request across New Year is split in proportion between the two years", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 1);
    await setBalance(mgr, lina.userID, 2032, 10);
    // 29 Dec to 2 Jan, five days: three in 2031, two in 2032. 2031 has one day only.
    expect(
      await fail(ask(lina, { fromDate: "2031-12-29", toDate: "2032-01-02", days: 5 })),
    ).toEqual({
      status: "failed_precondition",
      code: "workforce_leave_balance_exceeded",
    });
    await setBalance(mgr, lina.userID, 2031, 3);
    const r = await ask(lina, { fromDate: "2031-12-29", toDate: "2032-01-02", days: 5 });
    expect(r.balanceKnown).toBe(true);
    await approve(mgr, r.id);
    const used = new Map(
      (await workforce.listLeaveBalances({}, { authData: lina })).items.map((b) => [
        b.year,
        b.usedDays,
      ]),
    );
    expect(used.get(2031)).toBe(3);
    expect(used.get(2032)).toBe(2);
  });

  it("only workforce.manage sets an entitlement, and only for current staff", async () => {
    const lina = A.person("Lina");
    const refused = { status: "permission_denied", code: "workforce_missing_permission" };
    expect(await fail(setBalance(lina, lina.userID, 2031, 30))).toEqual(refused);
    expect(await fail(setBalance(A.viewOnly, lina.userID, 2031, 30))).toEqual(refused);
    expect(await fail(setBalance(A.guardian, lina.userID, 2031, 30))).toEqual(refused);

    vi.mocked(iam.activeStaff).mockResolvedValueOnce({ userIds: [] });
    expect(await fail(setBalance(mgr, lina.userID, 2031, 30))).toEqual({
      status: "not_found",
      code: "workforce_staff_not_found",
    });
  });

  it("refuses an entitlement that is not whole days, or a year or kind that is not valid", async () => {
    const lina = A.person("Lina");
    const bad = { status: "invalid_argument", code: "workforce_invalid_argument" };
    expect(await fail(setBalance(mgr, lina.userID, 2031, -1))).toEqual(bad);
    expect(await fail(setBalance(mgr, lina.userID, 2031, 1.5))).toEqual(bad);
    expect(await fail(setBalance(mgr, lina.userID, 2031, 400))).toEqual(bad);
    expect(await fail(setBalance(mgr, lina.userID, 1999, 10))).toEqual(bad);
    // Encore's own request validation refuses a kind outside the explicit union before the handler
    // runs, so there is no workforce_* code on it: the status is the contract (as for a request).
    expect(await fail(setBalance(mgr, lina.userID, 2031, 10, "holiday" as never))).toMatchObject({
      status: "invalid_argument",
    });
    expect(await fail(setBalance(mgr, "not-a-user", 2031, 10))).toMatchObject({
      status: "invalid_argument",
    });
  });

  it("a person sees only their own balances; a viewer and a manager see all, with paging", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    await setBalance(mgr, lina.userID, 2031, 20);
    await setBalance(mgr, lina.userID, 2032, 21);
    await setBalance(mgr, omar.userID, 2031, 22, "sick");

    const own = await workforce.listLeaveBalances({}, { authData: lina });
    expect(own.items.map((b) => b.staffId)).toEqual([lina.userID, lina.userID]);
    expect(own.items.map((b) => b.entitledDays).sort()).toEqual([20, 21]);
    expect(
      await fail(workforce.listLeaveBalances({ staffId: omar.userID }, { authData: lina })),
    ).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect(
      (await workforce.listLeaveBalances({ staffId: lina.userID, year: 2032 }, { authData: lina }))
        .items,
    ).toHaveLength(1);

    const everyone = await workforce.listLeaveBalances(
      { year: 2031, kind: "sick" },
      { authData: A.viewOnly },
    );
    expect(everyone.items.some((b) => b.staffId === omar.userID && b.kind === "sick")).toBe(true);

    const page1 = await workforce.listLeaveBalances(
      { staffId: lina.userID, limit: 1 },
      { authData: mgr },
    );
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await workforce.listLeaveBalances(
      { staffId: lina.userID, limit: 1, cursor: page1.nextCursor! },
      { authData: mgr },
    );
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items[0]?.year).not.toBe(page1.items[0]?.year);
  });

  it("refuses a year out of range and an unknown kind", async () => {
    const bad = { status: "invalid_argument", code: "workforce_invalid_argument" };
    expect(await fail(workforce.listLeaveBalances({ year: 1900 }, { authData: mgr }))).toEqual(bad);
    expect(await fail(workforce.listLeaveBalances({ kind: "holiday" }, { authData: mgr }))).toEqual(
      bad,
    );
  });

  it("one academy never reads or sets another's balances", async () => {
    const lina = A.person("Lina");
    await setBalance(mgr, lina.userID, 2031, 15);
    const bMgr = B.manager("Bea Manager");
    expect(
      (await workforce.listLeaveBalances({ staffId: lina.userID }, { authData: bMgr })).items,
    ).toEqual([]);
    // B sets its own entitlement for the same user id: A's row is untouched.
    await setBalance(bMgr, lina.userID, 2031, 99);
    expect(
      (await workforce.listLeaveBalances({}, { authData: lina })).items.map((b) => b.entitledDays),
    ).toEqual([15]);
  });

  it("refuses while the module is off", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    expect(await fail(workforce.listLeaveBalances({}, { authData: mgr }))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
  });
});
