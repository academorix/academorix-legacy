import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import type {
  AttendanceCorrectedV1,
  AttendanceRecordedV1,
} from "../../../../../../academy/attendance/src/modules/attendance/events/events.event";
import type {
  SessionBookingChangedV1,
  SessionChangedV1,
} from "../../../../../../academy/scheduling/src/infra/topics";
import { MembershipRow } from "../../../database/entities/entities";
import { systemActor, writeOp } from "../../commerce/services/op";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import {
  applySuspensionRelease,
  suspendedReservations,
  onAttendanceCorrected,
  onAttendanceRecorded,
  onSessionBookingChanged,
  onSessionChanged,
} from "../listeners/consumption";

/*
 * Spec 058 E.14 / E.15: attendance consumes, corrections reverse and re-apply, cancels follow the
 * policy version locked on the booking — each idempotent on its event. Fundings are seeded as
 * the funding engine (E.10) will write them: a pack grant, a reserve txn, a reserved funding.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;

type Mark = AttendanceRecordedV1["status"];

describe("session units follow attendance and cancellations", () => {
  let A: World;
  let B: World;

  const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

  const policy = async (w: World, terms: Record<string, unknown> = {}) => {
    const id = randomUUID();
    await sql(
      w,
      `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
       VALUES (?, ${T}, ?::ltree,
         (SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions WHERE scope_path = ?::ltree),
         current_date, ?::jsonb, now())`,
      [id, w.rootPath, w.rootPath, JSON.stringify(terms)],
    );
    return id;
  };

  /** A pack of `units` for a new athlete and a reserved booking of `cost` units on `session`. */
  const booked = async (
    w: World,
    opts: {
      policyId: string;
      session?: string;
      deadline?: Date;
      units?: number;
      cost?: number;
      athlete?: string;
      /** A funding that draws no units (PAYG, E.22). */
      noDraws?: boolean;
      /** The grant is a membership's allowance (row uuid). */
      membership?: string;
    },
  ) => {
    const athlete = opts.athlete ?? newPublicId("athlete");
    const session = opts.session ?? newPublicId("event");
    const booking = newPublicId("sessionBooking");
    const a = fromPublicId("athlete", athlete);
    const grant = randomUUID();
    const units = opts.units ?? 2;
    const cost = opts.cost ?? 1;
    const g = randomUUID();
    const r = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at, membership_id)
       VALUES (?, ${T}, ?, ?, ?, 'pack', ?, current_date, now(), ?)`,
      [grant, `pack:${grant}:0`, a, randomUUID(), units, opts.membership ?? null],
    );
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, 'grant', ?, ?, now())`,
      [g, `grant:${grant}`, a],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'issued', ?), (${T}, ?, ?, 'available', ?)`,
      [g, grant, -units, g, grant, units],
    );
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, booking_id, at)
       VALUES (?, ${T}, 'reserve', ?, ?, ?, now())`,
      [r, `reserve:${booking}`, a, fromPublicId("sessionBooking", booking)],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'available', ?), (${T}, ?, ?, 'reserved', ?)`,
      [r, grant, -cost, r, grant, cost],
    );
    await sql(
      w,
      `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
         status, source, draws, units, policy_version_id, cancel_deadline, created_at, updated_at)
       VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'pack', ?::jsonb, ?, ?, ?, now(), now())`,
      [
        randomUUID(),
        fromPublicId("sessionBooking", booking),
        fromPublicId("event", session),
        a,
        randomUUID(),
        JSON.stringify(opts.noDraws ? [] : [{ grantId: grant, units: cost }]),
        cost,
        opts.policyId,
        (opts.deadline ?? new Date(Date.now() + 48 * HOUR)).toISOString(),
      ],
    );
    return { athlete, session, booking, grant };
  };

  /** Non-zero buckets of one grant, plus the funding status. */
  const state = async (w: World, b: { grant: string; booking: string }) => {
    const rows = await sql<{ bucket: string; u: number }>(
      w,
      `SELECT bucket, SUM(units)::int AS u FROM entitlement_entries
        WHERE grant_id = ? AND bucket NOT IN ('issued') GROUP BY bucket`,
      [b.grant],
    );
    const f = await sql<{ status: string }>(
      w,
      `SELECT status FROM booking_fundings WHERE booking_id = ?`,
      [fromPublicId("sessionBooking", b.booking)],
    );
    return {
      status: f[0]?.status,
      ...Object.fromEntries(rows.filter((r) => r.u !== 0).map((r) => [r.bucket, r.u])),
    };
  };

  const base = (
    w: World,
    b: { session: string; athlete: string },
    status: Mark,
    revision: number,
  ) => {
    const id = `aev-${randomUUID()}`;
    return {
      version: 1 as const,
      dedupeKey: id,
      attendanceEventId: id,
      tenantId: w.tenantId,
      eventId: b.session,
      athleteId: b.athlete,
      teamId: newPublicId("team"),
      scopePath: w.rootPath,
      status,
      chargeable: status === "present" || status === "late",
      revision,
      occurredAt: new Date().toISOString(),
    };
  };
  const recorded = (w: World, b: { session: string; athlete: string }, status: Mark) =>
    base(w, b, status, 1) satisfies AttendanceRecordedV1;
  const corrected = (
    w: World,
    b: { session: string; athlete: string },
    prev: { attendanceEventId: string; status: Mark },
    status: Mark,
    revision: number,
  ): AttendanceCorrectedV1 => ({
    ...base(w, b, status, revision),
    supersedesEventId: prev.attendanceEventId,
    previousStatus: prev.status,
    source: "correction",
  });

  const cancelled = (
    w: World,
    b: { booking: string; session: string; athlete: string },
    at: Date,
  ): SessionBookingChangedV1 => ({
    version: 1,
    dedupeKey: `session-booking.cancelled:${b.booking}`,
    tenantId: w.tenantId,
    bookingId: b.booking,
    eventId: b.session,
    athleteId: b.athlete,
    scopePath: w.rootPath,
    kind: "cancelled",
    startsAt: new Date(Date.now() + 72 * HOUR).toISOString(),
    at: at.toISOString(),
    occurredAt: new Date().toISOString(),
  });

  beforeAll(async () => {
    A = await makeWorld("ca");
    B = await makeWorld("cb");
  });

  it("present consumes the reservation once; a redelivered event changes nothing", async () => {
    const b = await booked(A, { policyId: await policy(A) });
    const msg = recorded(A, b, "present");
    await onAttendanceRecorded(msg);
    await onAttendanceRecorded(msg);
    expect(await state(A, b)).toEqual({ status: "consumed", available: 1, consumed: 1 });
  });

  it("a correction reverses and re-applies; a repeated or older revision is ignored", async () => {
    const b = await booked(A, { policyId: await policy(A) });
    const r1 = recorded(A, b, "present");
    await onAttendanceRecorded(r1);
    const r2 = corrected(A, b, r1, "absent", 2);
    await onAttendanceCorrected(r2);
    // Default policy: a no-show forfeits the reserved unit.
    expect(await state(A, b)).toEqual({ status: "forfeited", available: 1, forfeited: 1 });
    const r3 = corrected(A, b, r2, "excused", 3);
    await onAttendanceCorrected(r3);
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
    await onAttendanceCorrected(r2);
    await onAttendanceRecorded(r1);
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
    const txns = await sql<{ kind: string; n: number }>(
      A,
      `SELECT kind, COUNT(*)::int AS n FROM entitlement_txns
        WHERE booking_id = ? GROUP BY kind ORDER BY kind`,
      [fromPublicId("sessionBooking", b.booking)],
    );
    expect(txns).toEqual([
      { kind: "consume", n: 1 },
      { kind: "forfeit", n: 1 },
      { kind: "release", n: 1 },
      { kind: "reserve", n: 1 },
      { kind: "reverse", n: 2 },
    ]);
  });

  it("a funding without unit draws still follows a correction", async () => {
    const b = await booked(A, { policyId: await policy(A), noDraws: true });
    const r1 = recorded(A, b, "present");
    await onAttendanceRecorded(r1);
    expect((await state(A, b)).status).toBe("consumed");
    await onAttendanceCorrected(corrected(A, b, r1, "excused", 2));
    expect((await state(A, b)).status).toBe("released");
  });

  it("a correction delivered before the original wins; the original then is a no-op", async () => {
    const b = await booked(A, { policyId: await policy(A) });
    const r1 = recorded(A, b, "present");
    await onAttendanceCorrected(corrected(A, b, r1, "absent", 2));
    await onAttendanceRecorded(r1);
    expect(await state(A, b)).toEqual({ status: "forfeited", available: 1, forfeited: 1 });
  });

  it("the policy version locked on the booking decides a no-show", async () => {
    const b = await booked(A, { policyId: await policy(A, { noShow: "release" }) });
    await onAttendanceRecorded(recorded(A, b, "absent"));
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
  });

  it("E.36: an excused absence earns one make-up lot when the policy says so; a correction takes it back", async () => {
    const lots = async (athlete: string) =>
      sql<{ units: number; available: number }>(
        A,
        `SELECT g.units, COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                 WHERE e.grant_id = g.id AND e.bucket = 'available'), 0)::int AS available
           FROM entitlement_grants g WHERE g.athlete_id = ? AND g.source = 'make_up'
          ORDER BY g.granted_at`,
        [fromPublicId("athlete", athlete)],
      );
    const off = await booked(A, { policyId: await policy(A) });
    await onAttendanceRecorded(recorded(A, off, "excused"));
    expect(await lots(off.athlete)).toEqual([]);

    const b = await booked(A, { policyId: await policy(A, { excusedMakeUp: true }) });
    const r1 = recorded(A, b, "excused");
    await onAttendanceRecorded(r1);
    await onAttendanceRecorded(r1);
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
    expect(await lots(b.athlete)).toEqual([{ units: 1, available: 1 }]);
    // Corrected to present: the unit is consumed and the unused make-up lot goes back.
    const r2 = corrected(A, b, r1, "present", 2);
    await onAttendanceCorrected(r2);
    expect((await state(A, b)).status).toBe("consumed");
    expect(await lots(b.athlete)).toEqual([{ units: 1, available: 0 }]);
    // And back to excused: a fresh lot for the new revision.
    await onAttendanceCorrected(corrected(A, b, r2, "excused", 3));
    expect(await lots(b.athlete)).toEqual([
      { units: 1, available: 0 },
      { units: 1, available: 1 },
    ]);
  });

  it("a session with no booking funded here is left alone", async () => {
    const athlete = newPublicId("athlete");
    const session = newPublicId("event");
    await expect(onAttendanceRecorded(recorded(A, { athlete, session }, "present"))).resolves.toBe(
      undefined,
    );
  });

  it("a cancel before the locked deadline releases, after it forfeits; replays are no-ops", async () => {
    const p = await policy(A);
    const early = await booked(A, { policyId: p, deadline: new Date(Date.now() + HOUR) });
    const late = await booked(A, { policyId: p, deadline: new Date(Date.now() - HOUR) });
    for (const b of [early, late]) {
      const msg = cancelled(A, b, new Date());
      await onSessionBookingChanged(msg);
      await onSessionBookingChanged(msg);
    }
    expect(await state(A, early)).toEqual({ status: "released", available: 2 });
    expect(await state(A, late)).toEqual({ status: "forfeited", available: 1, forfeited: 1 });
    // Attendance after a cancel finds no live booking.
    await onAttendanceRecorded(recorded(A, early, "present"));
    expect(await state(A, early)).toEqual({ status: "released", available: 2 });
  });

  it("a late cancel under a release policy still gives the unit back", async () => {
    const b = await booked(A, {
      policyId: await policy(A, { lateCancel: "release" }),
      deadline: new Date(Date.now() - HOUR),
    });
    await onSessionBookingChanged(cancelled(A, b, new Date()));
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
  });

  it("an academy cancel releases every reservation and grants one make-up lot each", async () => {
    const p = await policy(A); // default academyCancel: make_up
    const one = await booked(A, { policyId: p });
    const two = await booked(A, { policyId: p, session: one.session });
    const done = await booked(A, { policyId: p, session: one.session });
    await onAttendanceRecorded(recorded(A, done, "present"));
    const msg: SessionChangedV1 = {
      version: 1,
      dedupeKey: `cancelled:${one.session}:2`,
      tenantId: A.tenantId,
      eventId: one.session,
      teamId: newPublicId("team"),
      scopePath: A.rootPath,
      kind: "cancelled",
      title: "Training",
      startsAt: new Date(Date.now() + 72 * HOUR).toISOString(),
      endsAt: new Date(Date.now() + 73 * HOUR).toISOString(),
      previousStartsAt: null,
      previousEndsAt: null,
      reason: "pitch closed",
      athleteIds: [],
      occurredAt: new Date().toISOString(),
    };
    await onSessionChanged(msg);
    await onSessionChanged(msg);
    for (const b of [one, two]) {
      expect(await state(A, b)).toEqual({ status: "released", available: 2 });
      const makeUp = await sql<{ units: number; days: number }>(
        A,
        `SELECT g.units, (g.expires_on - g.valid_from)::int AS days,
                (SELECT SUM(e.units)::int FROM entitlement_entries e
                  WHERE e.grant_id = g.id AND e.bucket = 'available') AS available
           FROM entitlement_grants g WHERE g.grant_key = ?`,
        [`make_up:${fromPublicId("sessionBooking", b.booking)}`],
      );
      expect(makeUp).toEqual([{ units: 1, days: 90, available: 1 }]);
    }
    // Already consumed: an academy cancel after the register is not this consumer's to undo.
    expect(await state(A, done)).toEqual({ status: "consumed", available: 1, consumed: 1 });
  });

  it("an academy cancel under a release policy grants no make-up lot", async () => {
    const b = await booked(A, { policyId: await policy(A, { academyCancel: "release" }) });
    await onSessionChanged({
      version: 1,
      dedupeKey: `cancelled:${b.session}:2`,
      tenantId: A.tenantId,
      eventId: b.session,
      teamId: newPublicId("team"),
      scopePath: A.rootPath,
      kind: "cancelled",
      title: "Training",
      startsAt: new Date().toISOString(),
      endsAt: new Date().toISOString(),
      previousStartsAt: null,
      previousEndsAt: null,
      reason: null,
      athleteIds: [],
      occurredAt: new Date().toISOString(),
    });
    expect(await state(A, b)).toEqual({ status: "released", available: 2 });
    const grants = await sql(A, `SELECT 1 FROM entitlement_grants WHERE grant_key = ?`, [
      `make_up:${fromPublicId("sessionBooking", b.booking)}`,
    ]);
    expect(grants).toEqual([]);
  });

  it("E.40: a dunning suspension releases its reservations, even past the deadline", async () => {
    const membership = async (pausedAt: Date | null) => {
      const id = newPublicId("membership");
      await withTenant(await getOrm(), A.owner, async (em) => {
        const today = new Date().toISOString().slice(0, 10);
        em.create(MembershipRow, {
          id,
          tenantId: A.tenantId,
          scopeId: A.dubai.id,
          scopePath: A.dubai.path,
          athleteId: newPublicId("athlete"),
          payerUserId: newPublicId("user"),
          planName: "Monthly",
          priceMinor: 45_000,
          currency: "AED",
          cadence: "monthly",
          status: "paused",
          currentPeriodStart: today,
          currentPeriodEnd: today,
          nextBillOn: null,
          siblingDiscountBps: 0,
          planId: null,
          cancelAtPeriodEnd: false,
          pausedAt,
          pendingPlanId: null,
          sourceKey: `susp-${randomUUID()}`,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never);
        await em.flush();
      });
      return fromPublicId("membership", id);
    };
    const policyId = await policy(A);
    const suspended = await booked(A, {
      policyId,
      deadline: new Date(Date.now() - HOUR),
      membership: await membership(null),
    });
    const familyPause = await booked(A, { policyId, membership: await membership(new Date()) });
    const found = await withTenant(await getOrm(), A.owner, (em) => suspendedReservations(em));
    const ids = [suspended.booking, familyPause.booking].map((b) =>
      fromPublicId("sessionBooking", b),
    );
    expect(found).toContain(ids[0]);
    expect(found).not.toContain(ids[1]);
    const release = () =>
      writeOp(
        systemActor(A.tenantId, "Dunning"),
        { op: "t", key: randomUUID(), request: {} },
        (tx) => applySuspensionRelease(tx, [ids[0]!]),
      );
    expect(await release()).toBe(1);
    expect(await release()).toBe(0);
    expect(await state(A, suspended)).toEqual({ status: "released", available: 2 });
    expect(await state(A, familyPause)).toEqual({ status: "reserved", available: 1, reserved: 1 });
  });

  it("another tenant's events never touch this tenant's units", async () => {
    const b = await booked(A, { policyId: await policy(A) });
    await onAttendanceRecorded({ ...recorded(A, b, "present"), tenantId: B.tenantId });
    await onSessionBookingChanged({ ...cancelled(A, b, new Date()), tenantId: B.tenantId });
    expect(await state(A, b)).toEqual({ status: "reserved", available: 1, reserved: 1 });
  });
});
