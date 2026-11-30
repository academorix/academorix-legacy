import {
  bookingPolicy,
  entitlementExceptionKeys,
  paygInvoiceMoment,
  type BookingPolicy,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";

import { OrderRow, type Invoice } from "../../../database/entities/entities";
import { tenantRoot, type Tx } from "../../commerce/services/op.service";
import { stageNotice } from "./notices.function";

/*
 * Owner decision D4 (2026-11-14): an online pay-as-you-go booking is confirmed by its payment.
 * Called by billing's `settleDependents` inside the payment's own transaction, so a replayed
 * webhook (which finds the invoice paid already) never confirms twice. Self-contained on purpose:
 * billing must not import the funding engine (it imports billing back).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** The booking (uuid) a pay-as-you-go order ref belongs to (`payg:<booking>[:r<n>]`), else null. */
export function bookingOfPaygRef(ref: string | null | undefined): string | null {
  const m = /^payg:([0-9a-f-]{36})(?::r\d+)?$/.exec(ref ?? "");
  return m ? m[1]! : null;
}

interface HeldRow {
  id: string;
  booking_id: string;
  session_id: string;
  athlete_id: string;
  payer_user_id: string;
  units: number;
  amount_minor: string | null;
  currency: string | null;
  cancel_deadline: string | Date;
  session_starts_at: string | Date | null;
  pending_mark: "present" | "late" | "absent" | "excused" | null;
  pending_attendance_event_id: string | null;
  pending_revision: number | null;
  terms: Record<string, unknown>;
}

/**
 * The invoice became paid: when it is an online PAYG booking's, its held funding becomes a
 * reservation and the family gets the booking confirmation (keyed per booking, once). A funding
 * settled meanwhile (the hold ended first) is left alone — the late money was credited to the
 * payer's wallet by the payment itself.
 */
export async function confirmPaidPaygBooking(tx: Tx, inv: Invoice): Promise<boolean> {
  if (!inv.orderId) return false;
  const order = await tx.em.findOne(
    OrderRow,
    { id: inv.orderId as never },
    { filters: { scope: false } },
  );
  const booking = bookingOfPaygRef(order?.externalRef);
  if (!booking) return false;
  const [r] = await tx.em.execute<HeldRow[]>(
    `SELECT f.id::text AS id, f.booking_id::text AS booking_id, f.session_id::text AS session_id,
            f.athlete_id::text AS athlete_id, f.payer_user_id::text AS payer_user_id, f.units,
            f.amount_minor::text AS amount_minor, f.currency, f.cancel_deadline,
            f.session_starts_at, f.pending_mark, f.pending_attendance_event_id, f.pending_revision,
            p.terms
       FROM booking_fundings f
       JOIN policy_versions p ON p.tenant_id = f.tenant_id AND p.id = f.policy_version_id
      WHERE f.tenant_id = ${T} AND f.booking_id = ? AND f.status = 'held' AND f.source = 'payg'
      FOR UPDATE OF f`,
    [booking],
  );
  if (!r) return false;
  const policy = bookingPolicy(r.terms);
  if (paygInvoiceMoment(policy) !== "booking") return false;
  await tx.em.execute(
    `UPDATE booking_fundings SET status = 'reserved', hold_expires_at = NULL, updated_at = ?
      WHERE tenant_id = ${T} AND id = ?`,
    [tx.now.toISOString(), r.id],
  );
  await applyPendingMark(tx, r, policy);
  // E.29: the same confirmation `confirmFunding` sends (same key), now that it is paid.
  await stageNotice(tx, r.payer_user_id, r.athlete_id, {
    kind: "booking_confirmed",
    dedupeKey: `booking_confirmed:${r.booking_id}`,
    bookingId: toPublicId("sessionBooking", r.booking_id),
    sessionId: toPublicId("event", r.session_id),
    sessionStartsAt: r.session_starts_at ? new Date(r.session_starts_at).toISOString() : null,
    units: r.units,
    source: "payg",
    amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
    currency: r.currency,
    cancelDeadline: new Date(r.cancel_deadline).toISOString(),
  });
  return true;
}

/**
 * Review fix 1: the register marked the athlete while the payment was still due (the mark waits on
 * the funding). Now that it is paid, the mark is the attendance: present / late consume the
 * reservation; a no-show or excused absence follows the locked policy — a forfeit is applied, a
 * release (money due back) goes to staff as an unresolved reservation with the mark kept (staff
 * release it, and the family is credited by the usual release path). A `payment_pending` raised
 * when the hold ran out is closed by the system: kept, "paid in the app".
 */
async function applyPendingMark(tx: Tx, r: HeldRow, policy: BookingPolicy): Promise<void> {
  const mark = r.pending_mark;
  const now = tx.now.toISOString();
  if (mark) {
    const outcome =
      mark === "present" || mark === "late"
        ? "consumed"
        : (mark === "absent" ? policy.noShow : policy.excused) === "forfeit"
          ? "forfeited"
          : null;
    if (outcome)
      await tx.em.execute(
        `UPDATE booking_fundings SET status = ?, attendance_event_id = ?, attendance_revision = ?,
                applied_txn_id = NULL, pending_mark = NULL, pending_attendance_event_id = NULL,
                pending_revision = NULL, updated_at = ?
          WHERE tenant_id = ${T} AND id = ?`,
        [outcome, r.pending_attendance_event_id, r.pending_revision, now, r.id],
      );
    else {
      await tx.em.execute(
        `UPDATE booking_fundings SET pending_mark = NULL, pending_attendance_event_id = NULL,
                pending_revision = NULL, updated_at = ?
          WHERE tenant_id = ${T} AND id = ?`,
        [now, r.id],
      );
      const key = entitlementExceptionKeys.unresolved(r.booking_id);
      const raised = await tx.em.execute<{ id: string }[]>(
        `INSERT INTO entitlement_exceptions (id, tenant_id, exception_key, kind, athlete_id,
           session_id, booking_id, kept_status, first_seen_at, last_seen_at)
         VALUES (?, ${T}, ?, 'unresolved_reservation', ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, exception_key) DO NOTHING RETURNING id::text AS id`,
        [
          fromPublicId("entitlementException", newPublicId("entitlementException")),
          entitlementExceptionKeys.unresolved(r.booking_id),
          r.athlete_id,
          r.session_id,
          r.booking_id,
          mark,
          now,
          now,
        ],
      );
      // Review L6: the system-raised exception is in the audit trail like any other.
      if (raised[0])
        await tx.audit({
          action: "entitlement_exception.raised",
          scopePath: await tenantRoot(tx),
          target: {
            type: "entitlement_exception",
            id: toPublicId("entitlementException", raised[0].id),
            athleteId: toPublicId("athlete", r.athlete_id),
            eventId: toPublicId("event", r.session_id),
          },
          changes: [
            { field: "kind", after: "unresolved_reservation", class: "public" },
            { field: "keptStatus", after: mark, class: "public" },
          ],
          reason: "Paid after the register marked the session",
          dedupeKey: `entitlement_exception.raised:${key}`,
        });
    }
  }
  const closed = await tx.em.execute<
    { id: string; athlete_id: string; session_id: string | null }[]
  >(
    `UPDATE entitlement_exceptions
        SET status = 'resolved', resolution = 'keep', resolved_at = ?,
            resolution_reason = 'Paid in the app'
      WHERE tenant_id = ${T} AND exception_key = ? AND status = 'open'
      RETURNING id::text AS id, athlete_id::text AS athlete_id, session_id::text AS session_id`,
    [now, entitlementExceptionKeys.paymentPending(r.booking_id)],
  );
  // Review L6: the system's close of `payment_pending` (no staff member behind it) is audited.
  for (const c of closed)
    await tx.audit({
      action: "entitlement_exception.resolved",
      scopePath: await tenantRoot(tx),
      target: {
        type: "entitlement_exception",
        id: toPublicId("entitlementException", c.id),
        athleteId: toPublicId("athlete", c.athlete_id),
        eventId: c.session_id ? toPublicId("event", c.session_id) : null,
      },
      changes: [
        { field: "status", before: "open", after: "resolved", class: "public" },
        { field: "resolution", after: "keep", class: "public" },
        { field: "kind", after: "payment_pending", class: "public" },
      ],
      reason: "Paid in the app",
      dedupeKey: `entitlement_exception.resolved:${c.id}`,
    });
}
