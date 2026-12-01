import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, safety, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, testSlug } from "#lib/testing";
import { _resetModuleCache } from "../functions/authz.function";
import { AssignmentRow, ClockEventRow, ShiftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * W13 (ACA-1358), the insight board: who is in, who is late, the shifts nobody holds and the first aiders in today; hours against
 * the plan for a period. Read only. The module flag, the venue list and safety's cover facts are stood in for (spies); the rota
 * is written straight to the tables. One academy never reads another's, a guardian is refused, the module flag is honoured, and
 * when safety does not answer the board still comes with the cover answers null.
 */

const MIN = 60_000;
const VENUE = newPublicId("resource");

const fail = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: "ok", code: undefined as string | undefined };
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { status: err.code ?? String(e), code: stableCodeIn(err.details) };
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  guardian: AuthData;
  staff: AuthData;
  other: AuthData;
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
    guardian: as("guardian", "Sara Parent"),
    staff: as("coach", "Lina Staff"),
    other: as("coach", "Omar Other"),
  };
}

/** A shift around now, optionally held by people, written straight to the tables. */
async function shift(w: Academy, who: AuthData[], startsInMin: number, lengthMin = 240) {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = new Date(Date.now() + startsInMin * MIN);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + lengthMin * MIN),
      status: who.length ? "assigned" : "open",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    await em.flush();
    for (const p of who)
      em.create(AssignmentRow, {
        id: newPublicId("workforceAssignment") as never,
        tenantId: w.tenantId as never,
        shiftId: id as never,
        staffId: p.userID as never,
        status: "assigned",
        assignedBy: w.owner.userID as never,
        createdAt: now,
      });
    await em.flush();
  });
  return id;
}

async function clock(
  w: Academy,
  who: AuthData,
  shiftId: string,
  kind: "in" | "out",
  minAgo: number,
) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const at = new Date(Date.now() - minAgo * MIN);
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
      flags: [],
      reason: null,
      enteredBy: w.owner.userID as never,
      proof: {},
      createdAt: at,
    });
    await em.flush();
  });
}

let A: Academy;
let B: Academy;
let cover: "ok" | "down" = "ok";
let moduleOn = true;
const firstAiders = new Set<string>();

beforeAll(async () => {
  A = await academy("wia");
  B = await academy("wib");
  vi.spyOn(config, "moduleFlag").mockImplementation(async () => ({
    on: moduleOn,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  }));
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: "Asia/Dubai",
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null }],
  })) as never);
  vi.spyOn(safety, "staffCover").mockImplementation((async (req: { userIds: string[] }) => {
    if (cover === "down") throw new Error("safety is down");
    return {
      staff: req.userIds.map((userId) => ({
        userId,
        firstAid: firstAiders.has(userId),
        safeguardingLead: false,
        lapsing: [],
      })),
    };
  }) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  cover = "ok";
  moduleOn = true;
  _resetModuleCache();
});

describe("insight today", () => {
  it("needs workforce.view or manage: a guardian and a coach are refused", async () => {
    for (const who of [A.guardian, A.staff])
      expect(await fail(workforce.insightToday({}, { authData: who }))).toEqual({
        status: "permission_denied",
        code: "workforce_missing_permission",
      });
  });

  it("refuses while the workforce module is off", async () => {
    moduleOn = false;
    expect(await fail(workforce.insightToday({}, { authData: A.owner }))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
  });

  it("counts who is in, who is late, the shifts nobody holds and the first aiders in", async () => {
    const w = await academy("wit");
    firstAiders.add(w.staff.userID);
    const inShift = await shift(w, [w.staff], -60);
    await shift(w, [w.other], -60); // started an hour ago, nobody clocked in: late
    const empty = await shift(w, [], 30);
    await clock(w, w.staff, inShift, "in", 55);
    const r = await workforce.insightToday({}, { authData: w.owner });
    const v = r.board.venues.find((x) => x.venueId === VENUE)!;
    expect(v.inStaffIds).toEqual([w.staff.userID]);
    expect(v.lateStaffIds).toEqual([w.other.userID]);
    expect(v.emptyShiftIds).toEqual([empty]);
    expect(v.firstAiderOnSite).toBe(true);
    expect(v.firstAiderStaffIds).toEqual([w.staff.userID]);
    expect(v.workedMinutes).toBeGreaterThanOrEqual(54);
    expect(r.board.totals.plannedMinutes).toBe(480);
    expect(r.coverChecked).toBe(true);
    expect(r.truncated).toBe(false);
    // Ids, counts and minutes only: no name, no credential detail.
    expect(JSON.stringify(r)).not.toMatch(/Lina|Omar|Olivia|issuer|reference|first_aid"/);
  });

  it("still answers when safety does not, with the cover answers null", async () => {
    const w = await academy("wid");
    const s = await shift(w, [w.staff], -30);
    await clock(w, w.staff, s, "in", 25);
    cover = "down";
    const r = await workforce.insightToday({}, { authData: w.owner });
    expect(r.coverChecked).toBe(false);
    const v = r.board.venues[0]!;
    expect(v.firstAiderOnSite).toBeNull();
    expect(v.firstAiderStaffIds).toEqual([]);
    expect(v.coverGaps).toEqual([]);
    expect(r.board.totals.venuesWithoutFirstAider).toBeNull();
  });

  it("never reads another academy's rota or clock", async () => {
    const s = await shift(B, [B.staff], -30);
    await clock(B, B.staff, s, "in", 25);
    const r = await workforce.insightToday({}, { authData: (await academy("wio")).owner });
    expect(r.board.venues).toEqual([]);
    expect(r.board.totals.inCount).toBe(0);
    expect(JSON.stringify(r)).not.toContain(B.staff.userID);
  });
});

describe("insight period", () => {
  it("sets the hours clocked against the hours planned", async () => {
    const w = await academy("wip");
    const s = await shift(w, [w.staff], -180, 120);
    await clock(w, w.staff, s, "in", 175);
    await clock(w, w.staff, s, "out", 65);
    const r0 = await workforce.insightToday({}, { authData: w.owner });
    const day = r0.date;
    const r = await workforce.insightPeriod({ from: day, to: day }, { authData: w.owner });
    expect(r.board.plannedMinutes).toBe(120);
    expect(r.board.workedMinutes).toBe(110);
    expect(r.truncated).toBe(false);
  });

  it("never counts another academy's shifts", async () => {
    await shift(B, [B.staff], -120, 60);
    const w = await academy("wiq");
    const day = (await workforce.insightToday({}, { authData: w.owner })).date;
    const r = await workforce.insightPeriod({ from: day, to: day }, { authData: w.owner });
    expect(r.board.plannedMinutes).toBe(0);
    expect(r.board.byVenue).toEqual([]);
  });

  it("refuses a period over 92 days or an end before the start", async () => {
    expect(
      await fail(
        workforce.insightPeriod({ from: "2026-01-01", to: "2026-06-01" }, { authData: A.owner }),
      ),
    ).toMatchObject({ status: "invalid_argument", code: "workforce_invalid_window" });
    expect(
      (
        await fail(
          workforce.insightPeriod({ from: "2026-02-02", to: "2026-02-01" }, { authData: A.owner }),
        )
      ).status,
    ).toBe("invalid_argument");
  });

  it("refuses a guardian", async () => {
    expect(
      (
        await fail(
          workforce.insightPeriod(
            { from: "2026-02-01", to: "2026-02-02" },
            { authData: A.guardian },
          ),
        )
      ).status,
    ).toBe("permission_denied");
  });
});
