import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, settings, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { _resetModuleCache } from "../functions/authz.function";
import {
  AssignmentRow,
  LeaveRequestRow,
  ShiftRow,
  SwapRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * W3, shift swaps and cover offers: who may ask, accept, decline, cancel, approve and reject; the
 * move is made in one transaction with the taker re-checked; an exchange swaps both shifts; with
 * approval switched off an accept completes the move; competing requests are closed with it; a
 * stale decision is `aborted`; one academy never reads another's. The module flag, the staff roll
 * and the academy's time zone are stood in for (spies), so the tests need no other service's data.
 * Needs the generated client (`gen:client`) for `workforce`.
 */

const MIN = 60_000;
const DAY = 1440;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const VENUE = newPublicId("resource");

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
  /** A new staff member (coach: `workforce.self`), with no shifts, leave or availability. */
  person: (name: string) => AuthData;
  guardian: AuthData;
}

async function academy(prefix: string, needApproval: boolean): Promise<Academy> {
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
  const owner = as("owner", "Olivia Owner");
  // Set before the academy's first read: the settings are cached per academy.
  if (!needApproval)
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "workforce.swaps.needApproval",
        value: false,
      },
      { authData: owner },
    );
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner,
    person: (name) => as("coach", name),
    guardian: as("guardian", "Sara Parent"),
  };
}

/** A shift, written straight to the tables (the rota is not under test), with `who` live on it. */
async function shiftFor(
  w: Academy,
  who: AuthData | null,
  opts: { startsInMin: number; lengthMin?: number; status?: string } = { startsInMin: DAY },
): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(opts.startsInMin);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + (opts.lengthMin ?? 240) * MIN),
      status: opts.status ?? (who ? "assigned" : "open"),
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    // The shift first: shiftId is a scalar public-id column, so the ORM does not order the two inserts.
    await em.flush();
    if (who)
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
  });
  return id;
}

/** Who is live on a shift now. */
async function holders(w: Academy, shiftId: string): Promise<string[]> {
  const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(AssignmentRow, { shiftId: shiftId as never, status: { $ne: "released" } }),
  );
  return rows.map((r) => r.staffId as string).sort();
}

async function swapRow(w: Academy, id: string) {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(SwapRow, { id: id as never }),
  );
}

async function approvedLeave(w: Academy, who: AuthData): Promise<void> {
  const now = new Date();
  const date = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * DAY * MIN).toISOString().slice(0, 10);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(LeaveRequestRow, {
      id: newPublicId("workforceLeave") as never,
      tenantId: w.tenantId as never,
      staffId: who.userID as never,
      kind: "annual",
      fromDate: date(-2),
      toDate: date(40),
      days: 10,
      note: null,
      state: "approved",
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
}

const ask = (
  w: Academy,
  by: AuthData,
  body: {
    shiftId: string;
    kind: string;
    toStaffId?: string | null;
    offeredShiftId?: string | null;
    reason?: string | null;
  },
) => workforce.askSwap({ idempotencyKey: idem(), ...body }, { authData: by });

const act =
  (verb: "accept" | "decline" | "cancel" | "approve" | "reject") =>
  (by: AuthData, id: string, extra: { expectedState?: string; decisionNote?: string } = {}) => {
    const req = { id, idempotencyKey: idem(), ...extra };
    const as = { authData: by };
    switch (verb) {
      case "accept":
        return workforce.acceptSwap(req, as);
      case "decline":
        return workforce.declineSwap(req, as);
      case "cancel":
        return workforce.cancelSwap(req, as);
      case "approve":
        return workforce.approveSwap(req, as);
      case "reject":
        return workforce.rejectSwap(req, as);
    }
  };
const accept = act("accept");
const decline = act("decline");
const cancel = act("cancel");
const approve = act("approve");
const reject = act("reject");

let A: Academy;
/** Approval switched off: an accept completes the move. */
let B: Academy;
let C: Academy;
/** A clean academy for the paging tests: nothing else asks in it. */
let D: Academy;

beforeAll(async () => {
  A = await academy("swa", true);
  B = await academy("swb", false);
  C = await academy("swc", true);
  D = await academy("swd", true);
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
    timeZone: "Asia/Dubai",
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null }],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => _resetModuleCache());

describe("who may ask", () => {
  it("needs workforce.self: a guardian is refused", async () => {
    const r = await fail(
      ask(A, A.guardian, { shiftId: newPublicId("workforceShift"), kind: "cover" }),
    );
    expect(r).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
  });

  it("refuses while the module is off for the academy", async () => {
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    const lina = A.person("Lina");
    const r = await fail(ask(A, lina, { shiftId: await shiftFor(A, lina), kind: "cover" }));
    expect(r).toEqual({ status: "failed_precondition", code: "workforce_module_off" });
  });

  it("only the shift's current assignee may ask; the asker is the caller, never a field", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    expect(await fail(ask(A, omar, { shiftId, kind: "cover" }))).toEqual({
      status: "permission_denied",
      code: "workforce_not_assigned",
    });
    const own = await ask(A, lina, { shiftId, kind: "cover" });
    expect(own).toMatchObject({ fromStaffId: lina.userID, state: "asked", toStaffId: null });
  });

  it("a shift that started or was cancelled can't be swapped; an unknown shift is not found", async () => {
    const lina = A.person("Lina");
    const started = await shiftFor(A, lina, { startsInMin: -30 });
    expect(await fail(ask(A, lina, { shiftId: started, kind: "cover" }))).toEqual({
      status: "failed_precondition",
      code: "workforce_shift_in_past",
    });
    const cancelled = await shiftFor(A, lina, { startsInMin: 2 * DAY, status: "cancelled" });
    expect(await fail(ask(A, lina, { shiftId: cancelled, kind: "cover" }))).toEqual({
      status: "failed_precondition",
      code: "workforce_shift_cancelled",
    });
    expect(
      (await fail(ask(A, lina, { shiftId: newPublicId("workforceShift"), kind: "cover" }))).code,
    ).toBe("workforce_shift_not_found");
  });

  it("a swap needs a taker; only a swap offers a shift; no asking yourself; unknown kind", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const other = await shiftFor(A, omar, { startsInMin: 3 * DAY });
    expect((await fail(ask(A, lina, { shiftId, kind: "swap" }))).status).toBe("invalid_argument");
    expect(
      (await fail(ask(A, lina, { shiftId, kind: "cover", offeredShiftId: other }))).status,
    ).toBe("invalid_argument");
    expect(
      (await fail(ask(A, lina, { shiftId, kind: "swap", toStaffId: lina.userID }))).status,
    ).toBe("invalid_argument");
    expect((await fail(ask(A, lina, { shiftId, kind: "trade" }))).status).toBe("invalid_argument");
    expect((await fail(ask(A, lina, { shiftId, kind: "swap", toStaffId: "not-an-id" }))).code).toBe(
      "workforce_invalid_id",
    );
  });

  it("the shift offered in exchange must be the taker's own, ahead of us", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const notOmars = await shiftFor(A, A.person("Nour"), { startsInMin: 3 * DAY });
    expect(
      await fail(
        ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID, offeredShiftId: notOmars }),
      ),
    ).toEqual({
      status: "failed_precondition",
      code: "workforce_swap_offered_shift_invalid",
    });
  });

  it("one live request per shift and kind; a cover and a swap may both be live", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    await ask(A, lina, { shiftId, kind: "cover" });
    expect(await fail(ask(A, lina, { shiftId, kind: "cover" }))).toEqual({
      status: "failed_precondition",
      code: "workforce_swap_not_allowed",
    });
    const named = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect(named.kind).toBe("swap");
  });

  it("an idempotent retry asks once", async () => {
    const lina = A.person("Lina");
    const shiftId = await shiftFor(A, lina);
    const key = idem();
    const one = await workforce.askSwap(
      { idempotencyKey: key, shiftId, kind: "cover" },
      { authData: lina },
    );
    const two = await workforce.askSwap(
      { idempotencyKey: key, shiftId, kind: "cover" },
      { authData: lina },
    );
    expect(two.id).toBe(one.id);
  });
});

describe("accept, then a manager approves (approval needed)", () => {
  it("a named taker accepts: nothing moves until a manager approves", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, {
      shiftId,
      kind: "cover",
      toStaffId: omar.userID,
      reason: "Dentist",
    });
    const accepted = await accept(omar, asked.id);
    expect(accepted).toMatchObject({
      state: "accepted",
      toStaffId: omar.userID,
      respondedBy: omar.userID,
      decidedBy: null,
    });
    expect(await holders(A, shiftId)).toEqual([lina.userID]);

    const done = await approve(A.owner, asked.id, { decisionNote: "Fine" });
    expect(done).toMatchObject({
      state: "approved",
      decidedBy: A.owner.userID,
      decisionNote: "Fine",
    });
    expect(await holders(A, shiftId)).toEqual([omar.userID]);
  });

  it("an open offer is accepted by any eligible staff member, who becomes its taker; never the asker", async () => {
    const lina = A.person("Lina");
    const nour = A.person("Nour");
    const shiftId = await shiftFor(A, lina);
    const open = await ask(A, lina, { shiftId, kind: "cover" });
    expect(await fail(accept(lina, open.id))).toEqual({
      status: "permission_denied",
      code: "workforce_swap_not_yours",
    });
    const accepted = await accept(nour, open.id);
    expect(accepted).toMatchObject({ state: "accepted", toStaffId: nour.userID });
    await approve(A.owner, open.id);
    expect(await holders(A, shiftId)).toEqual([nour.userID]);
  });

  it("a named request is not found by anyone but its taker; an open offer can't be declined away", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const named = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect((await fail(accept(A.person("Nour"), named.id))).code).toBe("workforce_swap_not_found");
    expect((await fail(decline(A.person("Nour"), named.id))).code).toBe("workforce_swap_not_found");

    const shiftTwo = await shiftFor(A, lina, { startsInMin: 3 * DAY });
    const open = await ask(A, lina, { shiftId: shiftTwo, kind: "cover" });
    const passed = await decline(A.person("Nour"), open.id);
    expect(passed.state).toBe("asked");
    expect((await accept(omar, open.id)).state).toBe("accepted");
  });

  it("the named taker declines; the request is then closed", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect((await decline(omar, asked.id)).state).toBe("declined");
    expect(await fail(accept(omar, asked.id))).toEqual({
      status: "aborted",
      code: "workforce_swap_closed",
    });
    expect(await holders(A, shiftId)).toEqual([lina.userID]);
  });

  it("the asker cancels (asked or accepted); the asked person can't", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect(await fail(cancel(omar, asked.id))).toEqual({
      status: "permission_denied",
      code: "workforce_swap_not_yours",
    });
    expect((await fail(cancel(A.person("Nour"), asked.id))).code).toBe("workforce_swap_not_found");
    await accept(omar, asked.id);
    expect((await cancel(lina, asked.id)).state).toBe("cancelled");
    // Free again: a new request on the same shift is allowed.
    expect((await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID })).state).toBe(
      "asked",
    );
  });

  it("a manager approves only an accepted request, and only a manager", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect(await fail(approve(A.owner, asked.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_swap_not_allowed",
    });
    await accept(omar, asked.id);
    expect(await fail(approve(omar, asked.id))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect(await fail(reject(lina, asked.id))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
  });

  it("a manager rejects an asked or accepted request; the shift stays with the asker", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    await accept(omar, asked.id);
    const rejected = await reject(A.owner, asked.id, { decisionNote: "Short staffed" });
    expect(rejected).toMatchObject({ state: "rejected", decidedBy: A.owner.userID });
    expect(await holders(A, shiftId)).toEqual([lina.userID]);
    expect((await fail(approve(A.owner, asked.id))).status).toBe("aborted");
  });

  it("a stale decision is aborted: expectedState must match, and two decisions can't both win", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    await accept(omar, asked.id);
    expect(await fail(approve(A.owner, asked.id, { expectedState: "asked" }))).toEqual({
      status: "aborted",
      code: "workforce_swap_already_decided",
    });
    expect((await fail(accept(omar, asked.id))).code).toBe("workforce_swap_already_decided");
    expect((await fail(approve(A.owner, asked.id, { expectedState: "bogus" }))).status).toBe(
      "invalid_argument",
    );
    const results = await Promise.all([
      fail(approve(A.owner, asked.id)),
      fail(reject(A.owner, asked.id)),
    ]);
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
    expect(results.filter((r) => r.status === "aborted")).toHaveLength(1);
  });
});

describe("an exchange", () => {
  it("swaps both shifts in one go", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const mine = await shiftFor(A, lina, { startsInMin: 2 * DAY });
    const theirs = await shiftFor(A, omar, { startsInMin: 4 * DAY });
    const asked = await ask(A, lina, {
      shiftId: mine,
      kind: "swap",
      toStaffId: omar.userID,
      offeredShiftId: theirs,
    });
    expect(asked.offeredShiftId).toBe(theirs);
    await accept(omar, asked.id);
    const done = await approve(A.owner, asked.id);
    expect(done.state).toBe("approved");
    expect(await holders(A, mine)).toEqual([omar.userID]);
    expect(await holders(A, theirs)).toEqual([lina.userID]);
  });

  it("is refused at approval when the asker can no longer work the shift they take", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const mine = await shiftFor(A, lina, { startsInMin: 2 * DAY });
    const theirs = await shiftFor(A, omar, { startsInMin: 5 * DAY });
    const asked = await ask(A, lina, {
      shiftId: mine,
      kind: "swap",
      toStaffId: omar.userID,
      offeredShiftId: theirs,
    });
    await accept(omar, asked.id);
    // Lina books a clashing shift in between.
    await shiftFor(A, lina, { startsInMin: 5 * DAY + 60 });
    expect(await fail(approve(A.owner, asked.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_taker_has_overlap",
    });
    expect(await holders(A, mine)).toEqual([lina.userID]);
    expect(await holders(A, theirs)).toEqual([omar.userID]);
    expect((await swapRow(A, asked.id)).state).toBe("accepted");
  });
});

describe("the taker must be able to work the shift", () => {
  it("refuses a taker on approved leave", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    await approvedLeave(A, omar);
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect(await fail(accept(omar, asked.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_taker_on_leave",
    });
    expect((await swapRow(A, asked.id)).state).toBe("asked");
  });

  it("refuses a taker with an overlapping shift, and one already on the shift", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina, { startsInMin: 2 * DAY });
    await shiftFor(A, omar, { startsInMin: 2 * DAY + 60 });
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    expect(await fail(accept(omar, asked.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_taker_has_overlap",
    });
    // A leave that starts after the request was accepted is caught again at approval.
    const lina2 = A.person("Lina Two");
    const nour = A.person("Nour");
    const second = await shiftFor(A, lina2, { startsInMin: 3 * DAY });
    const open = await ask(A, lina2, { shiftId: second, kind: "cover" });
    await accept(nour, open.id);
    await approvedLeave(A, nour);
    expect((await fail(approve(A.owner, open.id))).code).toBe("workforce_taker_on_leave");
    expect(await holders(A, second)).toEqual([lina2.userID]);
  });

  it("a shift that started expires the request: nobody can accept or approve it", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina, { startsInMin: 5 });
    const asked = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const shift = await em.findOneOrFail(ShiftRow, { id: shiftId as never });
      shift.startsAt = minutesFromNow(-10);
      await em.flush();
    });
    expect(await fail(accept(omar, asked.id))).toEqual({
      status: "failed_precondition",
      code: "workforce_swap_closed",
    });
    expect((await swapRow(A, asked.id)).state).toBe("expired");
    expect(await holders(A, shiftId)).toEqual([lina.userID]);
  });
});

describe("approval switched off", () => {
  it("an accept completes the move at once and records who responded", async () => {
    const lina = B.person("Lina");
    const omar = B.person("Omar");
    const shiftId = await shiftFor(B, lina);
    const asked = await ask(B, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    const done = await accept(omar, asked.id);
    expect(done).toMatchObject({
      state: "approved",
      respondedBy: omar.userID,
      decidedBy: null,
      decidedAt: null,
    });
    expect(await holders(B, shiftId)).toEqual([omar.userID]);
    // No manager was involved: the rota records no one as having assigned the new place.
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.find(AssignmentRow, { shiftId: shiftId as never, staffId: omar.userID as never }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.assignedBy ?? null).toBeNull();
  });

  it("is still refused for a taker who can't work the shift, and the shift stays put", async () => {
    const lina = B.person("Lina");
    const omar = B.person("Omar");
    const shiftId = await shiftFor(B, lina);
    await approvedLeave(B, omar);
    const asked = await ask(B, lina, { shiftId, kind: "cover" });
    expect((await fail(accept(omar, asked.id))).code).toBe("workforce_taker_on_leave");
    expect(await holders(B, shiftId)).toEqual([lina.userID]);
    expect((await swapRow(B, asked.id)).state).toBe("asked");
  });

  it("other live requests on the shift are cancelled with the move", async () => {
    const lina = B.person("Lina");
    const omar = B.person("Omar");
    const nour = B.person("Nour");
    const shiftId = await shiftFor(B, lina);
    const open = await ask(B, lina, { shiftId, kind: "cover" });
    const named = await ask(B, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    await accept(omar, named.id);
    expect((await swapRow(B, open.id)).state).toBe("cancelled");
    expect(await fail(accept(nour, open.id))).toEqual({
      status: "aborted",
      code: "workforce_swap_closed",
    });
  });
});

describe("the list", () => {
  it("a manager sees every request, filtered by state and shift, and paged", async () => {
    const lina = C.person("Lina");
    const omar = C.person("Omar");
    const s1 = await shiftFor(C, lina, { startsInMin: 2 * DAY });
    const s2 = await shiftFor(C, lina, { startsInMin: 4 * DAY });
    const s3 = await shiftFor(C, lina, { startsInMin: 6 * DAY });
    const r1 = await ask(C, lina, { shiftId: s1, kind: "swap", toStaffId: omar.userID });
    const r2 = await ask(C, lina, { shiftId: s2, kind: "swap", toStaffId: omar.userID });
    const r3 = await ask(C, lina, { shiftId: s3, kind: "cover" });
    await decline(omar, r1.id);

    const all = await workforce.listSwaps({}, { authData: C.owner });
    expect(all.items.map((i) => i.id)).toEqual([r3.id, r2.id, r1.id]);
    expect(
      (await workforce.listSwaps({ state: "declined" }, { authData: C.owner })).items.map(
        (i) => i.id,
      ),
    ).toEqual([r1.id]);
    expect(
      (await workforce.listSwaps({ shiftId: s2 }, { authData: C.owner })).items.map((i) => i.id),
    ).toEqual([r2.id]);

    const window = await workforce.listSwaps(
      {
        from: minutesFromNow(3 * DAY).toISOString(),
        to: minutesFromNow(5 * DAY).toISOString(),
      },
      { authData: C.owner },
    );
    expect(window.items.map((i) => i.id)).toEqual([r2.id]);

    const first = await workforce.listSwaps({ limit: 2 }, { authData: C.owner });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const rest = await workforce.listSwaps(
      { limit: 2, cursor: first.nextCursor! },
      { authData: C.owner },
    );
    expect(rest.items.map((i) => i.id)).toEqual([r1.id]);
    expect(rest.nextCursor).toBeNull();
    expect((await fail(workforce.listSwaps({ cursor: "nope" }, { authData: C.owner }))).code).toBe(
      "workforce_invalid_cursor",
    );
    expect(
      (await fail(workforce.listSwaps({ state: "weird" }, { authData: C.owner }))).status,
    ).toBe("invalid_argument");
  });

  it("a staff member sees their own requests and the open offers they could take, not their own offer", async () => {
    // An academy of its own: the manager test above leaves an open cover offer in C that a free
    // staff member here could take, and it would be listed too.
    const E = await academy("swe", true);
    const lina = E.person("Lina");
    const omar = E.person("Omar");
    const nour = E.person("Nour");
    const busy = E.person("Busy");
    const shift = await shiftFor(E, lina, { startsInMin: 8 * DAY });
    const open = await ask(E, lina, { shiftId: shift, kind: "cover" });
    const toOmar = await ask(E, lina, {
      shiftId: await shiftFor(E, lina, { startsInMin: 9 * DAY }),
      kind: "swap",
      toStaffId: omar.userID,
    });

    const idsFor = async (who: AuthData) =>
      (await workforce.listSwaps({}, { authData: who })).items.map((i) => i.id).sort();
    expect(await idsFor(lina)).toEqual([open.id, toOmar.id].sort());
    expect(await idsFor(omar)).toEqual([open.id, toOmar.id].sort());
    // Nour is free: she sees the open offer, not the request named for Omar.
    expect(await idsFor(nour)).toEqual([open.id]);
    // Someone with a clashing shift can't take the offer, so it isn't listed.
    await shiftFor(E, busy, { startsInMin: 8 * DAY + 30 });
    expect(await idsFor(busy)).toEqual([]);
    // A guardian has no access to the list at all.
    expect((await fail(workforce.listSwaps({}, { authData: E.guardian }))).status).toBe(
      "permission_denied",
    );
  });
});

describe("one academy never reads another's", () => {
  it("B's staff and manager see nothing of A's requests and get not_found for each", async () => {
    const lina = A.person("Lina");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "cover" });
    expect(
      (await workforce.listSwaps({}, { authData: C.owner })).items.map((i) => i.id),
    ).not.toContain(asked.id);
    expect((await fail(approve(C.owner, asked.id))).code).toBe("workforce_swap_not_found");
    expect((await fail(reject(C.owner, asked.id))).code).toBe("workforce_swap_not_found");
    expect((await fail(accept(C.person("Nour"), asked.id))).code).toBe("workforce_swap_not_found");
    expect((await fail(cancel(C.person("Nour"), asked.id))).code).toBe("workforce_swap_not_found");
    expect((await swapRow(A, asked.id)).state).toBe("asked");
  });
});

describe("a manager can't decide their own request", () => {
  it("the asker or the taker who is also a manager is refused; another manager approves", async () => {
    const omar = A.person("Omar");
    const other = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      name: "Max Manager",
    });
    // The owner holds a shift herself (owners have workforce.self) and asks Omar to cover it.
    const shiftId = await shiftFor(A, A.owner);
    const asked = await ask(A, A.owner, { shiftId, kind: "cover", toStaffId: omar.userID });
    await accept(omar, asked.id);
    expect(await fail(approve(A.owner, asked.id))).toEqual({
      status: "permission_denied",
      code: "workforce_swap_not_allowed",
    });
    expect(await fail(reject(A.owner, asked.id))).toEqual({
      status: "permission_denied",
      code: "workforce_swap_not_allowed",
    });
    expect((await approve(other, asked.id)).state).toBe("approved");
    expect(await holders(A, shiftId)).toEqual([omar.userID]);

    // The same when the manager is the taker.
    const lina = A.person("Lina");
    const second = await shiftFor(A, lina, { startsInMin: 3 * DAY });
    const toOwner = await ask(A, lina, {
      shiftId: second,
      kind: "cover",
      toStaffId: A.owner.userID,
    });
    await accept(A.owner, toOwner.id);
    expect((await fail(approve(A.owner, toOwner.id))).code).toBe("workforce_swap_not_allowed");
    expect((await approve(other, toOwner.id)).state).toBe("approved");
  });

  it("approval needs both people to be staff now", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina);
    const asked = await ask(A, lina, { shiftId, kind: "cover", toStaffId: omar.userID });
    await accept(omar, asked.id);
    vi.mocked(iam.activeStaff).mockResolvedValueOnce({ userIds: [lina.userID] } as never);
    expect(await fail(approve(A.owner, asked.id))).toEqual({
      status: "not_found",
      code: "workforce_staff_not_found",
    });
    expect(await holders(A, shiftId)).toEqual([lina.userID]);
    expect((await approve(A.owner, asked.id)).state).toBe("approved");
  });

  it("with no approval step the accept needs both people to be staff too", async () => {
    const lina = B.person("Lina");
    const omar = B.person("Omar");
    const shiftId = await shiftFor(B, lina);
    const asked = await ask(B, lina, { shiftId, kind: "cover", toStaffId: omar.userID });
    vi.mocked(iam.activeStaff).mockResolvedValueOnce({ userIds: [omar.userID] } as never);
    expect((await fail(accept(omar, asked.id))).code).toBe("workforce_staff_not_found");
    expect(await holders(B, shiftId)).toEqual([lina.userID]);
  });
});

describe("what a stranger learns", () => {
  it("a non-party never sees the reason or a manager's note; the parties and managers do", async () => {
    const lina = A.person("Lina");
    const nour = A.person("Nour");
    const shiftId = await shiftFor(A, lina, { startsInMin: 6 * DAY });
    const open = await ask(A, lina, { shiftId, kind: "cover", reason: "Dentist" });
    expect(open.reason).toBe("Dentist");

    const seen = async (who: AuthData) =>
      (await workforce.listSwaps({ shiftId }, { authData: who })).items.find(
        (i) => i.id === open.id,
      );
    expect(await seen(nour)).toMatchObject({ id: open.id, reason: null, decisionNote: null });
    expect((await seen(lina))?.reason).toBe("Dentist");
    expect((await seen(A.owner))?.reason).toBe("Dentist");
    // Passing on an open offer returns it as a stranger sees it.
    expect(await decline(nour, open.id)).toMatchObject({ reason: null, state: "asked" });
    // Once she takes it she is a party.
    expect(await accept(nour, open.id)).toMatchObject({ reason: "Dentist" });
    await reject(A.owner, open.id, { decisionNote: "No cover this week" });
    expect((await seen(nour))?.decisionNote).toBe("No cover this week");
    expect((await seen(A.person("Stranger")))?.decisionNote ?? null).toBeNull();
  });

  it("the state guard comes after the party check: a stranger can't probe a request's state", async () => {
    const lina = A.person("Lina");
    const omar = A.person("Omar");
    const shiftId = await shiftFor(A, lina, { startsInMin: 7 * DAY });
    const named = await ask(A, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    const stranger = A.person("Stranger");
    for (const probe of ["asked", "declined"])
      expect((await fail(accept(stranger, named.id, { expectedState: probe }))).code).toBe(
        "workforce_swap_not_found",
      );
    expect((await fail(cancel(stranger, named.id, { expectedState: "declined" }))).code).toBe(
      "workforce_swap_not_found",
    );
    // A party with the wrong expectation does learn it: aborted.
    expect((await fail(accept(omar, named.id, { expectedState: "declined" }))).status).toBe(
      "aborted",
    );
  });
});

describe("one live request per shift and kind, in the database too", () => {
  it("two askers at once: one wins, the other is refused with the same answer", async () => {
    const lina = A.person("Lina");
    const shiftId = await shiftFor(A, lina, { startsInMin: 8 * DAY });
    const results = await Promise.all([
      fail(ask(A, lina, { shiftId, kind: "cover" })),
      fail(ask(A, lina, { shiftId, kind: "cover" })),
    ]);
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
    const lost = results.find((r) => r.status !== "ok")!;
    expect(["failed_precondition", "aborted"]).toContain(lost.status);
    expect(lost.code).toBe("workforce_swap_not_allowed");
  });

  it("the partial unique index refuses a second live row but not a closed one", async () => {
    const lina = A.person("Lina");
    const shiftId = await shiftFor(A, lina, { startsInMin: 9 * DAY });
    const first = await ask(A, lina, { shiftId, kind: "cover" });
    const insert = async (state: string) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
        const now = new Date();
        em.create(SwapRow, {
          id: newPublicId("workforceSwap") as never,
          tenantId: A.tenantId as never,
          shiftId: shiftId as never,
          fromStaffId: lina.userID as never,
          toStaffId: null,
          kind: "cover",
          offeredShiftId: null,
          state,
          reason: null,
          respondedBy: null,
          respondedAt: null,
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          createdAt: now,
          updatedAt: now,
        });
        await em.flush();
      });
    await expect(insert("asked")).rejects.toBeDefined();
    await expect(insert("accepted")).rejects.toBeDefined();
    await insert("declined");
    await cancel(lina, first.id);
    await insert("asked");
  });
});

describe("paging and state filters", () => {
  it("a staff member's page is filled from further rows; an empty page has no cursor while rows remain", async () => {
    const lina = D.person("Lina");
    const viewer = D.person("Viewer");
    const offers: string[] = [];
    for (const day of [2, 3, 4, 5]) {
      const shiftId = await shiftFor(D, lina, { startsInMin: day * DAY });
      offers.push((await ask(D, lina, { shiftId, kind: "cover" })).id);
    }
    // The viewer can't take the second and third offers (clashing shifts): they are not listed.
    await shiftFor(D, viewer, { startsInMin: 3 * DAY + 30 });
    await shiftFor(D, viewer, { startsInMin: 4 * DAY + 30 });
    const wanted = [offers[3]!, offers[0]!];

    const seen: string[] = [];
    let emptyWithCursor = false;
    let cursor: string | undefined;
    for (let page = 0; page < 6; page++) {
      const r = await workforce.listSwaps(
        { limit: 1, ...(cursor ? { cursor } : {}) },
        { authData: viewer },
      );
      expect(r.items.length).toBeLessThanOrEqual(1);
      emptyWithCursor ||= r.items.length === 0 && r.nextCursor !== null;
      seen.push(...r.items.map((i) => i.id));
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    expect(emptyWithCursor).toBe(false);
    expect(seen).toEqual(wanted);
    // A page of two takes both in one go, with nothing left over.
    const both = await workforce.listSwaps({ limit: 2 }, { authData: viewer });
    expect(both.items.map((i) => i.id)).toEqual(wanted);
  });

  it("the shift window filter pages through every request (no cap) and keeps its cursor honest", async () => {
    // An academy of its own: the offers the test above leaves in D are older rows, and a page that
    // stops before them rightly carries a cursor.
    const W = await academy("sww", true);
    const lina = W.person("Window");
    const ids: string[] = [];
    for (const day of [20, 21, 22]) {
      const shiftId = await shiftFor(W, lina, { startsInMin: day * DAY });
      ids.push((await ask(W, lina, { shiftId, kind: "cover" })).id);
    }
    const from = minutesFromNow(20 * DAY - 60).toISOString();
    const to = minutesFromNow(22 * DAY - 60).toISOString();
    const first = await workforce.listSwaps({ from, to, limit: 1 }, { authData: W.owner });
    expect(first.items.map((i) => i.id)).toEqual([ids[1]]);
    const second = await workforce.listSwaps(
      { from, to, limit: 1, cursor: first.nextCursor! },
      { authData: W.owner },
    );
    expect(second.items.map((i) => i.id)).toEqual([ids[0]]);
    expect(second.nextCursor).toBeNull();
  });

  it("state=expired includes live requests that merely read as expired", async () => {
    const lina = D.person("Expired");
    const omar = D.person("Omar");
    const shiftId = await shiftFor(D, lina, { startsInMin: 30 * DAY });
    const asked = await ask(D, lina, { shiftId, kind: "swap", toStaffId: omar.userID });
    await withTenant(await getOrm(), { tenantID: D.tenantId }, async (em) => {
      const shift = await em.findOneOrFail(ShiftRow, { id: shiftId as never });
      shift.startsAt = minutesFromNow(-10);
      await em.flush();
    });
    const ids = async (state: string) =>
      (await workforce.listSwaps({ state, shiftId }, { authData: D.owner })).items.map((i) => i.id);
    expect(await ids("expired")).toEqual([asked.id]);
    expect(await ids("asked")).toEqual([]);
    expect((await swapRow(D, asked.id)).state).toBe("asked");
  });
});
