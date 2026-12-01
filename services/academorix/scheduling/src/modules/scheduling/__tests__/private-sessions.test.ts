import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people, scheduling, settings } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import {
  buildTestWorld,
  letters,
  type TestWorld,
} from "../../../../../people/src/__tests__/testing";
import { PrivateBookingRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { at, dayFromNow } from "../../../__tests__/test-world";

/*
 * Private sessions (private-sessions.ts) against real people + commerce: availability and rate,
 * booking inside the window with clash checks, one commerce order per paying family (priced
 * from the rate, split per athlete), the coach's own view without payment, cancelling (the
 * unpaid invoice is voided), and tenant isolation (RLS fail-closed + another academy).
 */

let P: TestWorld;
let Q: TestWorld;
const staffId = newPublicId("staff");
const otherStaff = newPublicId("staff");
const qStaff = newPublicId("staff");
let coachAuth: AuthData;
let a1: string;
let a2: string;

async function athlete(w: TestWorld, teamId: string) {
  const r = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: {
        firstName: "Tariq",
        lastName: `Nasser${letters()}`,
        dateOfBirth: "2017-03-02",
        gender: "male",
      },
      guardians: [
        {
          firstName: "Mona",
          lastName: "Nasser",
          email: `mona.${letters()}@example.com`,
          phone: "+971 50 111 2222",
          relationship: "mother",
          // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
          communication: { channels: ["email"], language: "en" },
        },
      ],
      documents: [],
      enrollment: { teamId, jerseyNumber: null },
      membership: null,
    },
    { authData: w.owner },
  );
  return r.athlete.id;
}

async function coachTeam(w: TestWorld, coaches: string[]) {
  await scheduling.syncTeam(
    {
      teamId: toPublicId("team", fromPublicId("scope", w.teams.u10.scopeId)),
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      branchScopeId: w.branch.id,
      branchName: "Downtown",
      coachStaffIds: coaches,
      coaches: coaches.map((s, i) => ({
        staffId: s,
        userId: null,
        name: i === 0 ? "Omar Head" : "Lina Assist",
        title: i === 0 ? "Head coach" : "Coach",
        role: i === 0 ? "head_coach" : "assistant",
      })),
    },
    { authData: w.owner },
  );
}

const allWeek = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, from: "06:00", to: "22:00" }));

beforeAll(async () => {
  P = await buildTestWorld("pvs");
  Q = await buildTestWorld("pvsq");
  await coachTeam(P, [staffId, otherStaff]);
  await coachTeam(Q, [qStaff]);
  // Omar passes safety's vetting gate; Lina (otherStaff) has no credentials yet.
  await clearStaff([staffId], { authData: P.owner });
  a1 = await athlete(P, P.teams.u10.id);
  a2 = await athlete(P, P.teams.u10.id);
  const coachUser = newPublicId("user");
  await scheduling.syncPersonLinks(
    { userId: coachUser, links: [{ relation: "staff", targetId: staffId }] },
    { authData: P.owner },
  );
  coachAuth = authAs({
    tenantID: P.tenantId,
    userID: coachUser,
    grants: [grant("coach", P.teams.u10.scopePath)],
    name: "Omar Head",
  });
});

describe("availability + rate", () => {
  it("saves windows and a rate; overlapping windows and a bad rate are refused", async () => {
    const c = await scheduling.savePrivateCoach(
      {
        idempotencyKey: idem(),
        staffId,
        availability: allWeek,
        hourlyRate: { amountMinor: 20_000, currency: "AED" },
      },
      { authData: P.owner },
    );
    expect(c).toMatchObject({ staffId, name: "Omar Head", hourlyRate: { amountMinor: 20_000 } });
    expect(c.availability[0]).toMatchObject({ weekday: 1, branchName: "Downtown" });
    await expect(
      scheduling.savePrivateCoach(
        {
          idempotencyKey: idem(),
          staffId,
          availability: [
            { weekday: 1, from: "06:00", to: "10:00" },
            { weekday: 1, from: "09:00", to: "12:00" },
          ],
          hourlyRate: { amountMinor: 20_000, currency: "AED" },
        },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      scheduling.savePrivateCoach(
        {
          idempotencyKey: idem(),
          staffId,
          availability: allWeek,
          hourlyRate: { amountMinor: 10.5, currency: "AED" },
        },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      scheduling.savePrivateCoach(
        {
          idempotencyKey: idem(),
          staffId,
          availability: allWeek,
          hourlyRate: { amountMinor: 1, currency: "AED" },
        },
        { authData: coachAuth },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("booking", () => {
  let bookingId: string;

  it("books two athletes, prices from the rate and places one order per family", async () => {
    const b = await scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a1, a2],
        startsAt: at(3, "16:00").toISOString(),
        durationMinutes: 60,
        note: "Finishing",
      },
      { authData: P.owner },
    );
    bookingId = b.id;
    expect(b).toMatchObject({
      kind: "small_group",
      status: "booked",
      price: { amountMinor: 30_000, currency: "AED" }, // 200 × 1h × 1.5
      coach: { staffId, name: "Omar Head" },
      can: { cancel: true },
    });
    expect(b.athletes.map((x) => x.id).sort()).toEqual([a1, a2].sort());
    expect(b.payment?.invoices).toHaveLength(2);
    expect(b.payment?.status).toBe("unpaid");
    expect(b.payment?.invoices.every((i) => i.amount.amountMinor > 0)).toBe(true);
    const orders = await commerce.adminOrders({ payerUserId: undefined }, { authData: P.owner });
    const ids = new Set(b.payment!.invoices.map((i) => i.orderId));
    expect(orders.orders.filter((o) => ids.has(o.id))).toHaveLength(2);
  });

  it("refuses a clash, a time outside the window, and a coach with no availability", async () => {
    const clash = scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a1],
        startsAt: at(3, "16:30").toISOString(),
        durationMinutes: 30,
      },
      { authData: P.owner },
    );
    await expect(clash).rejects.toMatchObject({ code: "failed_precondition" });
    const late = scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a1],
        startsAt: at(4, "21:30").toISOString(),
        durationMinutes: 60,
      },
      { authData: P.owner },
    );
    await expect(late).rejects.toMatchObject({ code: "failed_precondition" });
    const none = scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId: otherStaff,
        athleteIds: [a1],
        startsAt: at(5, "16:00").toISOString(),
        durationMinutes: 60,
      },
      { authData: P.owner },
    );
    await expect(none).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("the coach sees his own bookings without payment and can't book", async () => {
    const board = await scheduling.privateSessions({ authData: coachAuth });
    expect(board.can).toEqual({ book: false, seePayments: false, request: false });
    expect(board.coaches.map((c) => c.staffId)).toEqual([staffId]);
    expect(board.bookings.find((x) => x.id === bookingId)?.payment).toBeNull();
    expect(board.coaches[0]!.bookedMinutesThisWeek).toBe(60);
    await expect(
      scheduling.createPrivateBooking(
        {
          idempotencyKey: idem(),
          staffId,
          athleteIds: [a1],
          startsAt: at(5, "09:00").toISOString(),
          durationMinutes: 30,
        },
        { authData: coachAuth },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("a family sees its own athlete's booking and the offer list, never other children", async () => {
    const parentUser = newPublicId("user");
    await scheduling.syncPersonLinks(
      { userId: parentUser, links: [{ relation: "guardian", targetId: a1 }] },
      { authData: P.owner },
    );
    const parent = authAs({ tenantID: P.tenantId, userID: parentUser, grants: [], name: "Mona" });
    const board = await scheduling.privateSessions({ authData: parent });
    expect(board.can).toEqual({ book: false, seePayments: false, request: true });
    expect(board.timeZone).toBeTruthy();
    expect(board.athletes.map((x) => x.id)).toEqual([a1]);
    // Only coaches with availability are offered (otherStaff has none).
    expect(board.coaches.map((c) => c.staffId)).toEqual([staffId]);
    const mine = board.bookings.find((x) => x.id === bookingId);
    expect(mine?.athletes.map((x) => x.id)).toEqual([a1]);
    // Not the payer of record: no invoice lines, and no staff cancel.
    expect(mine?.payment).toBeNull();
    expect(mine?.can.cancel).toBe(false);

    const stranger = authAs({
      tenantID: P.tenantId,
      userID: newPublicId("user"),
      grants: [],
      name: "Nobody",
    });
    await expect(scheduling.privateSessions({ authData: stranger })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("cancels with a reason: unpaid invoices are voided; again is a no-op", async () => {
    await expect(
      scheduling.cancelPrivateBooking(
        { idempotencyKey: idem(), id: bookingId, reason: " " },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const c = await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: bookingId, reason: "Coach unwell" },
      { authData: P.owner },
    );
    expect(c).toMatchObject({ status: "cancelled", cancelReason: "Coach unwell" });
    expect(c.payment?.invoices.every((i) => i.status === "void")).toBe(true);
    expect(c.payment?.status).toBe("void");
    const again = await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: bookingId, reason: "Coach unwell" },
      { authData: P.owner },
    );
    expect(again.status).toBe("cancelled");
  });

  it("a free booking places no order", async () => {
    const b = await scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a1],
        startsAt: at(6, "10:00").toISOString(),
        durationMinutes: 45,
        charge: false,
      },
      { authData: P.owner },
    );
    expect(b.price).toBeNull();
    expect(b.payment).toEqual({ status: "free", invoices: [] });
  });
});

describe("vetting gate (row 2.56)", () => {
  it("an upcoming booking whose coach isn't cleared shows it to staff, never to the family", async () => {
    // A family request isn't gated (staff are, when they propose), so it stands in for a booking
    // whose coach's clearance lapsed after it was made.
    await scheduling.savePrivateCoach(
      {
        idempotencyKey: idem(),
        staffId: otherStaff,
        availability: allWeek,
        hourlyRate: { amountMinor: 20_000, currency: "AED" },
      },
      { authData: P.owner },
    );
    const parentUser = newPublicId("user");
    await scheduling.syncPersonLinks(
      { userId: parentUser, links: [{ relation: "guardian", targetId: a1 }] },
      { authData: P.owner },
    );
    const family = authAs({ tenantID: P.tenantId, userID: parentUser, grants: [], name: "Mona" });
    const r = await scheduling.requestPrivateSession(
      {
        idempotencyKey: idem(),
        staffId: otherStaff,
        athleteIds: [a1],
        preferredSlots: [at(11, "11:00").toISOString()],
        durationMinutes: 60,
        note: null,
      },
      { authData: family },
    );
    expect(r.coachNotCleared).toBe(false);
    const staffView = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === r.id,
    );
    expect(staffView?.coachNotCleared).toBe(true);
    const familyView = (await scheduling.privateSessions({ authData: family })).bookings.find(
      (x) => x.id === r.id,
    );
    expect(familyView?.coachNotCleared).toBe(false);
    // Omar is cleared: his upcoming bookings carry no flag.
    const board = await scheduling.privateSessions({ authData: P.owner });
    expect(
      board.bookings.filter((x) => x.coach.staffId === staffId).every((x) => !x.coachNotCleared),
    ).toBe(true);
  });

  it("a coach without a background check can't be booked until safety verifies it", async () => {
    await scheduling.savePrivateCoach(
      {
        idempotencyKey: idem(),
        staffId: otherStaff,
        availability: allWeek,
        hourlyRate: { amountMinor: 20_000, currency: "AED" },
      },
      { authData: P.owner },
    );
    const before = await scheduling.privateSessions({ authData: P.owner });
    expect(before.coaches.find((c) => c.staffId === otherStaff)?.cleared).toBe(false);
    expect(before.coaches.find((c) => c.staffId === staffId)?.cleared).toBe(true);
    const req = {
      staffId: otherStaff,
      athleteIds: [a2],
      startsAt: at(8, "10:00").toISOString(),
      durationMinutes: 60,
      charge: false,
    };
    const refused = scheduling.createPrivateBooking(
      { idempotencyKey: idem(), ...req },
      { authData: P.owner },
    );
    await expect(refused).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(refused).rejects.toThrow(/background check missing/);
    await clearStaff([otherStaff], { authData: P.owner });
    const b = await scheduling.createPrivateBooking(
      { idempotencyKey: idem(), ...req },
      { authData: P.owner },
    );
    expect(b.status).toBe("booked");
    const after = await scheduling.privateSessions({ authData: P.owner });
    expect(after.coaches.find((c) => c.staffId === otherStaff)?.cleared).toBe(true);
    // Once safety verifies the check, the flag clears on the coach's upcoming bookings too.
    expect(
      after.bookings.filter((x) => x.coach.staffId === otherStaff).every((x) => !x.coachNotCleared),
    ).toBe(true);
  });
});

describe("policy (§13.4): payer cancel window + no-show", () => {
  const book = (days: number, hhmm: string) =>
    scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a1],
        startsAt: at(days, hhmm).toISOString(),
        durationMinutes: 30,
      },
      { authData: P.owner },
    );
  const payerOf = async (id: string) => {
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: P.tenantId }, (em) =>
      em.findOneOrFail(PrivateBookingRow, { id }, { filters: { scope: false } }),
    );
    return authAs({
      tenantID: P.tenantId,
      userID: row.orders[0]!.payerUserId,
      grants: [],
      name: "Mona Nasser",
    });
  };
  /** Move a booking into the past (a create refuses past times). */
  const started = async (id: string) => {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: P.tenantId }, (em) =>
      em.nativeUpdate(
        PrivateBookingRow,
        { id },
        { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() - 1_800_000) },
      ),
    );
  };
  const putSetting = (key: string, value: unknown) =>
    settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key, value },
      { authData: P.owner },
    );

  it("the payer cancels inside the window (default 24 h): orders cancelled, not late", async () => {
    const b = await book(3, "08:00");
    const payer = await payerOf(b.id);
    const c = await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: b.id, reason: "Away that weekend" },
      { authData: payer },
    );
    expect(c).toMatchObject({ status: "cancelled", lateCancel: false });
    const staffView = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === b.id,
    );
    expect(staffView?.payment?.status).toBe("void");
  });

  it("quotes the payer's cancel: free before the cutoff, the kept fee after it", async () => {
    const b = await book(3, "09:00");
    const payer = await payerOf(b.id);
    // The payer reads the board as the athlete's guardian (a family viewer).
    await scheduling.syncPersonLinks(
      { userId: payer.userID, links: [{ relation: "guardian", targetId: a1 }] },
      { authData: P.owner },
    );
    const quoteOf = async () =>
      (await scheduling.privateSessions({ authData: payer })).bookings.find((x) => x.id === b.id)
        ?.cancelQuote;
    // api-e2e (ACA-482): a family can't book, whatever it sends (was a 400 on a bad staff id).
    await expect(
      scheduling.createPrivateBooking(
        {
          idempotencyKey: idem(),
          staffId: "stf_x",
          athleteIds: [a1],
          startsAt: "",
          durationMinutes: 1,
        },
        { authData: payer },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect(await quoteOf()).toMatchObject({
      late: false,
      freeUntil: new Date(Date.parse(b.startsAt) - 24 * 3_600_000).toISOString(),
      fee: b.price,
    });
    await putSetting("privateSessions.cancelHoursBefore", 168);
    expect(await quoteOf()).toMatchObject({ late: true, fee: b.price });
    // Staff cancel freely: no quote.
    const staffView = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === b.id,
    );
    expect(staffView?.cancelQuote).toBeNull();
  });

  it("after the cutoff it is a late cancel: reason recorded, commerce keeps the order", async () => {
    await putSetting("privateSessions.cancelHoursBefore", 168);
    const b = await book(4, "08:00");
    const payer = await payerOf(b.id);
    const c = await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: b.id, reason: "Changed plans" },
      { authData: payer },
    );
    expect(c).toMatchObject({
      status: "cancelled",
      lateCancel: true,
      cancelReason: "Changed plans",
    });
    const staffView = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === b.id,
    );
    expect(staffView?.payment?.status).toBe("unpaid");
  });

  it("someone who is neither staff nor the payer gets not_found", async () => {
    const b = await book(5, "08:00");
    const stranger = authAs({
      tenantID: P.tenantId,
      userID: newPublicId("user"),
      grants: [],
      name: "Stranger",
    });
    await expect(
      scheduling.cancelPrivateBooking(
        { idempotencyKey: idem(), id: b.id, reason: "x" },
        { authData: stranger },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("no-show: refused before the start; the coach marks it after; fee `full` keeps orders", async () => {
    const b = await book(5, "09:00");
    await expect(
      scheduling.markPrivateNoShow({ idempotencyKey: idem(), id: b.id }, { authData: coachAuth }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await started(b.id);
    const n = await scheduling.markPrivateNoShow(
      { idempotencyKey: idem(), id: b.id },
      { authData: coachAuth },
    );
    expect(n).toMatchObject({ status: "no_show", payment: null });
    const again = await scheduling.markPrivateNoShow(
      { idempotencyKey: idem(), id: b.id },
      { authData: coachAuth },
    );
    expect(again.status).toBe("no_show");
    const coachBoard = await scheduling.privateSessions({ authData: coachAuth });
    expect(coachBoard.bookings.find((x) => x.id === b.id)?.status).toBe("no_show");
    const staffView = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === b.id,
    );
    expect(staffView?.payment?.status).toBe("unpaid");
    await expect(
      scheduling.cancelPrivateBooking(
        { idempotencyKey: idem(), id: b.id, reason: "late" },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("no-show with fee `none` cancels the orders", async () => {
    await putSetting("privateSessions.noShowFee", "none");
    const b = await book(6, "08:00");
    await started(b.id);
    const n = await scheduling.markPrivateNoShow(
      { idempotencyKey: idem(), id: b.id },
      { authData: P.owner },
    );
    expect(n.status).toBe("no_show");
    expect(n.payment?.status).toBe("void");
  });
});

describe("family requests (row 4.36)", () => {
  let family: AuthData;
  let requestId: string;
  const slots = () => [at(9, "11:00").toISOString(), at(9, "13:00").toISOString()];

  beforeAll(async () => {
    const parentUser = newPublicId("user");
    await scheduling.syncPersonLinks(
      { userId: parentUser, links: [{ relation: "guardian", targetId: a1 }] },
      { authData: P.owner },
    );
    family = authAs({ tenantID: P.tenantId, userID: parentUser, grants: [], name: "Mona" });
  });

  const ask = (athleteIds: string[], preferredSlots: string[], who: AuthData = family) =>
    scheduling.requestPrivateSession(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds,
        preferredSlots,
        durationMinutes: 60,
        note: "Weak foot",
      },
      { authData: who },
    );

  it("a guardian requests for his own child only, with 1–3 future preferred times", async () => {
    await expect(ask([a2], slots())).rejects.toMatchObject({ code: "permission_denied" });
    await expect(ask([a1], [])).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(ask([a1], [new Date(Date.now() - 3_600_000).toISOString()])).rejects.toMatchObject(
      { code: "invalid_argument" },
    );
    const r = await ask([a1], [slots()[1]!, slots()[0]!]);
    requestId = r.id;
    expect(r).toMatchObject({
      status: "requested",
      price: null,
      payment: null,
      preferredSlots: slots(),
      startsAt: slots()[0],
      note: "Weak foot",
      can: { cancel: true, accept: false, propose: false, markNoShow: false },
    });
    const staff = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === requestId,
    );
    expect(staff?.can).toMatchObject({ propose: true, cancel: true });
    // A request is not a booking: no order yet.
    expect(staff?.payment).toBeNull();
  });

  it("staff propose one of the preferred times, priced; the family can then accept", async () => {
    await expect(
      scheduling.proposePrivateSession(
        { idempotencyKey: idem(), id: requestId, startsAt: at(9, "15:00").toISOString() },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      scheduling.proposePrivateSession(
        { idempotencyKey: idem(), id: requestId, startsAt: slots()[1]! },
        { authData: family },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const p = await scheduling.proposePrivateSession(
      { idempotencyKey: idem(), id: requestId, startsAt: slots()[1]! },
      { authData: P.owner },
    );
    expect(p).toMatchObject({
      status: "proposed",
      startsAt: slots()[1],
      price: { amountMinor: 20_000, currency: "AED" },
    });
    const mine = (await scheduling.privateSessions({ authData: family })).bookings.find(
      (x) => x.id === requestId,
    );
    expect(mine?.can).toMatchObject({ accept: true, cancel: true });
  });

  it("someone else can't accept; the family accepts, which books it and raises the invoice", async () => {
    const stranger = authAs({
      tenantID: P.tenantId,
      userID: newPublicId("user"),
      grants: [],
      name: "Nobody",
    });
    await expect(
      scheduling.acceptPrivateSession(
        { idempotencyKey: idem(), id: requestId },
        { authData: stranger },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const b = await scheduling.acceptPrivateSession(
      { idempotencyKey: idem(), id: requestId },
      { authData: family },
    );
    expect(b).toMatchObject({ status: "booked", can: { accept: false } });
    const staff = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === requestId,
    );
    expect(staff?.payment?.invoices).toHaveLength(1);
    expect(staff?.payment?.invoices[0]?.amount).toEqual({ amountMinor: 20_000, currency: "AED" });
    const again = await scheduling.acceptPrivateSession(
      { idempotencyKey: idem(), id: requestId },
      { authData: family },
    );
    expect(again.status).toBe("booked");
    // Booked now: re-proposing is refused.
    await expect(
      scheduling.proposePrivateSession(
        { idempotencyKey: idem(), id: requestId, startsAt: slots()[0]! },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("accepting a time that now clashes is refused; the family withdraws for free", async () => {
    const r = await ask([a1], [at(10, "09:00").toISOString()]);
    await scheduling.proposePrivateSession(
      { idempotencyKey: idem(), id: r.id, startsAt: r.preferredSlots[0]! },
      { authData: P.owner },
    );
    // Staff book the coach at that time before the family accepts.
    await scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [a2],
        startsAt: at(10, "09:00").toISOString(),
        durationMinutes: 30,
        charge: false,
      },
      { authData: P.owner },
    );
    await expect(
      scheduling.acceptPrivateSession({ idempotencyKey: idem(), id: r.id }, { authData: family }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const w = await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: r.id, reason: "Found another time" },
      { authData: family },
    );
    expect(w).toMatchObject({ status: "cancelled", lateCancel: false, payment: null });
  });
});

describe("own price and the price seen (ACA-745)", () => {
  let payer1: AuthData;
  let other: AuthData;
  const slot = (day: number) => at(day, "09:00").toISOString();

  /** Who pays for an athlete, as scheduling reads it: the registration payer, else the primary guardian. */
  const payerOf = async (athleteId: string) => {
    const r = await people.billingNames(
      { athleteIds: [athleteId], userIds: [] },
      { authData: P.owner },
    );
    return r.athletes[0]!.payerUserId ?? r.athletes[0]!.primaryGuardianUserId;
  };

  beforeAll(async () => {
    const u1 = await payerOf(a1);
    if (!u1) throw new Error("the first athlete has no paying guardian");
    // The payer of a1 may ask for both athletes (a small group); the other family member pays nothing.
    await scheduling.syncPersonLinks(
      {
        userId: u1,
        links: [
          { relation: "guardian", targetId: a1 },
          { relation: "guardian", targetId: a2 },
        ],
      },
      { authData: P.owner },
    );
    payer1 = authAs({ tenantID: P.tenantId, userID: u1, grants: [], name: "Mona" });
    const otherUser = newPublicId("user");
    await scheduling.syncPersonLinks(
      { userId: otherUser, links: [{ relation: "guardian", targetId: a1 }] },
      { authData: P.owner },
    );
    other = authAs({ tenantID: P.tenantId, userID: otherUser, grants: [], name: "Uncle" });
  });

  /** A family request at `day` 09:00, proposed by staff; the proposal as `who` reads it. */
  async function proposal(athleteIds: string[], day: number, who: AuthData) {
    const r = await scheduling.requestPrivateSession(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds,
        preferredSlots: [slot(day)],
        durationMinutes: 60,
      },
      { authData: who },
    );
    const staffView = await scheduling.proposePrivateSession(
      { idempotencyKey: idem(), id: r.id, startsAt: slot(day) },
      { authData: P.owner },
    );
    const mine = (await scheduling.privateSessions({ authData: who })).bookings.find(
      (x) => x.id === r.id,
    )!;
    return { id: r.id, staffView, mine };
  }

  const accept = (
    id: string,
    who: AuthData,
    priceSeen?: { amountMinor: number; currency: string },
  ) =>
    scheduling.acceptPrivateSession({ idempotencyKey: idem(), id, priceSeen }, { authData: who });

  it("a one-to-one proposal: the payer's own price is the whole price; staff and non-payers have none", async () => {
    const p = await proposal([a1], 21, payer1);
    expect(p.mine).toMatchObject({
      status: "proposed",
      price: { amountMinor: 20_000, currency: "AED" },
      ownPrice: { amountMinor: 20_000, currency: "AED" },
    });
    // Staff pay nothing; a family member who is not the payer sees no own price.
    expect(p.staffView.ownPrice).toBeNull();
    const asOther = (await scheduling.privateSessions({ authData: other })).bookings.find(
      (x) => x.id === p.id,
    );
    expect(asOther?.ownPrice ?? null).toBeNull();
    // It is only for a proposal: not a request, not once booked.
    const booked = await accept(p.id, payer1, p.mine.ownPrice!);
    expect(booked).toMatchObject({ status: "booked", ownPrice: null });
    expect(booked.payment?.invoices[0]?.amount).toEqual(p.mine.ownPrice);
  });

  it("a small group splits the price: each family's own price is its athlete's share", async () => {
    const p = await proposal([a1, a2], 22, payer1);
    expect(p.mine).toMatchObject({
      kind: "small_group",
      price: { amountMinor: 30_000, currency: "AED" }, // 200 × 1h × 1.5
      ownPrice: { amountMinor: 15_000, currency: "AED" },
    });
    // The same rule as the orders: accepted with no priceSeen (an old client), one share invoiced.
    const booked = await accept(p.id, payer1);
    expect(booked.status).toBe("booked");
    expect(booked.payment?.invoices.map((i) => i.amount)).toEqual([p.mine.ownPrice]);
  });

  it("refuses a changed price before anything is booked or invoiced; the right price is accepted", async () => {
    const p = await proposal([a1], 23, payer1);
    const refused = {
      code: "failed_precondition",
      message: expect.stringContaining("price changed"),
    };
    await expect(
      accept(p.id, payer1, { amountMinor: 19_999, currency: "AED" }),
    ).rejects.toMatchObject(refused);
    // Another currency never matches, whatever the amount.
    await expect(
      accept(p.id, payer1, { amountMinor: 20_000, currency: "SAR" }),
    ).rejects.toMatchObject(refused);
    const still = (await scheduling.privateSessions({ authData: P.owner })).bookings.find(
      (x) => x.id === p.id,
    );
    expect(still).toMatchObject({ status: "proposed", payment: null });
    const ok = await accept(p.id, payer1, { amountMinor: 20_000, currency: "AED" });
    expect(ok.status).toBe("booked");
  });

  it("refuses the old price after the academy re-proposes at a new rate", async () => {
    const save = (amountMinor: number) =>
      scheduling.savePrivateCoach(
        {
          idempotencyKey: idem(),
          staffId,
          availability: allWeek,
          hourlyRate: { amountMinor, currency: "AED" },
        },
        { authData: P.owner },
      );
    const p = await proposal([a1], 24, payer1);
    expect(p.mine.ownPrice).toEqual({ amountMinor: 20_000, currency: "AED" });
    try {
      await save(25_000);
      await scheduling.proposePrivateSession(
        { idempotencyKey: idem(), id: p.id, startsAt: slot(24) },
        { authData: P.owner },
      );
      await expect(accept(p.id, payer1, p.mine.ownPrice!)).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringContaining("price changed"),
      });
      const now = (await scheduling.privateSessions({ authData: payer1 })).bookings.find(
        (x) => x.id === p.id,
      );
      expect(now?.ownPrice).toEqual({ amountMinor: 25_000, currency: "AED" });
      const ok = await accept(p.id, payer1, now!.ownPrice!);
      expect(ok.payment?.invoices[0]?.amount).toEqual({ amountMinor: 25_000, currency: "AED" });
    } finally {
      await save(20_000);
    }
  });

  it("a caller who pays for none of the athletes cannot accept on a price", async () => {
    const p = await proposal([a1], 25, other);
    expect(p.mine.ownPrice).toBeNull();
    await expect(accept(p.id, other, p.staffView.price!)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // Without priceSeen it behaves as before: the requester accepts.
    const ok = await accept(p.id, other);
    expect(ok.status).toBe("booked");
  });
});

describe("a coach's own availability (spec 057 V.37)", () => {
  it("the coach sets his own windows; the rate stays; another coach's and another academy's are not found", async () => {
    const before = (await scheduling.privateSessions({ authData: P.owner })).coaches.find(
      (c) => c.staffId === staffId,
    )!;
    const mon = [{ weekday: 1, from: "16:00", to: "19:00" }];
    const c = await scheduling.savePrivateAvailability(
      { idempotencyKey: idem(), staffId, availability: mon },
      { authData: coachAuth },
    );
    expect(c.availability).toEqual([{ ...mon[0], branchName: "Downtown" }]);
    expect(c.hourlyRate).toEqual(before.hourlyRate);
    await expect(
      scheduling.savePrivateAvailability(
        { idempotencyKey: idem(), staffId: otherStaff, availability: mon },
        { authData: coachAuth },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      scheduling.savePrivateAvailability(
        { idempotencyKey: idem(), staffId, availability: mon },
        { authData: Q.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      scheduling.savePrivateAvailability(
        {
          idempotencyKey: idem(),
          staffId,
          availability: [
            { weekday: 2, from: "10:00", to: "12:00" },
            { weekday: 2, from: "11:00", to: "13:00" },
          ],
        },
        { authData: coachAuth },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a first save creates the profile at rate 0; staff with facilities.book keep the set rate", async () => {
    // Q's coach has no profile yet.
    const first = await scheduling.savePrivateAvailability(
      { idempotencyKey: idem(), staffId: qStaff, availability: allWeek },
      { authData: Q.owner },
    );
    expect(first.availability).toHaveLength(7);
    expect(first.hourlyRate.amountMinor).toBe(0);
    expect(first.hourlyRate.currency).toMatch(/^[A-Z]{3}$/);
    // Lina already has 20_000 from the vetting-gate test.
    const c = await scheduling.savePrivateAvailability(
      { idempotencyKey: idem(), staffId: otherStaff, availability: allWeek },
      { authData: P.owner },
    );
    expect(c.availability).toHaveLength(7);
    expect(c.hourlyRate.amountMinor).toBe(20_000);
    // Put Omar back on the whole week for anything that runs after.
    await scheduling.savePrivateAvailability(
      { idempotencyKey: idem(), staffId, availability: allWeek },
      { authData: P.owner },
    );
  });
});

describe("availability exceptions (spec 057 V.27 / C5)", () => {
  it("the coach marks days away; booking him then is refused; removing frees him", async () => {
    const list = await scheduling.addAvailabilityException(
      {
        idempotencyKey: idem(),
        staffId,
        from: dayFromNow(40),
        until: dayFromNow(41),
        reason: "tournament",
      },
      { authData: coachAuth },
    );
    const ex = list.exceptions.find((e) => e.from === dayFromNow(40))!;
    expect(ex).toMatchObject({ until: dayFromNow(41), reason: "tournament" });
    await expect(
      scheduling.createPrivateBooking(
        {
          idempotencyKey: idem(),
          staffId,
          athleteIds: [a1],
          startsAt: at(41, "16:00").toISOString(),
          durationMinutes: 30,
        },
        { authData: P.owner },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("away"),
    });
    const read = await scheduling.availabilityExceptions({ staffId }, { authData: P.owner });
    expect(read.exceptions.map((e) => e.id)).toContain(ex.id);
    const after = await scheduling.removeAvailabilityException(
      { idempotencyKey: idem(), staffId, id: ex.id },
      { authData: coachAuth },
    );
    expect(after.exceptions.map((e) => e.id)).not.toContain(ex.id);
  });

  it("refuses bad days and hides another coach's or academy's exceptions", async () => {
    await expect(
      scheduling.addAvailabilityException(
        {
          idempotencyKey: idem(),
          staffId,
          from: dayFromNow(5),
          until: dayFromNow(4),
          reason: "leave",
        },
        { authData: coachAuth },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      scheduling.availabilityExceptions({ staffId: otherStaff }, { authData: coachAuth }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      scheduling.availabilityExceptions({ staffId }, { authData: Q.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("isolation", () => {
  it("another academy sees none of these bookings or coaches", async () => {
    const board = await scheduling.privateSessions({ authData: Q.owner });
    expect(board.bookings).toEqual([]);
    expect(board.coaches.map((c) => c.staffId)).not.toContain(staffId);
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    const n = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM private_bookings");
    expect(n[0]!.n).toBe("0");
    const mine = await withTenant(orm, { tenantID: P.tenantId }, (em) =>
      em.count(PrivateBookingRow, {}, { filters: { scope: false } }),
    );
    expect(mine).toBeGreaterThan(0);
  });
});
