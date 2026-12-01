import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  authAs,
  gateTestOperator,
  grant,
  idem,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import * as handoverApi from "../functions/api-handover";
import { _resetModuleCache, HANDOVER_FLAG } from "../functions/authz.function";
import {
  AssignmentRow,
  ClockEventRow,
  HandoverRow,
  ShiftRow,
} from "../../../database/entities/entities";
import { purgeHandovers } from "../functions/handover-retention";
import { onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * ACA-1507, the shift handover at clock-out (HIGH: staff data, auth). Threat model: a colleague or a
 * family reading a handover that is not theirs, a staff member handing over someone else's shift
 * or writing as someone else, a child's health slipping into a note, another academy, a replayed
 * request, a handover kept past its 90 days, the flag or the module off.
 *
 * Pinned: off (module, then flag) refuses every endpoint and stores nothing; only the caller's own
 * live shift inside its window; one handover per person per shift (a replay answers the same one);
 * a note with a child's health or over 1,000 characters is refused and nothing is written; the
 * recipient is another active staff member; only the author, the recipient and workforce.view
 * holders read it; only the recipient marks it read, once; a handover to the next shift reaches the
 * people with a live shift at its venue starting from an hour before its shift ends to 12 hours after
 * (and nobody at another venue, outside the window, on a cancelled shift or in another academy), the
 * first of them marks it read; a handover to a named person whose account is erased never goes to
 * the next shift (erasure never widens who reads it); another academy sees and changes nothing; an
 * expired handover is neither listed nor readable, and the purge deletes it.
 *
 * The staff roll (`iam.activeStaff`) is stood in for: these tests use synthetic sessions with no
 * stored grants. Flags are switched as an operator would (`config.setFlagOverride`).
 */

const MIN = 60_000;
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const VENUE = newPublicId("resource");
const OTHER_VENUE = newPublicId("resource");

interface Outcome {
  status: string;
  code: string | undefined;
}
const outcome = async (p: Promise<unknown>): Promise<Outcome> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const status =
      e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return { status, code: stableCodeIn(details) };
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  staff: AuthData;
  next: AuthData;
  colleague: AuthData;
  guardian: AuthData;
}

async function setFlag(tenantId: string, key: string, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "handover test" },
    { authData: gateTestOperator },
  );
  _resetModuleCache();
}

async function academy(prefix: string, handoverOn = true): Promise<Academy> {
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
  await setFlag(t.tenantId, "workforce", true);
  await setFlag(t.tenantId, HANDOVER_FLAG, handoverOn);
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: as("owner", "Olivia Owner"),
    staff: as("coach", "Omar Haddad"),
    next: as("coach", "Karim Aziz"),
    colleague: as("coach", "Noor Kareem"),
    guardian: as("guardian", "Sara Parent"),
  };
}

/** Another coach of the academy. */
const person = (w: Academy, name: string): AuthData =>
  authAs({ tenantID: w.tenantId, grants: [grant("coach", w.rootPath)], name });

/** A shift with the person live on it, written straight to the tables (the rota is not under test). */
async function shiftFor(
  w: Academy,
  who: AuthData,
  opts: { startsInMin?: number; lengthMin?: number; venueId?: string; status?: string } = {},
): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(opts.startsInMin ?? -240);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id,
      tenantId: w.tenantId,
      venueId: opts.venueId ?? VENUE,
      role: "Coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + (opts.lengthMin ?? 240) * MIN),
      status: opts.status ?? "assigned",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    await em.flush();
    em.create(AssignmentRow, {
      id: newPublicId("workforceAssignment"),
      tenantId: w.tenantId,
      shiftId: id,
      staffId: who.userID,
      status: "assigned",
      assignedBy: w.owner.userID,
      createdAt: now,
    });
    await em.flush();
  });
  return id;
}

async function clockOut(w: Academy, who: AuthData, shiftId: string): Promise<string> {
  const id = newPublicId("workforceClockEvent");
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ClockEventRow, {
      id,
      tenantId: w.tenantId,
      staffId: who.userID,
      shiftId,
      kind: "out",
      method: "own_phone",
      at: new Date(now.getTime() - MIN),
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
    await em.flush();
  });
  return id;
}

const handoversOf = async (w: Academy) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.find(HandoverRow, {}));

const CHECKS = { keysReturned: true, pickupsDone: true, issueReported: true, equipmentBack: false };

const send = (
  who: AuthData,
  shiftId: string,
  extra: { toStaffId?: string | null; note?: string | null; key?: string } = {},
) =>
  workforce.sendHandover(
    {
      idempotencyKey: extra.key ?? idem(),
      shiftId,
      toStaffId: extra.toStaffId,
      checks: CHECKS,
      note: extra.note,
    },
    { authData: who },
  );

/** Not on the academy's staff (the stood-in staff roll says no). */
const outsider = newPublicId("user");

let A: Academy;
let B: Academy;
let OFF: Academy;

beforeAll(async () => {
  vi.spyOn(iam, "activeStaff").mockImplementation(async (req: { userIds: string[] }) => ({
    userIds: req.userIds.filter((u) => u !== outsider),
  }));
  A = await academy("hoa");
  B = await academy("hob");
  OFF = await academy("hoo", false);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  _resetModuleCache();
});

describe("who may hand over, and the switches", () => {
  it("with the flag off every endpoint refuses and nothing is stored", async () => {
    const shiftId = await shiftFor(OFF, OFF.staff);
    const calls = [
      workforce.handoverDraft({}, { authData: OFF.staff }),
      send(OFF.staff, shiftId),
      workforce.listHandovers({}, { authData: OFF.staff }),
      workforce.listHandovers({ box: "all" }, { authData: OFF.owner }),
      workforce.readHandover(
        { idempotencyKey: idem(), id: newPublicId("workforceHandover") },
        { authData: OFF.staff },
      ),
    ];
    for (const c of calls)
      expect(await outcome(c)).toEqual({
        status: "failed_precondition",
        code: "workforce_handover_off",
      });
    expect(await handoversOf(OFF)).toHaveLength(0);
  });

  it("with the module off the module's refusal comes first", async () => {
    await setFlag(OFF.tenantId, "workforce", false);
    expect(await outcome(workforce.handoverDraft({}, { authData: OFF.staff }))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
    await setFlag(OFF.tenantId, "workforce", true);
  });

  it("needs workforce.self: a guardian is refused", async () => {
    expect(await outcome(workforce.handoverDraft({}, { authData: A.guardian }))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
  });

  it("the file has no update or delete of a handover", () => {
    expect(Object.keys(handoverApi).sort()).toEqual([
      "handoverDraft",
      "listHandovers",
      "readHandover",
      "sendHandover",
    ]);
  });
});

describe("the draft", () => {
  it("offers the shift ending now and the next person at its venue first", async () => {
    const who = person(A, "Draft");
    const w: Academy = { ...A, staff: who };
    const shiftId = await shiftFor(w, who, { startsInMin: -235, lengthMin: 240 });
    // Karim's shift at the same venue starts at the end of this one; Noor's elsewhere does not count.
    await shiftFor(w, A.next, { startsInMin: 5, lengthMin: 120 });
    await shiftFor(w, A.colleague, { startsInMin: 5, lengthMin: 120, venueId: OTHER_VENUE });
    const d = await workforce.handoverDraft({}, { authData: who });
    expect(d.shift?.id).toBe(shiftId);
    expect(d.shift?.venueId).toBe(VENUE);
    expect(d.nextPeople.map((p) => p.staffId)).toEqual([A.next.userID]);
    expect(d.suggestedToStaffId).toBe(A.next.userID);
    expect(d.noteMax).toBe(1000);
  });

  it("offers nothing when no shift of the caller is open", async () => {
    const who = person(A, "Idle");
    await shiftFor({ ...A, staff: who }, who, { startsInMin: 600 });
    expect(await workforce.handoverDraft({}, { authData: who })).toEqual({
      shift: null,
      nextPeople: [],
      suggestedToStaffId: null,
      noteMax: 1000,
    });
  });
});

describe("handing over", () => {
  it("stores the checks, the note, the venue and the caller's clock-out; the author is the caller", async () => {
    const shiftId = await shiftFor(A, A.staff);
    const outId = await clockOut(A, A.staff, shiftId);
    const h = await send(A.staff, shiftId, {
      toStaffId: A.next.userID,
      note: "Goal net torn on the east side, reported in Issues.\nMusa waited until 17:50, handed over at bay 4.",
    });
    expect(h).toMatchObject({
      shiftId,
      venueId: VENUE,
      fromStaffId: A.staff.userID,
      toStaffId: A.next.userID,
      checks: CHECKS,
      readAt: null,
      canMarkRead: false,
    });
    const [row] = (await handoversOf(A)).filter((r) => r.id === h.id);
    expect(row?.clockEventId).toBe(outId);
    expect(row?.fromStaffId).toBe(A.staff.userID);
    expect(row?.expiresAt.getTime()).toBe(row ? row.createdAt.getTime() + 90 * 86_400_000 : 0);
  });

  it("one handover per person per shift; a replay of the same request answers the same one", async () => {
    const who = person(A, "Once");
    const shiftId = await shiftFor({ ...A, staff: who }, who);
    const key = idem();
    const first = await send(who, shiftId, { key, note: "Keys with the desk" });
    const replay = await send(who, shiftId, { key, note: "Keys with the desk" });
    expect(replay.id).toBe(first.id);
    expect(await outcome(send(who, shiftId, { note: "Again" }))).toEqual({
      status: "already_exists",
      code: "workforce_handover_exists",
    });
    expect((await handoversOf(A)).filter((r) => r.shiftId === shiftId)).toHaveLength(1);
  });

  it("only the caller's own live shift, inside its window, never a cancelled one", async () => {
    const theirs = await shiftFor(A, A.colleague);
    expect(await outcome(send(A.staff, theirs))).toEqual({
      status: "failed_precondition",
      code: "workforce_assignment_not_yours",
    });
    const long = await shiftFor(A, A.staff, { startsInMin: -2000, lengthMin: 60 });
    expect(await outcome(send(A.staff, long))).toEqual({
      status: "failed_precondition",
      code: "workforce_handover_shift_closed",
    });
    const cancelled = await shiftFor(A, A.staff, { status: "cancelled" });
    expect(await outcome(send(A.staff, cancelled))).toEqual({
      status: "failed_precondition",
      code: "workforce_shift_cancelled",
    });
    const stored = (await handoversOf(A)).map((r) => r.shiftId);
    for (const s of [theirs, long, cancelled]) expect(stored).not.toContain(s);
  });

  it("refuses a child's health and a long note, and writes nothing", async () => {
    const shiftId = await shiftFor(A, A.colleague);
    const before = (await handoversOf(A)).length;
    for (const note of [
      "Adam used his inhaler at 17:10",
      "أخذت لينا الدواء في الاستراحة",
      "У Миши астма",
    ])
      expect(await outcome(send(A.colleague, shiftId, { note }))).toEqual({
        status: "failed_precondition",
        code: "workforce_handover_health_note",
      });
    expect(await outcome(send(A.colleague, shiftId, { note: "x".repeat(1001) }))).toEqual({
      status: "invalid_argument",
      code: "workforce_handover_note_too_long",
    });
    expect((await handoversOf(A)).length).toBe(before);
  });

  it("the recipient is someone else on the academy's staff", async () => {
    const shiftId = await shiftFor(A, A.next);
    expect(await outcome(send(A.next, shiftId, { toStaffId: A.next.userID }))).toEqual({
      status: "invalid_argument",
      code: "workforce_handover_recipient_invalid",
    });
    expect(await outcome(send(A.next, shiftId, { toStaffId: outsider }))).toEqual({
      status: "invalid_argument",
      code: "workforce_handover_recipient_invalid",
    });
    expect(await outcome(send(A.next, shiftId, { toStaffId: "not-an-id" }))).toEqual({
      status: "invalid_argument",
      code: "workforce_invalid_id",
    });
  });

  it("with no recipient and no note it goes to the venue's next shift, checks only", async () => {
    const who = person(A, "Quiet");
    const shiftId = await shiftFor({ ...A, staff: who }, who);
    const h = await send(who, shiftId);
    expect(h).toMatchObject({ toStaffId: null, note: null, canMarkRead: false, checks: CHECKS });
    const all = await workforce.listHandovers({ box: "all" }, { authData: A.owner });
    expect(all.items.map((x) => x.id)).toContain(h.id);
  });
});

describe("a handover to the next shift", () => {
  const ids = (p: { items: { id: string }[] }) => p.items.map((x) => x.id);
  const inboxOf = (who: AuthData) => workforce.listHandovers({}, { authData: who });
  const markRead = (who: AuthData, id: string) =>
    workforce.readHandover({ idempotencyKey: idem(), id }, { authData: who });

  let author: AuthData;
  let first: AuthData;
  let second: AuthData;
  let id = "";

  beforeAll(async () => {
    author = person(A, "Leaving");
    first = person(A, "Taking over");
    second = person(A, "Also next");
    // The handed-over shift ends in 5 minutes; the next two at the venue start at its end and an hour later.
    const shiftId = await shiftFor({ ...A, staff: author }, author, {
      startsInMin: -235,
      lengthMin: 240,
    });
    await shiftFor(A, first, { startsInMin: 5, lengthMin: 120 });
    await shiftFor(A, second, { startsInMin: 65, lengthMin: 120 });
    id = (await send(author, shiftId, { note: "Bay 4 gate sticks, use the side door" })).id;
  });

  it("reaches the person on the venue's next shift, to mark read", async () => {
    const h = (await inboxOf(first)).items.find((x) => x.id === id);
    expect(h).toMatchObject({ toStaffId: null, canMarkRead: true, readAt: null });
    expect(h?.note).toBe("Bay 4 gate sticks, use the side door");
  });

  it("not someone at another venue, outside the window, or on a cancelled shift", async () => {
    const elsewhere = person(A, "Other venue");
    await shiftFor(A, elsewhere, { startsInMin: 5, lengthMin: 120, venueId: OTHER_VENUE });
    const tooLate = person(A, "Tomorrow");
    await shiftFor(A, tooLate, { startsInMin: 5 + 13 * 60, lengthMin: 120 });
    const before = person(A, "Morning");
    await shiftFor(A, before, { startsInMin: -600, lengthMin: 120 });
    const cancelled = person(A, "Cancelled");
    await shiftFor(A, cancelled, { startsInMin: 5, lengthMin: 120, status: "cancelled" });
    for (const who of [elsewhere, tooLate, before, cancelled]) {
      expect(ids(await inboxOf(who))).not.toContain(id);
      expect(await outcome(markRead(who, id))).toEqual({
        status: "not_found",
        code: "workforce_handover_not_found",
      });
    }
    // The author finds it under sent, never in their own inbox, and cannot mark it read.
    expect(ids(await inboxOf(author))).not.toContain(id);
    expect(ids(await workforce.listHandovers({ box: "sent" }, { authData: author }))).toContain(id);
    expect(await outcome(markRead(author, id))).toEqual({
      status: "not_found",
      code: "workforce_handover_not_found",
    });
  });

  it("not another academy, even for the same user id with a shift at the same venue id", async () => {
    const twin = authAs({
      tenantID: B.tenantId,
      grants: [grant("coach", B.rootPath)],
      userID: first.userID,
      name: "Same id",
    });
    await shiftFor(B, twin, { startsInMin: 5, lengthMin: 120 });
    expect(ids(await inboxOf(twin))).not.toContain(id);
    expect(await outcome(markRead(twin, id))).toEqual({
      status: "not_found",
      code: "workforce_handover_not_found",
    });
  });

  it("the first to read it marks it read, once; the others still see it, read", async () => {
    const read = await markRead(first, id);
    expect(read).toMatchObject({ readBy: first.userID, canMarkRead: false });
    expect(read.readAt).not.toBeNull();
    const seen = (await inboxOf(second)).items.find((x) => x.id === id);
    expect(seen).toMatchObject({ readBy: first.userID, canMarkRead: false });
    const again = await markRead(second, id);
    expect(again).toMatchObject({ readBy: first.userID, readAt: read.readAt });
    const [row] = (await handoversOf(A)).filter((r) => r.id === id);
    expect(row?.readBy).toBe(first.userID);
  });
});

describe("a named recipient's erasure", () => {
  it("never re-addresses the handover to the venue's next shift", async () => {
    const author = person(A, "Hands to one");
    const named = person(A, "Named one");
    const taker = person(A, "On next");
    const shiftId = await shiftFor({ ...A, staff: author }, author, {
      startsInMin: -235,
      lengthMin: 240,
    });
    await shiftFor(A, named, { startsInMin: 5, lengthMin: 120 });
    await shiftFor(A, taker, { startsInMin: 5, lengthMin: 120 });
    const h = await send(author, shiftId, { toStaffId: named.userID, note: "For you only" });
    const inbox = async (who: AuthData) =>
      (await workforce.listHandovers({}, { authData: who })).items.map((x) => x.id);
    expect(await inbox(named)).toContain(h.id);
    expect(await inbox(taker)).not.toContain(h.id);

    await onAccountErased({ version: 1, userId: named.userID });
    const [row] = (await handoversOf(A)).filter((r) => r.id === h.id);
    expect(row).toMatchObject({ toStaffId: null, toNextShift: false, readBy: null });

    // The person on the venue's next shift still finds nothing and reads nothing.
    expect(await inbox(taker)).not.toContain(h.id);
    expect(
      await outcome(
        workforce.readHandover({ idempotencyKey: idem(), id: h.id }, { authData: taker }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_handover_not_found" });
    // It stays with its author and the workforce.view holders.
    expect(
      (await workforce.listHandovers({ box: "sent" }, { authData: author })).items.map((x) => x.id),
    ).toContain(h.id);
    const all = await workforce.listHandovers({ box: "all" }, { authData: A.owner });
    expect(all.items.find((x) => x.id === h.id)).toMatchObject({
      toStaffId: null,
      canMarkRead: false,
    });
  });
});

describe("who reads a handover", () => {
  let id = "";

  beforeAll(async () => {
    const who = person(A, "Writer");
    const shiftId = await shiftFor({ ...A, staff: who }, who);
    id = (await send(who, shiftId, { toStaffId: A.next.userID, note: "Keys with Yusuf" })).id;
  });

  it("the recipient finds it in their inbox, marked to read", async () => {
    const inbox = await workforce.listHandovers({}, { authData: A.next });
    const h = inbox.items.find((x) => x.id === id);
    expect(h?.canMarkRead).toBe(true);
    expect(h?.note).toBe("Keys with Yusuf");
  });

  it("a colleague neither finds it nor reads the whole list", async () => {
    const inbox = await workforce.listHandovers({}, { authData: A.colleague });
    expect(inbox.items.map((x) => x.id)).not.toContain(id);
    expect(
      await outcome(workforce.listHandovers({ box: "all" }, { authData: A.colleague })),
    ).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect(
      await outcome(
        workforce.readHandover({ idempotencyKey: idem(), id }, { authData: A.colleague }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_handover_not_found" });
  });

  it("workforce.view holders see it in the whole list", async () => {
    const all = await workforce.listHandovers({ box: "all" }, { authData: A.owner });
    expect(all.items.map((x) => x.id)).toContain(id);
    expect(all.items.find((x) => x.id === id)?.canMarkRead).toBe(false);
  });

  it("only the recipient marks it read, once; a second read keeps the first time", async () => {
    const first = await workforce.readHandover(
      { idempotencyKey: idem(), id },
      { authData: A.next },
    );
    expect(first.readBy).toBe(A.next.userID);
    expect(first.canMarkRead).toBe(false);
    const again = await workforce.readHandover(
      { idempotencyKey: idem(), id },
      { authData: A.next },
    );
    expect(again.readAt).toBe(first.readAt);
  });

  it("an unknown box is refused", async () => {
    expect(await outcome(workforce.listHandovers({ box: "trash" }, { authData: A.next }))).toEqual({
      status: "invalid_argument",
      code: "workforce_invalid_argument",
    });
  });
});

describe("tenant isolation", () => {
  it("another academy reads, marks and hands over nothing of A's", async () => {
    const shiftId = await shiftFor(A, A.staff, { startsInMin: -100 });
    const h = await send(A.staff, shiftId, { toStaffId: A.next.userID });
    const bAll = await workforce.listHandovers({ box: "all" }, { authData: B.owner });
    expect(bAll.items.map((x) => x.id)).not.toContain(h.id);
    // B's people with the same user ids as A's recipient still reach nothing.
    const bNext = authAs({
      tenantID: B.tenantId,
      grants: [grant("coach", B.rootPath)],
      userID: A.next.userID,
      name: "Same id",
    });
    expect(
      await outcome(
        workforce.readHandover({ idempotencyKey: idem(), id: h.id }, { authData: bNext }),
      ),
    ).toEqual({
      status: "not_found",
      code: "workforce_handover_not_found",
    });
    expect((await workforce.listHandovers({}, { authData: bNext })).items).toEqual([]);
    expect(await outcome(send(B.staff, shiftId))).toEqual({
      status: "failed_precondition",
      code: "workforce_assignment_not_yours",
    });
  });
});

describe("90 days", () => {
  it("an expired handover is neither listed nor readable, and the purge deletes it", async () => {
    const who = person(A, "Old");
    const shiftId = await shiftFor({ ...A, staff: who }, who);
    const h = await send(who, shiftId, { toStaffId: A.next.userID });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      await em.nativeUpdate(
        HandoverRow,
        { id: h.id },
        { createdAt: minutesFromNow(-91 * 1440), expiresAt: minutesFromNow(-1440) },
      );
    });
    expect(
      (await workforce.listHandovers({}, { authData: A.next })).items.map((x) => x.id),
    ).not.toContain(h.id);
    expect(
      await outcome(
        workforce.readHandover({ idempotencyKey: idem(), id: h.id }, { authData: A.next }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_handover_not_found" });
    const r = await purgeHandovers();
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    expect((await handoversOf(A)).map((x) => x.id)).not.toContain(h.id);
    expect((await purgeHandovers()).deleted).toBe(0);
  });
});
