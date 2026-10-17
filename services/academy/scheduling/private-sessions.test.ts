import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people, scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { clearStaff } from "../../care/safety/testing";
import type { AuthData } from "../../lib/auth-data";
import { buildTestWorld, letters, type TestWorld } from "../people/testing";
import { PrivateBookingRow } from "./entities";
import { getOrm } from "./orm";
import { at } from "./test-world";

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
          consents: { photo: true, medical: true },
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
  await coachTeam(Q, [newPublicId("staff")]);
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
    expect(board.can).toEqual({ book: false, seePayments: false });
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
