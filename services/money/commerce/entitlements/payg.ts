import { paygMoneyOnCancel } from "@academorix/domain";
import { toPublicId } from "@academorix/db";

import { OrderRow } from "../entities";
import { resolveIssuer } from "../issuer";
import { tenantRoot, type Tx } from "../op";
import { createOrder } from "../orders";
import { loadSettings } from "../settings";
import { voidExternalOrder } from "../external-orders";
import { createRefund, refundable, targetOf } from "../refunds";

/*
 * Spec 058 E.22 — pay-as-you-go money. A PAYG funding locks its price (`amount_minor`, sibling rule
 * and promotion applied) but moves no money by itself. The academy's `payg.mode` (locked on the
 * booking's policy version) says when it is invoiced:
 *
 *   online          at booking: the invoice exists as soon as the funding does, for the family to
 *                   pay in the booking sheet (pay-split). `payg.unpaid` need not be `permit`.
 *   on_arrival      when the register marks the athlete present or late: the invoice is raised for
 *                   the desk to take at the door.
 *   invoice_after   the same moment, an ordinary invoice the family pays later.
 *
 * The order is keyed `payg:<booking>` (its `externalRef`), so a retry, a replayed attendance event
 * or a corrected mark raises one invoice. Cancelling follows the units: a release gives the money
 * back (an unpaid invoice is voided with a reversing posting; a paid one becomes wallet credit),
 * a forfeit keeps it. An academy cancel always gives it back (`paygMoneyOnCancel`).
 *
 * A paid invoice is given back through the ordinary refund path (`createRefund`, destination
 * wallet, pre-approved, raised by the system rule): it issues a credit note that reverses revenue
 * and VAT, posts the ledger and credits the wallet. A card refund of a PAYG session stays a staff
 * action through the normal refund screens.
 */

export const paygOrderRef = (bookingUuid: string) => `payg:${bookingUuid}`;

export interface PaygFunding {
  bookingId: string;
  athleteId: string;
  payerUserId: string;
  amountMinor: number | null;
  currency: string | null;
  sessionScopePath: string | null;
}

const PAID = new Set(["paid", "fulfilled", "completed", "partially_refunded"]);

/** Invoice the session once; returns false when there is nothing to charge or it was done. */
export async function raisePaygInvoice(tx: Tx, f: PaygFunding): Promise<boolean> {
  if (f.amountMinor === null || f.amountMinor <= 0 || !f.currency) return false;
  const ref = paygOrderRef(f.bookingId);
  const existing = await tx.em.findOne(
    OrderRow,
    { externalRef: ref },
    { filters: { scope: false } },
  );
  if (existing) return false;
  const s = await loadSettings(tx.em);
  const root = await tenantRoot(tx);
  const issuer = await resolveIssuer(tx.actor, { path: f.sessionScopePath ?? root }, f.currency);
  await createOrder(
    tx,
    {
      payerUserId: toPublicId("user", f.payerUserId),
      scopeId: issuer.scopeId,
      lines: [
        {
          kind: "event",
          description: "Pay-as-you-go session",
          unitMinor: f.amountMinor,
          quantity: 1,
          athleteId: toPublicId("athlete", f.athleteId),
        },
      ],
      submit: true,
      note: `session booking ${toPublicId("sessionBooking", f.bookingId)}`,
      externalRef: ref,
    },
    issuer,
    s,
  );
  return true;
}

/**
 * The booking was cancelled (`kind: family`) or the academy cancelled the session. Money follows
 * the units' outcome; returns what happened to the money.
 */
export async function settlePaygOnCancel(
  tx: Tx,
  bookingUuid: string,
  kind: "family" | "academy",
  unitsOutcome: "release" | "forfeit",
): Promise<"none" | "kept" | "voided" | "credited"> {
  const ref = paygOrderRef(bookingUuid);
  const order = await tx.em.findOne(OrderRow, { externalRef: ref }, { filters: { scope: false } });
  if (!order || order.status === "cancelled" || order.status === "refunded") return "none";
  if (paygMoneyOnCancel(kind, unitsOutcome) === "keep") return "kept";
  if (await voidExternalOrder(tx, ref, "session cancelled")) return "voided";
  if (!PAID.has(order.status)) return "none";
  const { o, inv } = await targetOf(tx.em, order.id, null);
  if (!inv) return "none";
  const { left } = await refundable(tx.em, o, inv);
  if (left <= 0) return "none";
  await createRefund(tx, await loadSettings(tx.em), {
    orderId: order.id,
    invoiceId: null,
    amountMinor: left,
    destination: "wallet",
    reason: "session_cancelled",
    note: "Pay-as-you-go session cancelled",
    requestedBy: "staff",
    preApproved: true,
    bySystemRule: true,
  });
  return "credited";
}
