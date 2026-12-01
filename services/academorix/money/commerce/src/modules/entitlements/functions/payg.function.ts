import { paygMoneyOnCancel } from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import { raiseFinanceAlert } from "../../commerce/actions/alerts.action";
import { applyTransition, invoiceDueMinor } from "../../billing/functions/billing.function";
import {
  InvoiceRow,
  OrderRow,
  type Invoice,
  type Order,
} from "../../../database/entities/entities";
import {
  liveChargeOrder,
  nextChargeRef,
  voidExternalOrder,
} from "../../commerce/actions/external-orders.action";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import {
  invoicePayments,
  lockInvoice,
  refundChannelsLeft,
} from "../../commerce/services/ledger.service";
import { tenantRoot, type Tx } from "../../commerce/services/op.service";
import { bookingOfPaygRef } from "./payg-confirm.function";
import { createOrder } from "../../commerce/functions/orders.function";
import { loadSettings } from "../../settings/functions/settings.function";
import {
  creditInvoiceBalance,
  createRefund,
  refundable,
  targetOf,
} from "../../commerce/services/refunds.service";
import { isWalkInPayer } from "../../commerce/actions/walk-in.action";

/*
 * Spec 058 E.22 — pay-as-you-go money. A PAYG funding locks its price (`amount_minor`, sibling rule
 * and promotion applied) but moves no money by itself. The academy's `payg.mode` (locked on the
 * booking's policy version) says when it is invoiced:
 *
 *   online          at booking, and PAID before the booking is confirmed (owner decision D4,
 *                   2026-11-14): the funding stays `held` while the family pays the invoice in the
 *                   app's payment sheet; the payment confirms it (`confirmPaidPaygBooking`), a
 *                   failure or the hold's end releases it and voids (or credits) the invoice.
 *   on_arrival      when the register marks the athlete present or late: the invoice is raised for
 *                   the desk to take at the door.
 *   invoice_after   the same moment, an ordinary invoice the family pays later.
 *
 * One LIVE charge per booking (billing day 1, risk R1): the first order is keyed `payg:<booking>`
 * (its `externalRef`); when a correction gave it back (voided, or credited to the wallet) and a later
 * correction makes the session chargeable again, a new order is raised under `payg:<booking>:r<n>`.
 * A retry, a replayed attendance event or a second path finds the live one and raises nothing.
 * Cancelling follows the units: a release gives the money back (an unpaid invoice is voided with a
 * reversing posting; a paid one becomes wallet credit; a part-paid one is both — what was paid
 * comes back to the wallet and the unpaid rest is credited, so nobody chases it), a forfeit keeps
 * it. An academy cancel always gives it back (`paygMoneyOnCancel`).
 *
 * A walk-in visitor (the academy's walk-in payer) is never credited to the shared walk-in wallet:
 * their payment comes back the way it was paid as a held staff refund, with a finance alert.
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

/** The order that charges this booking now, if any. */
export const livePaygOrder = (tx: Pick<Tx, "em">, bookingUuid: string): Promise<Order | null> =>
  liveChargeOrder(tx, paygOrderRef(bookingUuid));

/**
 * Invoice the session unless a live charge exists; returns false when there is nothing to charge
 * or it is charged already.
 */
export async function raisePaygInvoice(tx: Tx, f: PaygFunding): Promise<boolean> {
  if (f.amountMinor === null || f.amountMinor <= 0 || !f.currency) return false;
  if (await livePaygOrder(tx, f.bookingId)) return false;
  const ref = await nextChargeRef(tx, paygOrderRef(f.bookingId));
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
 * Give a live PAYG charge back (a release): nothing paid → the order is cancelled and its invoice
 * voided; paid in full → wallet credit (refund by the system rule); paid in part → the unpaid rest
 * is credited (a credit note for the balance, so dunning stops) and what was paid comes back to the
 * wallet, then the order is cancelled. Returns what happened.
 */
async function giveBack(
  tx: Tx,
  order: Order,
  reason: string,
): Promise<"voided" | "credited" | "none"> {
  if (order.externalRef && (await voidExternalOrder(tx, order.externalRef, reason)))
    return "voided";
  const { o, inv } = await targetOf(tx.em, order.id, null);
  if (!inv) return "none";
  let credited = false;
  if (
    order.status === "pending_payment" &&
    ["issued", "partially_paid", "overdue"].includes(inv.status)
  ) {
    // Part-paid: the rest is no longer owed. A KSA (ZATCA) invoice can't be credited here (its
    // credit note is a cleared e-document): staff settle its balance through a refund.
    if (inv.zatca)
      // Staff see it in Finance alerts (kind `payg_balance_open`) and settle it with a refund.
      await raiseFinanceAlert(tx.em, {
        kind: "payg_balance_open",
        invoiceId: inv.id,
        payerUserId: inv.payerUserId,
        // The balance still open (total less what was settled), not the invoice total.
        amountMinor: inv.totalMinor - (await invoicePayments(tx.em, inv.id)).settled,
        currency: inv.currency,
        detail: `A cancelled pay-as-you-go session's invoice ${inv.number} was part-paid. What was paid went back to the family's wallet; its unpaid rest is a ZATCA e-invoice balance, so credit it with a refund (the credit note is cleared with ZATCA).`,
        dedupeKey: `payg_balance_open:${inv.id}`,
      });
    else {
      await creditInvoiceBalance(tx, inv, reason);
      // The refund below re-reads the invoice status under its lock (syncInvoiceUnderLock); the
      // credit's "paid" must be in the database by then or the re-read puts "partially_paid" back.
      await tx.em.flush();
      credited = true;
    }
  }
  const { left } = await refundable(tx.em, o, inv);
  // Review M2: a visitor's money never goes to the academy's shared walk-in wallet (nobody could
  // spend it but the next visitor). It goes back the way it was paid, as a staff refund waiting in
  // the approvals inbox, and Finance alerts say so.
  if (left > 0 && (await isWalkInPayer(tx.em, inv.payerUserId))) {
    await refundWalkIn(tx, order, inv, left);
    credited = true;
  } else if (left > 0) {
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
    credited = true;
  }
  // A part-paid order stays `pending_payment` through the refund (it was never paid in full):
  // nothing is owed on it any more, so it is cancelled — no longer a live charge. (A ZATCA one
  // whose balance is still open stays for staff.)
  const now = await tx.em.findOne(OrderRow, { id: order.id }, { filters: { scope: false } });
  if (now?.status === "pending_payment" && !inv.zatca)
    applyTransition(now, "cancelled", {
      at: tx.now.toISOString(),
      byUserId: tx.actor.auth?.userID ?? null,
      note: `cancelled: ${reason}`,
    });
  return credited ? "credited" : "none";
}

/**
 * Review M2: give a walk-in visitor's payment back the way it was paid — one held staff refund per
 * payment channel (cash, card, bank transfer, card terminal), never wallet credit — and raise a
 * `walk_in_refund_due` finance alert so the desk pays the visitor out.
 */
async function refundWalkIn(tx: Tx, order: Order, inv: Invoice, left: number): Promise<void> {
  const settings = await loadSettings(tx.em);
  let rest = left;
  for (const channel of ["card", "cash", "bank_transfer", "card_terminal"] as const) {
    if (rest <= 0) break;
    const amount = Math.min(rest, (await refundChannelsLeft(tx.em, inv.id))[channel]);
    if (amount <= 0) continue;
    await createRefund(tx, settings, {
      orderId: order.id,
      invoiceId: null,
      amountMinor: amount,
      destination: channel,
      reason: "session_cancelled",
      note: "Walk-in pay-as-you-go session cancelled: pay the visitor back the way they paid",
      requestedBy: "staff",
      holdForApproval: true,
      bySystemRule: true,
    });
    rest -= amount;
  }
  await raiseFinanceAlert(tx.em, {
    kind: "walk_in_refund_due",
    invoiceId: inv.id,
    payerUserId: inv.payerUserId,
    amountMinor: left,
    currency: inv.currency,
    detail: `A walk-in visitor's pay-as-you-go session on invoice ${inv.number} was cancelled in time. Approve the refund waiting in Refunds and pay the visitor back the way they paid${rest > 0 ? "; part of it was not paid by card, cash or transfer, so settle that part by hand" : ""}.`,
    dedupeKey: `walk_in_refund_due:${inv.id}`,
  });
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
  const order = await livePaygOrder(tx, bookingUuid);
  if (!order) return "none";
  if (paygMoneyOnCancel(kind, unitsOutcome) === "keep") return "kept";
  if (order.status !== "pending_payment" && !PAID.has(order.status)) return "none";
  return giveBack(tx, order, "session cancelled");
}

/** Is the booking's live PAYG invoice paid in full? (online mode: confirm only then, D4). */
export async function paygPaid(tx: Pick<Tx, "em">, bookingUuid: string): Promise<boolean> {
  const order = await livePaygOrder(tx, bookingUuid);
  if (!order) return false;
  if (PAID.has(order.status)) return true;
  if (!order.invoiceId) return false;
  const inv = await tx.em.findOne(
    InvoiceRow,
    { id: order.invoiceId },
    { filters: { scope: false } },
  );
  if (!inv) return false;
  return inv.status === "paid" && (await invoicePayments(tx.em, inv.id)).settled >= inv.totalMinor;
}

/**
 * The live PAYG invoice of a booking (for the payment sheet): id + what is still outstanding (the
 * total less any part already paid or credited, integer minor units); null when none.
 */
export async function paygInvoiceDue(
  tx: Pick<Tx, "em">,
  bookingUuid: string,
): Promise<{ invoiceId: string; amountMinor: number; currency: string } | null> {
  const order = await livePaygOrder(tx, bookingUuid);
  if (!order?.invoiceId || order.status !== "pending_payment") return null;
  const inv = await tx.em.findOne(
    InvoiceRow,
    { id: order.invoiceId as never },
    { filters: { scope: false } },
  );
  if (!inv) return null;
  return {
    invoiceId: order.invoiceId,
    amountMinor: await invoiceDueMinor(tx.em, inv),
    currency: order.currency,
  };
}

/**
 * B1 (billing day 1): take the invoice lock of the booking's live PAYG charge, BEFORE the funding
 * row's lock. A payment holds the invoice lock and then confirms the funding (`settleDependents`),
 * so every path that may void or settle a PAYG invoice locks invoice → funding in the same order.
 */
export async function lockPaygInvoice(tx: Tx, bookingUuid: string): Promise<void> {
  const order = await livePaygOrder(tx, bookingUuid);
  if (order?.invoiceId) await lockInvoice(tx.em, tx.tenantID, order.invoiceId);
}

/**
 * D4 / S1: the card payment of an online PAYG booking's invoice was CANCELLED (the intent is
 * dead: `payment_intent.canceled`). Its hold ends now (the hold sweeper releases units, invoice and
 * seat within the minute). A declined card does not end it: the family may try again until
 * `payBy`. Any other invoice: nothing.
 */
export async function endHoldOnCanceledPayment(tx: Tx, invoiceId: string): Promise<boolean> {
  const order = await tx.em.findOne(
    OrderRow,
    { invoiceId: invoiceId as never },
    { filters: { scope: false } },
  );
  const booking = bookingOfPaygRef(order?.externalRef);
  if (!booking) return false;
  const rows = await tx.em.execute<{ id: string }[]>(
    `UPDATE booking_fundings SET hold_expires_at = ?, updated_at = ?
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND booking_id = ? AND status = 'held' AND source = 'payg'
      RETURNING id::text AS id`,
    [tx.now.toISOString(), tx.now.toISOString(), booking],
  );
  return rows.length > 0;
}
