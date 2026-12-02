import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import * as clockApi from "../actions/api-clock.action";
import { _resetModuleCache } from "../functions/authz.function";
import { AssignmentRow, ClockEventRow, ShiftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * W6, clock in and out: the place check keeps only at-venue yes / no and a distance, an own-phone
 * event away from the venue is refused unless the shift is off site or remote, offline events keep
 * the phone's time next to the server's, a manager's entry needs a reason, the log is append-only
 * and one academy never reads another's. The module flag, the venue pin and the staff roll are
 * stood in for (spies), so the tests need no other service's data.
 */

const MIN = 60_000;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);

const PIN = { lat: 25.2048, lng: 55.2708 };
/** A point `metres` due north of the pin (one degree of latitude is about 111,195 m). */
const north = (metres: number) => ({ lat: PIN.lat + metres / 111_195, lng: PIN.lng });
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
  otherManager: AuthData;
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
    rootPath: t.rootPath,
    owner: as("owner", "Olivia Owner"),
    otherManager: as("owner", "Max Manager"),
    staff: as("coach", "Lina Staff"),
    colleague: as("coach", "Omar Colleague"),
    guardian: as("guardian", "Sara Parent"),
  };
}

/** Another staff member of the academy (a coach). */
const person = (w: Academy, name: string): AuthData =>
  authAs({ tenantID: w.tenantId, grants: [grant("coach", w.rootPath)], name });

/** A shift with the person live on it, written straight to the tables (the rota is not under test). */
async function shiftFor(
  w: Academy,
  who: AuthData,
  opts: {
    startsInMin?: number;
    lengthMin?: number;
    offSite?: boolean;
    remoteAllowed?: boolean;
  } = {},
): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(opts.startsInMin ?? -5);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + (opts.lengthMin ?? 480) * MIN),
      status: "assigned",
      offSite: opts.offSite ?? false,
      remoteAllowed: opts.remoteAllowed ?? false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    // The shift first: shiftId is a scalar public-id column, so the ORM does not order the two inserts.
    await em.flush();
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

async function rowsOf(w: Academy, who: AuthData) {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(ClockEventRow, { staffId: who.userID as never }, { orderBy: { at: "asc" } }),
  );
}

let pin: { lat: number; lng: number } | null = PIN;
let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("wfa");
  B = await academy("wfb");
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
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: pin }],
  })) as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  pin = PIN;
  _resetModuleCache();
});

describe("who may clock", () => {
  it("needs workforce.self: a guardian is refused", async () => {
    const r = await fail(
      workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: A.guardian }),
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
    const r = await fail(
      workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: A.staff }),
    );
    expect(r).toEqual({ status: "failed_precondition", code: "workforce_module_off" });
  });

  it("only knows in and out", async () => {
    const r = await fail(
      workforce.clock({ idempotencyKey: idem(), kind: "break" }, { authData: A.staff }),
    );
    expect(r.status).toBe("invalid_argument");
  });

  it("is append-only: the file exports no update or delete", () => {
    expect(Object.keys(clockApi).sort()).toEqual(["clock", "clockManual", "listClock"]);
  });
});

describe("clock from the phone", () => {
  it("records at the venue with a whole-metre distance, the shift, and no coordinate anywhere", async () => {
    const who = A.staff;
    const shiftId = await shiftFor(A, who);
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(40), accuracyM: 12 },
      { authData: who },
    );
    expect(e).toMatchObject({
      kind: "in",
      method: "own_phone",
      staffId: who.userID,
      shiftId,
      atVenue: true,
      recordedOffline: false,
      phoneSeenAt: null,
      reason: null,
      enteredBy: null,
      flags: [],
    });
    expect(Number.isInteger(e.distanceM)).toBe(true);
    expect(e.distanceM).toBeLessThan(60);
    expect(JSON.stringify(e)).not.toMatch(/"(lat|lng|accuracyM|latitude|longitude)"/);
    const [row] = await rowsOf(A, who);
    expect(row?.proof).toEqual({});
  });

  it("refuses away from the venue and writes nothing", async () => {
    const who = A.colleague;
    await shiftFor(A, who);
    const r = await fail(
      workforce.clock(
        { idempotencyKey: idem(), kind: "in", ...north(2_000), accuracyM: 10 },
        { authData: who },
      ),
    );
    expect(r).toEqual({ status: "failed_precondition", code: "workforce_not_at_venue" });
    expect(await rowsOf(A, who)).toHaveLength(0);
  });

  it("an off-site shift away from the venue is recorded with the off_site flag", async () => {
    const who = person(A, "Away Coach");
    await shiftFor(A, who, { offSite: true });
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(5_000), accuracyM: 10 },
      { authData: who },
    );
    expect(e.atVenue).toBe(false);
    expect(e.flags).toEqual(["off_site"]);
  });

  it("a remote shift away from the venue is flagged remote", async () => {
    const who = person(A, "Remote Coach");
    await shiftFor(A, who, { remoteAllowed: true });
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(5_000), accuracyM: 10 },
      { authData: who },
    );
    expect(e.flags).toEqual(["remote"]);
  });

  it("a poor accuracy radius is unknown (at_venue null, weak_location), not a refusal", async () => {
    const who = person(A, "Indoors Coach");
    await shiftFor(A, who);
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(300), accuracyM: 800 },
      { authData: who },
    );
    expect(e.atVenue).toBeNull();
    expect(e.flags).toEqual(["weak_location"]);
  });

  it("a phone that is out of reach even at its best accuracy is refused, not unknown", async () => {
    const who = person(A, "Faraway Coach");
    await shiftFor(A, who);
    // The stable code rides in the error details; the APIError code is the status.
    expect(
      await fail(
        workforce.clock(
          { idempotencyKey: idem(), kind: "in", ...north(2_000), accuracyM: 800 },
          { authData: who },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_not_at_venue" });
  });

  it("a venue with no pin is recorded as unknown with no_venue_pin", async () => {
    pin = null;
    const who = person(A, "Pinless Coach");
    await shiftFor(A, who);
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(10), accuracyM: 5 },
      { authData: who },
    );
    expect(e.atVenue).toBeNull();
    expect(e.distanceM).toBeNull();
    expect(e.flags).toEqual(["no_venue_pin"]);
  });

  it("without a shift the event is recorded with no_shift and no place check", async () => {
    const who = person(A, "Spare Coach");
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(9_000), accuracyM: 5 },
      { authData: who },
    );
    expect(e.shiftId).toBeNull();
    expect(e.atVenue).toBeNull();
    expect(e.flags).toEqual(["no_shift"]);
  });

  it("flags a clock-in after the grace minutes as late", async () => {
    const who = person(A, "Late Coach");
    await shiftFor(A, who, { startsInMin: -40 });
    const e = await workforce.clock(
      { idempotencyKey: idem(), kind: "in", ...north(20), accuracyM: 5 },
      { authData: who },
    );
    expect(e.flags).toEqual(["late"]);
  });

  it("an event the phone held back keeps its own time and the server's `at`", async () => {
    const who = person(A, "Offline Coach");
    await shiftFor(A, who);
    const seen = minutesFromNow(-10);
    const before = Date.now();
    const e = await workforce.clock(
      {
        idempotencyKey: idem(),
        kind: "in",
        ...north(20),
        accuracyM: 5,
        phoneSeenAt: seen.toISOString(),
      },
      { authData: who },
    );
    expect(e.recordedOffline).toBe(true);
    expect(e.flags).toContain("offline");
    expect(e.phoneSeenAt).toBe(seen.toISOString());
    expect(Date.parse(e.at)).toBeGreaterThanOrEqual(before - 1_000);
  });

  it("refuses a phone time too far ahead or older than 7 days", async () => {
    const future = await fail(
      workforce.clock(
        { idempotencyKey: idem(), kind: "in", phoneSeenAt: minutesFromNow(10).toISOString() },
        { authData: A.staff },
      ),
    );
    expect(future).toEqual({ status: "invalid_argument", code: "workforce_clock_time_invalid" });
    const old = await fail(
      workforce.clock(
        {
          idempotencyKey: idem(),
          kind: "in",
          phoneSeenAt: minutesFromNow(-8 * 24 * 60).toISOString(),
        },
        { authData: A.staff },
      ),
    );
    expect(old).toEqual({ status: "invalid_argument", code: "workforce_clock_time_invalid" });
  });

  it("sends lat and lng together or not at all", async () => {
    const r = await fail(
      workforce.clock({ idempotencyKey: idem(), kind: "in", lat: PIN.lat }, { authData: A.staff }),
    );
    expect(r.status).toBe("invalid_argument");
  });

  it("an in after an open in is accepted with duplicate_in; an out without an open in with no_open_in", async () => {
    const who = person(A, "Double Coach");
    const shiftId = await shiftFor(A, who);
    const send = (kind: string) =>
      workforce.clock(
        { idempotencyKey: idem(), kind, shiftId, ...north(10), accuracyM: 5 },
        { authData: who },
      );
    expect((await send("in")).flags).toEqual([]);
    expect((await send("in")).flags).toEqual(["duplicate_in"]);
    expect((await send("out")).flags).toEqual([]);
    expect((await send("out")).flags).toEqual(["no_open_in"]);
    expect(await rowsOf(A, who)).toHaveLength(4);
  });

  it("a clock-out closes the open clock-in's shift even after the shift's end", async () => {
    const who = person(A, "Overrun Coach");
    // The shift ended 3 hours ago; the clock-in is recorded against it, then the clock-out follows.
    const shiftId = await shiftFor(A, who, { startsInMin: -240, lengthMin: 60 });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      em.create(ClockEventRow, {
        id: newPublicId("workforceClockEvent") as never,
        tenantId: A.tenantId as never,
        staffId: who.userID as never,
        shiftId: shiftId as never,
        kind: "in",
        method: "own_phone",
        at: minutesFromNow(-235),
        phoneSeenAt: null,
        recordedOffline: false,
        atVenue: true,
        distanceM: 12,
        flags: [],
        reason: null,
        enteredBy: null,
        proof: {},
        createdAt: new Date(),
      });
      await em.flush();
    });
    const out = await workforce.clock(
      { idempotencyKey: idem(), kind: "out", ...north(10), accuracyM: 5 },
      { authData: who },
    );
    expect(out.shiftId).toBe(shiftId);
    expect(out.flags).toEqual([]);
  });

  it("refuses a shift that is not the caller's", async () => {
    const shiftId = await shiftFor(A, A.colleague);
    const r = await fail(
      workforce.clock({ idempotencyKey: idem(), kind: "in", shiftId }, { authData: A.staff }),
    );
    expect(r).toEqual({ status: "failed_precondition", code: "workforce_assignment_not_yours" });
  });

  it("the same Idempotency-Key records once", async () => {
    const who = person(A, "Retry Coach");
    await shiftFor(A, who);
    const key = idem();
    const body = { kind: "in", ...north(10), accuracyM: 5 };
    const first = await workforce.clock({ idempotencyKey: key, ...body }, { authData: who });
    const again = await workforce.clock({ idempotencyKey: key, ...body }, { authData: who });
    expect(again.id).toBe(first.id);
    expect(await rowsOf(A, who)).toHaveLength(1);
  });
});

describe("a manager's entry", () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    staffId: A.staff.userID,
    kind: "in",
    at: minutesFromNow(-90).toISOString(),
    reason: "Phone died on the way to the pitch",
    ...over,
  });

  it("records method manager with the flag, the reason and who entered it", async () => {
    const at = minutesFromNow(-90).toISOString();
    const e = await workforce.clockManual(entry({ at }), { authData: A.owner });
    expect(e).toMatchObject({
      at,
      staffId: A.staff.userID,
      method: "manager",
      kind: "in",
      reason: "Phone died on the way to the pitch",
      enteredBy: A.owner.userID,
      atVenue: null,
      distanceM: null,
      recordedOffline: false,
    });
    expect(e.flags).toContain("manual");
  });

  it("needs a reason of 10 to 500 characters", async () => {
    for (const reason of ["", "too short"]) {
      expect(await fail(workforce.clockManual(entry({ reason }), { authData: A.owner }))).toEqual({
        status: "invalid_argument",
        code: "workforce_reason_required",
      });
    }
    // No reason at all: Encore's own request validation refuses the missing field before the
    // handler runs, so there is no workforce_* code on it: the status is the contract.
    expect(
      await fail(workforce.clockManual(entry({ reason: undefined }), { authData: A.owner })),
    ).toMatchObject({ status: "invalid_argument" });
    const long = await fail(
      workforce.clockManual(entry({ reason: "x".repeat(501) }), { authData: A.owner }),
    );
    expect(long.status).toBe("invalid_argument");
  });

  it("refuses a time in the future or older than 31 days", async () => {
    for (const at of [minutesFromNow(30), minutesFromNow(-32 * 24 * 60)])
      expect(
        await fail(workforce.clockManual(entry({ at: at.toISOString() }), { authData: A.owner })),
      ).toEqual({ status: "invalid_argument", code: "workforce_clock_time_invalid" });
  });

  it("a manager can't enter an event for themselves", async () => {
    const r = await fail(
      workforce.clockManual(entry({ staffId: A.otherManager.userID }), {
        authData: A.otherManager,
      }),
    );
    expect(r.status).toBe("permission_denied");
  });

  it("is for managers only", async () => {
    const r = await fail(workforce.clockManual(entry(), { authData: A.staff }));
    expect(r).toEqual({ status: "permission_denied", code: "workforce_missing_permission" });
  });

  it("flags a manual out with no open in", async () => {
    const who = person(A, "Manual Coach");
    const e = await workforce.clockManual(entry({ staffId: who.userID, kind: "out" }), {
      authData: A.owner,
    });
    expect(e.flags).toEqual(["manual", "no_open_in"]);
  });

  it("refuses a shift that does not exist", async () => {
    const r = await fail(
      workforce.clockManual(entry({ shiftId: newPublicId("workforceShift") }), {
        authData: A.owner,
      }),
    );
    expect(r).toEqual({ status: "not_found", code: "workforce_shift_not_found" });
  });
});

describe("the log", () => {
  let who: AuthData;
  let other: AuthData;
  beforeAll(async () => {
    who = person(A, "Logged Coach");
    other = person(A, "Other Coach");
    const shiftId = await shiftFor(A, who);
    for (const kind of ["in", "out"] as const)
      await workforce.clock(
        { idempotencyKey: idem(), kind, shiftId, ...north(10), accuracyM: 5 },
        { authData: who },
      );
    // A flagged one (no location reading: weak_location) for the exceptions filter, and one for someone else.
    await workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: who });
    await workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: other });
  });

  it("a staff member sees only their own events, newest first", async () => {
    const page = await workforce.listClock({}, { authData: who });
    expect(page.items).toHaveLength(3);
    expect(page.items.every((e) => e.staffId === who.userID)).toBe(true);
    const times = page.items.map((e) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(JSON.stringify(page)).not.toMatch(/"(lat|lng|accuracyM)"/);
  });

  it("a staff member can't ask for someone else's", async () => {
    const r = await fail(workforce.listClock({ staffId: other.userID }, { authData: who }));
    expect(r.status).toBe("permission_denied");
  });

  it("a viewer sees everyone's and can filter by staff", async () => {
    const all = await workforce.listClock({ limit: 100 }, { authData: A.owner });
    const ids = new Set(all.items.map((e) => e.staffId));
    expect(ids.has(who.userID)).toBe(true);
    expect(ids.has(other.userID)).toBe(true);
    const one = await workforce.listClock({ staffId: other.userID }, { authData: A.owner });
    expect(one.items.every((e) => e.staffId === other.userID)).toBe(true);
  });

  it("a manager reading with their own staff id gets only their own events (the phone's clock)", async () => {
    const manager = authAs({
      tenantID: A.tenantId,
      grants: [grant("branch_manager", A.rootPath)],
      name: "Bea Branch",
    });
    // Without the staff id a workforce.view holder is answered a colleague's latest event.
    const everyone = await workforce.listClock({ limit: 1 }, { authData: manager });
    expect(everyone.items[0]?.staffId).not.toBe(manager.userID);
    const before = await workforce.listClock(
      { staffId: manager.userID, limit: 1 },
      { authData: manager },
    );
    expect(before.items).toHaveLength(0);
    await workforce.clock({ idempotencyKey: idem(), kind: "in" }, { authData: manager });
    const after = await workforce.listClock(
      { staffId: manager.userID, limit: 1 },
      { authData: manager },
    );
    expect(after.items).toHaveLength(1);
    expect(after.items[0]).toMatchObject({ staffId: manager.userID, kind: "in" });
  });

  it("exceptions=true returns only events with flags", async () => {
    const page = await workforce.listClock({ exceptions: true }, { authData: who });
    expect(page.items).toHaveLength(1);
    // The shift is still on, so the bare clock-in is matched to it (pickShift); with no reading
    // it carries weak_location.
    expect(page.items[0]?.flags).toEqual(["weak_location"]);
  });

  it("pages with a cursor and never repeats an event", async () => {
    const first = await workforce.listClock({ limit: 2 }, { authData: who });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await workforce.listClock(
      { limit: 2, cursor: first.nextCursor! },
      { authData: who },
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const seen = [...first.items, ...second.items].map((e) => e.id);
    expect(new Set(seen).size).toBe(3);
  });

  it("filters by from and to", async () => {
    const none = await workforce.listClock(
      { from: minutesFromNow(60).toISOString() },
      { authData: who },
    );
    expect(none.items).toHaveLength(0);
    const upTo = await workforce.listClock(
      { to: minutesFromNow(60).toISOString() },
      { authData: who },
    );
    expect(upTo.items).toHaveLength(3);
  });

  it("another academy sees none of it", async () => {
    const page = await workforce.listClock({ limit: 100 }, { authData: B.owner });
    expect(page.items).toHaveLength(0);
    const ownRows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.find(ClockEventRow, {}),
    );
    expect(ownRows).toHaveLength(0);
  });
});
