import { randomUUID } from "node:crypto";

import {
  academyCancelOutcome,
  assertUnitsBalanced,
  attendanceOutcome,
  bookingPolicy,
  cancellationOutcome,
  entitlementKeys,
  paygInvoiceMoment,
  reverseEntries,
  unitMoves,
  type BookingPolicy,
  type EntitlementTxnKind,
  type UnitEntry,
} from "@academorix/domain";
import { toPublicId, tryFromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  attendanceCorrected,
  attendanceRecorded,
  type AttendanceCorrectedV1,
  type AttendanceRecordedV1,
} from "../../../academy/attendance/events";
import {
  sessionBookingChanged,
  sessionChanged,
  type SessionBookingChangedV1,
  type SessionChangedV1,
} from "../../../academy/scheduling/events";
import { systemActor, writeOp, type Tx } from "../op";
import { recogniseDraws, reverseRecognitions } from "./deferred";
import { applyExtraMark } from "./extras";
import { noticeBooking } from "./funding";
import { stageNotice } from "./notices";
import { raisePaygInvoice, settlePaygOnCancel } from "./payg";

/*
 * Spec 058 E.14 + E.15 — what attendance and cancellations do to a booking's units, by the policy
 * version locked on its funding (`booking_fundings.policy_version_id`, AC-07).
 *
 *   attendance-recorded / -corrected → consume (present / late), or the no-show / excused rule.
 *       Applied only when the revision is newer than the funding's `attendance_revision`; the
 *       previously applied txn is reversed first. A replay, or an older revision arriving late,
 *       is a no-op (AC-09, AC-14).
 *   session-booking-changed cancelled → release before the locked deadline, else the late-cancel
 *       rule (AC-05, AC-07). Judged on the event's `at`, never on delivery time.
 *   session-changed cancelled (academy cancel) → every live reservation is released; a `make_up`
 *       policy also grants a make-up lot of the same units (R-54).
 *
 * Every unit movement is a balanced txn with a unique key (`consume:<attendanceEventId>`,
 * `reverse:<attendanceEventId>`, `release:<booking>`, `forfeit:<booking>`, `make_up:<booking>`) and
 * runs in a `writeOp` keyed by the message, under the per-athlete advisory lock the funding
 * engine (E.10) takes too. Ids only — no names reach these tables.
 *
 * booking_fundings rows are written by the funding engine (`funding.ts`, E.10); a cancel through
 * its `releaseFunding` and one through `session-booking-changed` post the same txn keys.
 *
 * Spec 058 E.16: a chargeable mark with no booking behind it (`consume_direct`) becomes an extra
 * session (`extras.ts`); a correction away from chargeable takes it back.
 * Spec 058 E.17: units consumed or forfeited from a paid pack recognise its deferred revenue
 * (`deferred.ts`); a correction reverses it first. Spec 058 E.22: PAYG money follows the units —
 * invoiced at attendance in the `on_arrival` / `invoice_after` modes, given back on a release and
 * on an academy cancel, kept on a forfeit (`payg.ts`).
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

interface FundingRow {
  id: string;
  booking_id: string;
  athlete_id: string;
  payer_user_id: string;
  status: "held" | "reserved" | "consumed" | "released" | "forfeited" | "expired";
  draws: { grantId: string; units: number }[];
  units: number;
  source: string;
  amount_minor: string | number | null;
  currency: string | null;
  session_scope_path: string | null;
  cancel_deadline: string | Date;
  attendance_event_id: string | null;
  attendance_revision: number | null;
  applied_txn_id: string | null;
  terms: Partial<BookingPolicy>;
}

const LIVE = new Set<FundingRow["status"]>(["held", "reserved"]);

/** One writer per athlete's units at a time — the same lock the funding engine takes. */
export const lockAthleteUnits = (tx: Tx, athleteId: string) =>
  tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `${tx.tenantID}|athlete-units|${athleteId}`,
  ]);

/**
 * Post one balanced unit txn; a second post with the same key returns the first txn's id
 * (`fresh: false`) without writing.
 */
export async function postUnits(
  tx: Tx,
  t: {
    kind: EntitlementTxnKind;
    key: string;
    athleteId: string;
    bookingId?: string | null;
    attendanceEventId?: string | null;
    reversesTxnId?: string | null;
  },
  entries: readonly UnitEntry[],
): Promise<{ id: string; fresh: boolean }> {
  assertUnitsBalanced(entries);
  const hit = await tx.em.execute<{ id: string }[]>(
    `SELECT id::text AS id FROM entitlement_txns WHERE tenant_id = ${TENANT} AND key = ?`,
    [t.key],
  );
  if (hit[0]) return { id: hit[0].id, fresh: false };
  const id = randomUUID();
  await tx.em.execute(
    `INSERT INTO entitlement_txns
       (id, tenant_id, kind, key, athlete_id, booking_id, attendance_event_id, reverses_txn_id, at)
     VALUES (?, ${TENANT}, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      t.kind,
      t.key,
      t.athleteId,
      t.bookingId ?? null,
      t.attendanceEventId ?? null,
      t.reversesTxnId ?? null,
      tx.now.toISOString(),
    ],
  );
  for (const e of entries)
    await tx.em.execute(
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${TENANT}, ?, ?, ?, ?)`,
      [id, e.grantId, e.bucket, e.units],
    );
  return { id, fresh: true };
}

const SELECT_FUNDING = `SELECT f.id::text AS id, f.booking_id::text AS booking_id,
       f.athlete_id::text AS athlete_id, f.payer_user_id::text AS payer_user_id, f.status, f.draws,
       f.units, f.source, f.amount_minor, f.currency, f.session_scope_path::text AS session_scope_path,
       f.cancel_deadline, f.attendance_event_id, f.attendance_revision,
       f.applied_txn_id::text AS applied_txn_id, p.terms
  FROM booking_fundings f JOIN policy_versions p ON p.id = f.policy_version_id
 WHERE f.tenant_id = ${TENANT}`;

/** The funding row, locked; take the athlete lock first (`lockAthleteUnits`). */
const fundingForUpdate = async (tx: Tx, id: string) =>
  (await tx.em.execute<FundingRow[]>(`${SELECT_FUNDING} AND f.id = ? FOR UPDATE OF f`, [id]))[0]!;

const drawMoves = (f: FundingRow, move: keyof typeof unitMoves): UnitEntry[] =>
  f.draws.flatMap((d) => unitMoves[move](d.grantId, d.units));

const policyOf = (f: FundingRow) => bookingPolicy(f.terms);

async function setFunding(
  em: EntityManager,
  id: string,
  patch: {
    status: FundingRow["status"];
    attendanceEventId?: string | null;
    attendanceRevision?: number | null;
    appliedTxnId?: string | null;
  },
  now: Date,
) {
  const sets = ["status = ?", "updated_at = ?"];
  const args: unknown[] = [patch.status, now.toISOString()];
  if (patch.attendanceRevision !== undefined) {
    sets.push("attendance_event_id = ?", "attendance_revision = ?", "applied_txn_id = ?");
    args.push(
      patch.attendanceEventId ?? null,
      patch.attendanceRevision,
      patch.appliedTxnId ?? null,
    );
  }
  await em.execute(
    `UPDATE booking_fundings SET ${sets.join(", ")} WHERE tenant_id = ${TENANT} AND id = ?`,
    [...args, id],
  );
}

/**
 * A make-up lot of the funding's units for its payer (R-54, E.36), valid `creditExpiryDays` from
 * today. The key makes it once per booking / absence, whatever the retries.
 */
async function grantMakeUp(
  tx: Tx,
  f: FundingRow,
  grantKey: string,
  policy: BookingPolicy,
): Promise<boolean> {
  const grantId = randomUUID();
  const inserted = await tx.em.execute<{ id: string }[]>(
    `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
       units, valid_from, expires_on, granted_at)
     VALUES (?, ${TENANT}, ?, ?, ?, 'make_up', ?, ?::date, ?::date + ?::int, ?)
     ON CONFLICT (tenant_id, grant_key) DO NOTHING
     RETURNING id::text AS id`,
    [
      grantId,
      grantKey,
      f.athlete_id,
      f.payer_user_id,
      f.units,
      tx.today,
      tx.today,
      policy.creditExpiryDays,
      tx.now.toISOString(),
    ],
  );
  if (!inserted[0]) return false;
  await postUnits(
    tx,
    { kind: "grant", key: `grant:${grantKey}`, athleteId: f.athlete_id, bookingId: f.booking_id },
    unitMoves.grant(grantId, f.units),
  );
  return true;
}

/** Spec 058 E.36: one excused-absence make-up lot per athlete, session and register revision. */
const excusedMakeUpPrefix = (athleteUuid: string, sessionUuid: string) =>
  `make_up:excused:${athleteUuid}:${sessionUuid}:`;

/**
 * A correction away from "excused" takes the make-up lot back while it is still unused (a spent
 * one stays: the family booked in good faith). Posted as a reverse of its grant, once.
 */
async function revokeExcusedMakeUp(tx: Tx, f: FundingRow, prefix: string) {
  const lots = await tx.em.execute<
    { id: string; grant_key: string; units: number; available: string }[]
  >(
    `SELECT g.id::text AS id, g.grant_key, g.units,
            COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                       WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                         AND e.bucket = 'available'), 0)::text AS available
       FROM entitlement_grants g
      WHERE g.tenant_id = ${TENANT} AND starts_with(g.grant_key, ?)`,
    [prefix],
  );
  for (const g of lots)
    if (Number(g.available) >= g.units)
      await postUnits(
        tx,
        {
          kind: "reverse",
          key: `reverse:${g.grant_key}`,
          athleteId: f.athlete_id,
          bookingId: f.booking_id,
        },
        reverseEntries(unitMoves.grant(g.id, g.units)),
      );
}

// --- attendance (E.14) ------------------------------------------------------------------------

export type AttendanceApplied =
  | "consumed"
  | "forfeited"
  | "released"
  | "unfunded"
  | "stale"
  | "no_booking";

type AttendanceMessage = Pick<
  AttendanceRecordedV1,
  | "tenantId"
  | "attendanceEventId"
  | "eventId"
  | "athleteId"
  | "status"
  | "revision"
  | "scopePath"
  | "occurredAt"
>;

const paygOf = (f: FundingRow) => ({
  bookingId: f.booking_id,
  athleteId: f.athlete_id,
  payerUserId: f.payer_user_id,
  amountMinor: f.amount_minor === null ? null : Number(f.amount_minor),
  currency: f.currency,
  sessionScopePath: f.session_scope_path,
});

/**
 * Apply one attendance outcome to the athlete's funding on that session. The funding is the
 * live one (held / reserved), or the one an earlier revision already moved.
 */
export async function applyAttendance(tx: Tx, msg: AttendanceMessage): Promise<AttendanceApplied> {
  const session = tryFromPublicId("event", msg.eventId);
  const athlete = tryFromPublicId("athlete", msg.athleteId);
  if (!session || !athlete) return "no_booking";
  await lockAthleteUnits(tx, athlete);
  const ids = await tx.em.execute<{ id: string }[]>(
    `SELECT id::text AS id FROM booking_fundings
      WHERE tenant_id = ${TENANT} AND session_id = ? AND athlete_id = ?
        AND (status IN ('held', 'reserved') OR attendance_revision IS NOT NULL)
      ORDER BY created_at DESC LIMIT 1`,
    [session, athlete],
  );
  if (!ids[0]) {
    // E.16: nothing reserved the seat. A chargeable mark is an extra; a corrected one takes it back.
    await applyExtraMark(tx, msg);
    return "no_booking";
  }
  const f = await fundingForUpdate(tx, ids[0].id);
  if (f.attendance_revision !== null && msg.revision <= f.attendance_revision) return "stale";

  // A correction: undo what the previous revision did, back to the reservation.
  // shortcut: reversing a release whose unit was spent since fails at commit (bucket < 0) and the
  // message retries; upgrade when E.16 extras can fund the corrected mark instead.
  let status = f.status;
  if (f.applied_txn_id) {
    const prior = await tx.em.execute<UnitEntry[]>(
      `SELECT grant_id::text AS "grantId", bucket, units FROM entitlement_entries
        WHERE tenant_id = ${TENANT} AND txn_id = ?`,
      [f.applied_txn_id],
    );
    await postUnits(
      tx,
      {
        kind: "reverse",
        key: entitlementKeys.reverse(f.attendance_event_id!),
        athleteId: athlete,
        bookingId: f.booking_id,
        attendanceEventId: f.attendance_event_id,
        reversesTxnId: f.applied_txn_id,
      },
      reverseEntries(prior),
    );
    // E.17: the revenue the previous mark recognised goes back to deferred.
    await reverseRecognitions(tx, `recognise:${f.attendance_event_id}:`);
  }
  // An earlier revision moved this funding off its reservation; with or without unit draws (PAYG),
  // the correction starts from the reservation again.
  if (f.attendance_revision !== null) status = "reserved";

  const reserved = LIVE.has(status);
  const outcome = attendanceOutcome(msg.status, reserved, policyOf(f));
  const move =
    outcome === "consume" || outcome === "forfeit" || outcome === "release" ? outcome : null;
  let applied: string | null = null;
  if (move && f.draws.length) {
    applied = (
      await postUnits(
        tx,
        {
          kind: move,
          key: entitlementKeys.consume(msg.attendanceEventId),
          athleteId: athlete,
          bookingId: f.booking_id,
          attendanceEventId: msg.attendanceEventId,
        },
        drawMoves(f, move),
      )
    ).id;
  }
  // E.17: sessions used from a paid pack are earned revenue now.
  if ((move === "consume" || move === "forfeit") && f.draws.length)
    await recogniseDraws(tx, f.draws, `recognise:${msg.attendanceEventId}`);
  // E.22: pay-as-you-go money. Used (or forfeited) sessions are invoiced in the modes that bill at
  // attendance; a release gives an invoiced session back.
  if (f.source === "payg") {
    if (
      (move === "consume" || move === "forfeit") &&
      paygInvoiceMoment(policyOf(f)) === "attendance"
    )
      await raisePaygInvoice(tx, paygOf(f));
    else if (move === "release") await settlePaygOnCancel(tx, f.booking_id, "family", "release");
  }
  // E.36: an excused absence that gave the units back may also earn a make-up lot; a correction
  // to another mark takes an unused one back. Keyed per athlete and session, so replays post once.
  const makeUp = excusedMakeUpPrefix(athlete, session);
  if (f.attendance_revision !== null) await revokeExcusedMakeUp(tx, f, makeUp);
  if (msg.status === "excused" && move === "release" && policyOf(f).excusedMakeUp && f.draws.length)
    await grantMakeUp(tx, f, `${makeUp}r${msg.revision}`, policyOf(f));
  await setFunding(
    tx.em,
    f.id,
    {
      status: move ? AFTER[move] : status,
      attendanceEventId: msg.attendanceEventId,
      attendanceRevision: msg.revision,
      appliedTxnId: applied,
    },
    tx.now,
  );
  return move ? AFTER[move] : "unfunded";
}

const AFTER = { consume: "consumed", forfeit: "forfeited", release: "released" } as const;

const attendanceOp = (msg: AttendanceMessage, op: string) =>
  writeOp(
    systemActor(msg.tenantId, "Attendance"),
    { op, key: `att:${msg.attendanceEventId}`, request: msg },
    (tx) => applyAttendance(tx, msg),
  );

export const onAttendanceRecorded = (msg: AttendanceRecordedV1) =>
  attendanceOp(msg, "consumeAttendance").then(() => undefined);

export const onAttendanceCorrected = (msg: AttendanceCorrectedV1) =>
  attendanceOp(msg, "consumeAttendance").then(() => undefined);

export const _attendanceRecorded = new Subscription(
  attendanceRecorded,
  "commerce-consume-attendance",
  {
    handler: onAttendanceRecorded,
  },
);

export const _attendanceCorrected = new Subscription(
  attendanceCorrected,
  "commerce-correct-attendance",
  { handler: onAttendanceCorrected },
);

// --- family / desk cancel (E.15) --------------------------------------------------------------

/** Release before the locked deadline, else the policy's late-cancel rule. A replay is a no-op. */
export async function applyBookingCancelled(
  tx: Tx,
  msg: Pick<SessionBookingChangedV1, "bookingId" | "at">,
): Promise<"released" | "forfeited" | "noop"> {
  const booking = tryFromPublicId("sessionBooking", msg.bookingId);
  if (!booking) return "noop";
  const found = await tx.em.execute<{ id: string; athlete_id: string }[]>(
    `SELECT id::text AS id, athlete_id::text AS athlete_id FROM booking_fundings
      WHERE tenant_id = ${TENANT} AND booking_id = ?`,
    [booking],
  );
  if (!found[0]) return "noop";
  await lockAthleteUnits(tx, found[0].athlete_id);
  const f = await fundingForUpdate(tx, found[0].id);
  if (!LIVE.has(f.status)) return "noop";
  const deadline = new Date(f.cancel_deadline).toISOString();
  const { units } = cancellationOutcome(deadline, msg.at, policyOf(f));
  if (f.draws.length)
    await postUnits(
      tx,
      {
        kind: units,
        key: entitlementKeys[units](booking),
        athleteId: f.athlete_id,
        bookingId: booking,
      },
      drawMoves(f, units),
    );
  const status = units === "release" ? "released" : "forfeited";
  await setFunding(tx.em, f.id, { status }, tx.now);
  // E.29: the payer hears whether the units came back (same key as the direct cancel's notice).
  await noticeBooking(tx, f, status);
  if (units === "forfeit" && f.draws.length)
    await recogniseDraws(tx, f.draws, `recognise:forfeit:${booking}`);
  if (f.source === "payg") {
    // A forfeited PAYG session is still owed: invoice it now if the mode waits for attendance.
    if (units === "forfeit" && paygInvoiceMoment(policyOf(f)) === "attendance")
      await raisePaygInvoice(tx, paygOf(f));
    await settlePaygOnCancel(tx, f.booking_id, "family", units);
  }
  return status;
}

/**
 * Spec 058 E.28: staff settle a reservation nobody took a register for (the exceptions queue) —
 * release (the family keeps the units) or forfeit (a no-show). The same keys as a cancel, so it
 * posts once and never on top of an attendance outcome that arrived meanwhile.
 */
export async function settleUnresolvedReservation(
  tx: Tx,
  bookingUuid: string,
  outcome: "release" | "forfeit",
): Promise<"released" | "forfeited" | "noop"> {
  const found = await tx.em.execute<{ id: string; athlete_id: string }[]>(
    `SELECT id::text AS id, athlete_id::text AS athlete_id FROM booking_fundings
      WHERE tenant_id = ${TENANT} AND booking_id = ?`,
    [bookingUuid],
  );
  if (!found[0]) return "noop";
  await lockAthleteUnits(tx, found[0].athlete_id);
  const f = await fundingForUpdate(tx, found[0].id);
  if (!LIVE.has(f.status) || f.attendance_revision !== null) return "noop";
  if (f.draws.length)
    await postUnits(
      tx,
      {
        kind: outcome,
        key: entitlementKeys[outcome](bookingUuid),
        athleteId: f.athlete_id,
        bookingId: bookingUuid,
      },
      drawMoves(f, outcome),
    );
  const status = outcome === "release" ? "released" : "forfeited";
  await setFunding(tx.em, f.id, { status }, tx.now);
  if (outcome === "forfeit" && f.draws.length)
    await recogniseDraws(tx, f.draws, `recognise:forfeit:${bookingUuid}`);
  if (f.source === "payg") {
    if (outcome === "forfeit" && paygInvoiceMoment(policyOf(f)) === "attendance")
      await raisePaygInvoice(tx, paygOf(f));
    await settlePaygOnCancel(tx, f.booking_id, "family", outcome);
  }
  return status;
}

/**
 * Scheduling committed the seat (spec 058 §5.3): a hold its direct `confirmFunding` call missed
 * becomes a reservation here. Anything else (already reserved, expired, settled) is left alone.
 */
export async function applyBookingBooked(
  tx: Tx,
  msg: Pick<SessionBookingChangedV1, "bookingId">,
): Promise<"confirmed" | "noop"> {
  const booking = tryFromPublicId("sessionBooking", msg.bookingId);
  if (!booking) return "noop";
  const rows = await tx.em.execute<{ id: string }[]>(
    `UPDATE booking_fundings SET status = 'reserved', hold_expires_at = NULL, updated_at = ?
      WHERE tenant_id = ${TENANT} AND booking_id = ? AND status = 'held'
      RETURNING id::text AS id`,
    [tx.now.toISOString(), booking],
  );
  if (!rows[0]) return "noop";
  // E.29: the confirmation the direct `confirmFunding` call would have sent (same key).
  await noticeBooking(tx, await fundingForUpdate(tx, rows[0].id), "confirmed");
  return "confirmed";
}

export async function onSessionBookingChanged(msg: SessionBookingChangedV1): Promise<void> {
  if (msg.kind === "booked") {
    await writeOp(
      systemActor(msg.tenantId, "Session booking"),
      { op: "confirmBookingUnits", key: msg.dedupeKey, request: msg },
      (tx) => applyBookingBooked(tx, msg),
    );
    return;
  }
  if (msg.kind !== "cancelled") return;
  await writeOp(
    systemActor(msg.tenantId, "Session booking"),
    { op: "cancelBookingUnits", key: msg.dedupeKey, request: msg },
    (tx) => applyBookingCancelled(tx, msg),
  );
}

export const _sessionBookingChanged = new Subscription(
  sessionBookingChanged,
  "commerce-session-booking-units",
  { handler: onSessionBookingChanged },
);

// --- academy cancel (E.15) --------------------------------------------------------------------

/**
 * The academy cancelled the session: every live reservation is released; a `make_up` policy also
 * grants a make-up lot (`make_up:<booking>`, valid `creditExpiryDays`). Athletes in id order, so
 * two cancels never deadlock on the athlete locks.
 */
export async function applySessionCancelled(
  tx: Tx,
  eventId: string,
): Promise<{ released: number; madeUp: number }> {
  const session = tryFromPublicId("event", eventId);
  if (!session) return { released: 0, madeUp: 0 };
  const live = await tx.em.execute<{ id: string; athlete_id: string }[]>(
    `SELECT id::text AS id, athlete_id::text AS athlete_id FROM booking_fundings
      WHERE tenant_id = ${TENANT} AND session_id = ? AND status IN ('held', 'reserved')
      ORDER BY athlete_id, id`,
    [session],
  );
  let released = 0;
  let madeUp = 0;
  for (const row of live) {
    await lockAthleteUnits(tx, row.athlete_id);
    const f = await fundingForUpdate(tx, row.id);
    if (!LIVE.has(f.status)) continue;
    if (f.draws.length)
      await postUnits(
        tx,
        {
          kind: "release",
          key: entitlementKeys.release(f.booking_id),
          athleteId: f.athlete_id,
          bookingId: f.booking_id,
        },
        drawMoves(f, "release"),
      );
    await setFunding(tx.em, f.id, { status: "released" }, tx.now);
    released++;
    if (f.source === "payg") await settlePaygOnCancel(tx, f.booking_id, "academy", "release");
    const policy = policyOf(f);
    let madeUpThis = false;
    if (academyCancelOutcome(policy).makeUp && f.units > 0 && f.draws.length)
      if (await grantMakeUp(tx, f, `make_up:${f.booking_id}`, policy)) {
        madeUp++;
        madeUpThis = true;
      }
    // E.29: the family hears the academy called it off, and that the units are back.
    await stageNotice(tx, f.payer_user_id, f.athlete_id, {
      kind: "booking_changed",
      dedupeKey: `booking_changed:${f.booking_id}`,
      bookingId: toPublicId("sessionBooking", f.booking_id),
      sessionId: eventId,
      units: f.units,
      makeUp: madeUpThis,
    });
  }
  return { released, madeUp };
}

export async function onSessionChanged(msg: SessionChangedV1): Promise<void> {
  if (msg.kind !== "cancelled") return;
  await writeOp(
    systemActor(msg.tenantId, "Session cancelled"),
    { op: "academyCancelUnits", key: msg.dedupeKey, request: msg },
    (tx) => applySessionCancelled(tx, msg.eventId),
  );
}

export const _sessionCancelled = new Subscription(sessionChanged, "commerce-session-cancel-units", {
  handler: onSessionChanged,
});

/**
 * Spec 058 E.40: the live bookings drawing on the allowance of a membership dunning suspended
 * (paused without `pausedAt`). Booking row uuids, for scheduling to say which are still ahead.
 */
export async function suspendedReservations(em: EntityManager): Promise<string[]> {
  const rows = await em.execute<{ booking_id: string }[]>(
    `SELECT DISTINCT f.booking_id::text AS booking_id
       FROM booking_fundings f
       CROSS JOIN LATERAL jsonb_array_elements(f.draws) d
       JOIN entitlement_grants g ON g.tenant_id = f.tenant_id AND g.id = (d->>'grantId')::uuid
       JOIN memberships m ON m.tenant_id = g.tenant_id AND m.id = g.membership_id
      WHERE f.tenant_id = ${TENANT} AND f.status IN ('held', 'reserved')
        AND m.status = 'paused' AND m.paused_at IS NULL`,
  );
  return rows.map((r) => r.booking_id);
}

/**
 * Spec 058 E.40: release the funding of future bookings whose membership was suspended — the
 * units go back (frozen with the allowance until reinstatement), never forfeited: the academy
 * cancelled, not the family. Same `release:<booking>` key as any other release.
 */
export async function applySuspensionRelease(tx: Tx, bookingIds: readonly string[]) {
  let released = 0;
  for (const booking of bookingIds) {
    const found = await tx.em.execute<{ id: string; athlete_id: string }[]>(
      `SELECT id::text AS id, athlete_id::text AS athlete_id FROM booking_fundings
        WHERE tenant_id = ${TENANT} AND booking_id = ?`,
      [booking],
    );
    if (!found[0]) continue;
    await lockAthleteUnits(tx, found[0].athlete_id);
    const f = await fundingForUpdate(tx, found[0].id);
    if (!LIVE.has(f.status)) continue;
    if (f.draws.length)
      await postUnits(
        tx,
        {
          kind: "release",
          key: entitlementKeys.release(booking),
          athleteId: f.athlete_id,
          bookingId: booking,
        },
        drawMoves(f, "release"),
      );
    await setFunding(tx.em, f.id, { status: "released" }, tx.now);
    released++;
    if (f.source === "payg") await settlePaygOnCancel(tx, f.booking_id, "academy", "release");
  }
  return released;
}
