import { bookingPolicy, paygInvoiceMoment } from "@academorix/domain";
import { toPublicId } from "@academorix/db";

import { OrderRow, type Invoice } from "../entities";
import type { Tx } from "../op";
import { stageNotice } from "./notices";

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
            f.session_starts_at, p.terms
       FROM booking_fundings f
       JOIN policy_versions p ON p.tenant_id = f.tenant_id AND p.id = f.policy_version_id
      WHERE f.tenant_id = ${T} AND f.booking_id = ? AND f.status = 'held' AND f.source = 'payg'
      FOR UPDATE OF f`,
    [booking],
  );
  if (!r || paygInvoiceMoment(bookingPolicy(r.terms)) !== "booking") return false;
  await tx.em.execute(
    `UPDATE booking_fundings SET status = 'reserved', hold_expires_at = NULL, updated_at = ?
      WHERE tenant_id = ${T} AND id = ?`,
    [tx.now.toISOString(), r.id],
  );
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
