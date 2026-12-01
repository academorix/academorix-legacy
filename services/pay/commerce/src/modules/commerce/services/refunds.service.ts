import { coded, withCode } from "#lib/errors";
import {
  buildZatcaQr,
  checkRefundAmount,
  refundAwaitsResolution,
  statusAfterRefundFailed,
  zatcaAmount,
  creditNoteSplit,
  refundDecisionBlocker,
  platformFeeEntries,
  refundEntries,
  refundPaidOutEntries,
  walletAccount,
  refundToPayoutEntries,
  refundedApplicationFee,
  resolveRefundDestination,
  providerAmountProblem,
  isManualRefundDestination,
  PAYOUT_SOURCE_ACCOUNT,
  type RefundDestination,
  type RefundDestinationRequest,
  invoiceVoidEntries,
  refundNeedsApproval,
  refundableMinor,
  statusAfterRefund,
  canTransitionOrder,
  planRefundAsPaid,
  refundWaysAsPaid,
  type OrderStatus,
  type PaidByChannel,
  type RefundWay,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";

import {
  applyTransition,
  invoiceEvent,
  money,
  syncInvoiceUnderLock,
  zatcaBuyerOf,
  zatcaFor,
} from "../../billing/functions/billing.function";
import { freezeFx, frozenFxOfRefund, reportingCurrencyOf } from "./fx.service";
import {
  CreditNoteRow,
  DebitNoteRow,
  InvoiceRow,
  OrderRow,
  PaymentIntentRow,
  RefundRow,
  ReturnRow,
  type Invoice,
  type Order,
  type Refund,
} from "../../../database/entities/entities";
import { resolveIssuer } from "./issuer.service";
import { raiseFinanceAlert } from "../actions/alerts.action";
import {
  grantsRemaining,
  invoiceDisputed,
  invoicePayments,
  lockPayerWallet,
  post,
  refundChannelsLeft,
} from "./ledger.service";
import { actorUserId, tenantRoot, type Tx } from "./op.service";
import { numberingAt, takeNumber } from "./numbering.service";
import {
  loadSettings,
  nextNumber,
  type Settings,
} from "../../settings/functions/settings.function";
import { refundWindowBlocker } from "../functions/refund-cancel-rules.function";
import { paymentProviderFor } from "./stripe.service";
import { refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import { reversePackCredits } from "../../entitlements/functions/pack-reversal.function";
import { grantCredit } from "../functions/wallet.function";
import type { CreditNoteWire, RefundViewWire, RefundWire } from "../functions/wire.function";

/*
 * Refunds. Money moves only when a refund is PROCESSED. Families always need approval; staff
 * only above the threshold; the approver is never the staff requester (four eyes). A refund
 * never exceeds what was paid less every refund that isn't rejected — checked at request AND
 * again at approval. Processing issues a credit note (reverses revenue + VAT at the invoice's
 * effective rate), posts the ledger, and either credits the wallet or refunds the card.
 */

export async function targetOf(
  em: EntityManager,
  orderId: string | null,
  invoiceId: string | null,
) {
  const o = orderId ? await em.findOne(OrderRow, { id: orderId as never }) : null;
  if (orderId && !o) throw coded.notFound("commerce_order_not_found", "order not found");
  // An order and an invoice given together must be the order's own invoice. A draft order (no
  // invoice yet) never borrows another record's invoice: that would count another invoice's
  // payments against this order's refunds and payer. Answered as not found, no existence leak.
  if (o && invoiceId && (o.invoiceId ?? null) !== invoiceId)
    throw coded.notFound("commerce_invoice_not_found", "invoice not found");
  const invId = o?.invoiceId ?? invoiceId;
  const inv = invId ? await em.findOne(InvoiceRow, { id: invId as never }) : null;
  if (!o && !inv)
    throw coded.invalidArgument(
      "commerce_choose_order_or_invoice",
      "Choose an order or an invoice to refund",
    );
  return { o, inv };
}

/** Paid on the order's invoice (or the invoice), and what is still refundable. */
export async function refundable(
  em: EntityManager,
  o: Order | null,
  inv: Invoice | null,
  exceptId?: string,
) {
  // Less what a card dispute already took back: the bank returned that money to the cardholder.
  const paid = inv
    ? Math.max(0, (await invoicePayments(em, inv.id)).total - (await invoiceDisputed(em, inv.id)))
    : 0;
  const where = o ? { orderId: o.id as never } : { invoiceId: inv!.id as never, orderId: null };
  const others = (await em.find(RefundRow, where)).filter((r) => r.id !== exceptId);
  return {
    paid,
    left: refundableMinor(
      paid,
      others.map((r) => ({
        status: r.status as "processed",
        amount: money(r.amountMinor, r.currency),
      })),
    ),
  };
}

export function refundWire(r: Refund): RefundWire {
  return {
    id: r.id,
    orderId: r.orderId ?? null,
    invoiceId: r.invoiceId ?? null,
    returnId: r.returnId ?? null,
    payerUserId: r.payerUserId,
    amount: money(r.amountMinor, r.currency),
    destination: r.destination,
    reason: r.reason,
    note: r.note,
    status: r.status,
    requestedByUserId: r.requestedByUserId ?? null,
    requestedBy: r.requestedBy,
    requestedAt: r.requestedAt.toISOString(),
    decidedByUserId: r.decidedByUserId ?? null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote ?? null,
    processedAt: r.processedAt?.toISOString() ?? null,
    creditNoteId: r.creditNoteId ?? null,
    debitNoteId: r.debitNoteId ?? null,
    resolution: (r.resolution ?? null) as RefundWire["resolution"],
    reissuedRefundId: r.reissuedRefundId ?? null,
    payout: r.payoutStatus
      ? {
          status: r.payoutStatus as "pending" | "paid",
          paidOutBy: r.paidOutBy ?? null,
          paidOutAt: r.paidOutAt?.toISOString() ?? null,
          reference: r.payoutReference ?? null,
        }
      : null,
  };
}

export async function refundView(
  em: EntityManager,
  r: Refund,
  settings: Settings,
  viewerUserId: string | null,
  canDecide: boolean,
): Promise<RefundViewWire> {
  const cn = r.creditNoteId
    ? await em.findOne(CreditNoteRow, { id: r.creditNoteId as never })
    : null;
  const inv = cn ? await em.findOne(InvoiceRow, { id: cn.invoiceId as never }) : null;
  const blocker = viewerUserId
    ? refundDecisionBlocker(
        {
          status: r.status as "pending_approval",
          requestedByUserId: r.requestedByUserId as never,
          requestedBy: r.requestedBy as "staff",
          resolution: r.resolution ?? null,
        },
        viewerUserId,
      )
    : "sign in";
  const dn = r.debitNoteId ? await em.findOne(DebitNoteRow, { id: r.debitNoteId as never }) : null;
  return {
    ...refundWire(r),
    creditNote: cn
      ? {
          id: cn.id,
          number: cn.number,
          invoiceId: cn.invoiceId,
          invoiceNumber: inv?.number ?? "",
          refundId: cn.refundId ?? "",
          issuedOn: cn.issuedOn,
          reason: cn.reason,
          net: money(cn.netMinor, cn.currency),
          tax: money(cn.taxMinor, cn.currency),
          total: money(cn.totalMinor, cn.currency),
          issuerEntityId: cn.issuerEntityId ?? null,
        }
      : null,
    debitNote: dn
      ? {
          id: dn.id,
          number: dn.number,
          creditNoteId: dn.creditNoteId,
          issuedOn: dn.issuedOn,
          reason: dn.reason,
          net: money(dn.netMinor, dn.currency),
          tax: money(dn.taxMinor, dn.currency),
          total: money(dn.totalMinor, dn.currency),
          qr: dn.qr ?? null,
        }
      : null,
    overThreshold: r.amountMinor > settings.refundApprovalThreshold.amountMinor,
    can: {
      decide: canDecide && !blocker,
      blocker: canDecide ? blocker : "missing permission invoices.refund",
    },
  };
}

export interface CreateRefundInput {
  orderId: string | null;
  invoiceId: string | null;
  amountMinor: number;
  /** `original`: the way the invoice was paid when that can cover it, else wallet credit. */
  destination: RefundDestinationRequest;
  reason: string;
  note: string;
  requestedBy: "family" | "staff";
  returnId?: string | null;
  /** A received return was approved already — no second approval. */
  preApproved?: boolean;
  /** Always wait in the approvals inbox, even under the threshold (raised by the system). */
  holdForApproval?: boolean;
  /**
   * A refund the system raises by a rule with no user behind it (a pay-as-you-go session that was
   * released): the payer is recorded as the requester and nobody is recorded as the decider.
   */
  bySystemRule?: boolean;
  /** `as_paid`: asked for back the way it was paid (N6-7); recorded in the audit row. */
  route?: "as_paid";
}

export async function createRefund(
  tx: Tx,
  settings: Settings,
  input: CreateRefundInput,
): Promise<Refund> {
  const { em } = tx;
  const { o, inv } = await targetOf(em, input.orderId, input.invoiceId);
  // Refunds on one invoice run one after another (two staff, two tabs), and after any payment.
  if (inv) await syncInvoiceUnderLock(tx, inv);
  if (input.note.length > 500)
    throw coded.invalidArgument(
      "commerce_keep_note_under_500_characters",
      "Keep the note under 500 characters",
    );
  const { left } = await refundable(em, o, inv);
  const problem = checkRefundAmount(input.amountMinor, left);
  if (problem) throw coded.failedPrecondition("commerce_refunds_not_allowed_now", problem);
  // Never "refund to card" what was not captured by card: a booked refund with no money sent.
  const route = inv
    ? resolveRefundDestination(
        input.destination,
        input.amountMinor,
        await refundChannelsLeft(em, inv.id),
      )
    : {
        destination: input.destination === "original" ? "wallet" : input.destination,
        problem: null,
      };
  if (route.problem)
    throw withCode(
      APIError.failedPrecondition(route.problem).withDetails({
        code: "refund_destination_exceeds_paid",
      }),
      "commerce_refund_destination_exceeds_paid",
    );
  // A guest invoice (an outside hirer, V21) has no account and so no wallet: its refund goes back to the card it was
  // paid with, or it waits for the desk; never to a wallet nobody can open.
  if (route.destination === "wallet" && o?.externalRef?.startsWith("hire-quote:"))
    throw coded.failedPrecondition(
      "commerce_guest_invoice_refunds_go_to_the_card",
      "a guest invoice is refunded to the card it was paid with, not to a wallet",
    );
  const cardAmountProblem =
    route.destination === "card"
      ? providerAmountProblem(input.amountMinor, o?.currency ?? inv!.currency)
      : null;
  if (cardAmountProblem)
    throw coded.invalidArgument("commerce_card_amount_not_accepted", cardAmountProblem);
  if (input.requestedBy === "family") {
    const window = refundWindowBlocker(
      (await refundCancelPolicyAt(tx.actor, (inv ?? o!).scopeId)).refundWindowDays,
      inv?.paidOn ?? inv?.issuedOn ?? tx.today,
      tx.today,
    );
    if (window) throw coded.failedPrecondition("commerce_refunds_not_allowed_now", window);
  }
  const requester =
    actorUserId(tx.actor) ?? (input.bySystemRule ? (o?.payerUserId ?? inv!.payerUserId) : null);
  if (!requester)
    throw coded.failedPrecondition(
      "commerce_refund_needs_requesting_user",
      "a refund needs a requesting user",
    );
  const r = em.create(RefundRow, {
    id: newPublicId("refund"),
    tenantId: tx.tenantID as never,
    orderId: (o?.id ?? null) as never,
    invoiceId: (inv?.id ?? null) as never,
    returnId: (input.returnId ?? null) as never,
    payerUserId: (o?.payerUserId ?? inv!.payerUserId) as never,
    amountMinor: input.amountMinor,
    currency: o?.currency ?? inv!.currency,
    destination: route.destination,
    reason: input.reason,
    note: input.note.trim(),
    status: "pending_approval",
    requestedByUserId: requester as never,
    requestedBy: input.requestedBy,
    requestedAt: tx.now,
    decidedByUserId: null,
    decidedAt: null,
    decisionNote: null,
    processedAt: null,
    creditNoteId: null,
    providerRef: null,
  });
  await em.flush();
  const needsApproval =
    !!input.holdForApproval ||
    (!input.preApproved &&
      refundNeedsApproval(
        input.amountMinor,
        input.requestedBy,
        settings.refundApprovalThreshold.amountMinor,
      ));
  await tx.audit({
    action: input.requestedBy === "family" ? "refund.requested" : "refund.issued",
    scopePath: inv?.scopePath ?? o!.scopePath,
    target: {
      type: "refund",
      id: r.id,
      label: o?.number ?? inv?.number ?? null,
      parent: o ? { type: "order", id: o.id } : { type: "invoice", id: inv!.id },
    },
    changes: [
      { field: "amountMinor", after: r.amountMinor, class: "public" },
      { field: "destination", after: r.destination, class: "public" },
      { field: "reason", after: r.reason, class: "public" },
      { field: "needsApproval", after: needsApproval, class: "internal" },
      ...(input.route ? [{ field: "route", after: input.route, class: "public" as const }] : []),
    ],
    reason: input.note || null,
  });
  if (!needsApproval) {
    r.decidedByUserId = (input.bySystemRule ? null : requester) as never;
    r.decidedAt = tx.now;
    await processRefund(tx, r, o, inv!);
  } else await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "requested") });
  return r;
}

/*
 * N6-7: refund the way it was paid. The default route back: the first way the invoice was paid
 * (card, cash, bank transfer, card terminal, then wallet credit) that can take the whole amount.
 * Never silently another way: when no single way can, it is refused with what each way can still
 * take and that wallet credit is allowed. Never more than paid less earlier refunds (and disputes).
 */

/** What can go back the way it was paid on an order / invoice, by way. */
export async function refundRouteAsPaid(
  em: EntityManager,
  o: Order | null,
  inv: Invoice | null,
): Promise<{
  currency: string;
  paidMinor: number;
  refundableMinor: number;
  channelLeft: PaidByChannel;
  ways: RefundWay[];
}> {
  const { paid, left } = await refundable(em, o, inv);
  const channelLeft: PaidByChannel = inv
    ? await refundChannelsLeft(em, inv.id)
    : { card: 0, cash: 0, bank_transfer: 0, card_terminal: 0 };
  return {
    currency: o?.currency ?? inv!.currency,
    paidMinor: paid,
    refundableMinor: left,
    channelLeft,
    ways: refundWaysAsPaid(left, channelLeft),
  };
}

export interface RefundAsPaidInput {
  orderId: string | null;
  invoiceId: string | null;
  /** Integer minor units; null = everything still refundable (a full refund). */
  amountMinor: number | null;
  reason: string;
  note: string;
}

/**
 * A staff refund back the way it was paid. The caller has checked the permission at the record's
 * scope. The amount and the way are read under the invoice lock, and `createRefund` checks both
 * again (threshold approval, four eyes, credit note and ledger as for any refund).
 */
export async function createRefundAsPaid(
  tx: Tx,
  settings: Settings,
  input: RefundAsPaidInput,
): Promise<Refund> {
  const { o, inv } = await targetOf(tx.em, input.orderId, input.invoiceId);
  if (inv) await syncInvoiceUnderLock(tx, inv);
  const route = await refundRouteAsPaid(tx.em, o, inv);
  const amountMinor = input.amountMinor ?? route.refundableMinor;
  const plan = planRefundAsPaid({
    amountMinor,
    refundableMinor: route.refundableMinor,
    channelLeft: route.channelLeft,
    currency: route.currency,
    cardAmountProblem: Number.isSafeInteger(amountMinor)
      ? providerAmountProblem(amountMinor, route.currency)
      : null,
  });
  if (!plan.ok) {
    const details = {
      code: "refund_as_paid_refused",
      reason: plan.reason,
      alternatives: plan.alternatives.map((w) => ({
        destination: w.destination,
        amountMinor: w.leftMinor,
        currency: route.currency,
      })),
    };
    if (plan.reason === "invalid_amount")
      throw withCode(
        APIError.invalidArgument(plan.problem).withDetails(details),
        "commerce_refund_amount_must_be_positive_minor_units",
      );
    throw withCode(
      APIError.failedPrecondition(plan.problem).withDetails(details),
      "commerce_refund_as_paid_refused",
    );
  }
  return createRefund(tx, settings, {
    orderId: o?.id ?? null,
    invoiceId: inv?.id ?? null,
    amountMinor,
    destination: plan.destination,
    reason: input.reason,
    note: input.note,
    requestedBy: "staff",
    route: "as_paid",
  });
}

/**
 * Void an open invoice nothing was paid on: a reversing posting (the original stays), status
 * `void`, an `invoice-changed` event and an audit row. The caller checks it is voidable.
 */
export async function voidInvoice(tx: Tx, inv: Invoice, reason: string) {
  if (inv.totalMinor > 0)
    await post(tx.em, {
      kind: "invoice_issued",
      memo: `Void ${inv.number} (${reason})`,
      entries: invoiceVoidEntries(
        inv.payerUserId,
        inv.totalMinor - inv.taxMinor,
        inv.taxMinor,
        inv.currency,
      ),
      ref: { invoiceId: inv.id, orderId: inv.orderId ?? null },
      costCentre: inv.scopePath,
      actorUserId: actorUserId(tx.actor),
      key: `invoice_voided:${inv.id}`,
      at: tx.now,
    });
  const before = inv.status;
  inv.status = "void";
  inv.voidedAt = tx.now;
  inv.voidReason = reason;
  inv.updatedAt = tx.now;
  await tx.emit({ topic: "invoice-changed", message: await invoiceEvent(tx, inv, "voided", 0) });
  await tx.audit({
    action: "invoice.voided",
    scopePath: inv.scopePath,
    target: { type: "invoice", id: inv.id, label: inv.number, athleteId: inv.athleteId ?? null },
    changes: [
      { field: "status", before, after: "void", class: "public" },
      { field: "total", after: inv.totalMinor, class: "public" },
    ],
    reason,
    dedupeKey: `invoice.voided:${inv.id}`,
  });
}

/**
 * Credit the UNPAID balance of a part-paid invoice (money audit D-L5): a credit note for the balance
 * that reverses its revenue and VAT (Dr revenue, Dr vat, Cr receivable), no money moves, the amount
 * due falls to zero and dunning stops. Nothing paid → the invoice is simply voided. A KSA (ZATCA)
 * invoice is refused here: its credit note is a cleared e-document, issue it through a refund.
 */
export async function creditInvoiceBalance(
  tx: Tx,
  inv: Invoice,
  reason: string,
): Promise<{ creditNoteId: string | null; balanceMinor: number }> {
  await syncInvoiceUnderLock(tx, inv);
  if (!["issued", "partially_paid", "overdue"].includes(inv.status))
    throw coded.failedPrecondition(
      "commerce_only_open_invoice_unpaid_balance_can_be",
      "Only an open invoice's unpaid balance can be credited",
    );
  const pays = await invoicePayments(tx.em, inv.id);
  const balance = inv.totalMinor - pays.settled;
  if (balance <= 0)
    throw coded.failedPrecondition(
      "commerce_nothing_is_left_to_pay_on_this",
      "Nothing is left to pay on this invoice",
    );
  if (pays.total === 0) {
    await voidInvoice(tx, inv, reason);
    return { creditNoteId: null, balanceMinor: balance };
  }
  if (inv.zatca)
    throw coded.failedPrecondition(
      "commerce_this_invoice_is_zatca_e_invoice_credit",
      "This invoice is a ZATCA e-invoice: credit its balance with a refund so the credit note is cleared with ZATCA.",
    );
  const { em } = tx;
  const s = await loadSettings(em);
  const credited = await em.find(CreditNoteRow, { invoiceId: inv.id as never });
  const debited = await em.find(DebitNoteRow, { invoiceId: inv.id as never });
  const sum = (xs: { netMinor: number; taxMinor: number }[], k: "netMinor" | "taxMinor") =>
    xs.reduce((x, c) => x + c[k], 0);
  const split = creditNoteSplit({
    refundGross: balance,
    invoiceNet: inv.totalMinor - inv.taxMinor,
    invoiceTax: inv.taxMinor,
    alreadyCreditedNet: sum(credited, "netMinor") - sum(debited, "netMinor"),
    alreadyCreditedTax: sum(credited, "taxMinor") - sum(debited, "taxMinor"),
  });
  const cn = em.create(CreditNoteRow, {
    id: newPublicId("creditNote"),
    tenantId: tx.tenantID as never,
    number: await takeNumber(
      em,
      await numberingAt(tx.actor, inv.scopeId, s),
      "credit_note",
      inv.entityId ?? null,
    ),
    invoiceId: inv.id as never,
    refundId: null,
    forOpenAmount: true,
    issuedOn: tx.today,
    reason,
    netMinor: split.net,
    taxMinor: split.tax,
    totalMinor: balance,
    currency: inv.currency,
    issuerEntityId: (inv.entityId ?? null) as never,
    zatca: null,
  });
  await post(em, {
    kind: "invoice_credit",
    memo: `Credit note ${cn.number} · unpaid balance of ${inv.number} (${reason})`,
    entries: invoiceVoidEntries(inv.payerUserId, split.net, split.tax, inv.currency),
    ref: { invoiceId: inv.id, orderId: inv.orderId ?? null },
    costCentre: inv.scopePath,
    actorUserId: actorUserId(tx.actor),
    key: `invoice_credit:${inv.id}:${cn.id}`,
    at: tx.now,
  });
  // The balance is settled by the credit: the invoice is closed, dunning (open invoices only) stops.
  const before = inv.status;
  inv.status = "paid";
  inv.paidOn = tx.today;
  inv.updatedAt = tx.now;
  await tx.audit({
    action: "credit_note.issued",
    scopePath: inv.scopePath,
    target: { type: "invoice", id: inv.id, label: cn.number, athleteId: inv.athleteId ?? null },
    changes: [
      { field: "net", after: split.net, class: "public" },
      { field: "tax", after: split.tax, class: "public" },
      { field: "kind", after: "invoice_balance", class: "public" },
      { field: "status", before, after: inv.status, class: "public" },
    ],
    reason,
    dedupeKey: `credit_note.issued:${cn.id}`,
  });
  return { creditNoteId: cn.id, balanceMinor: balance };
}

export const ORDER_CANCELLED_REASON = "order cancelled";

/**
 * Owner decision 2026-10-18: cancelling an order settles its invoice. Nothing paid → the invoice
 * is voided. Anything paid → it stays, and a refund request for what is still refundable waits
 * in the approvals inbox (wallet credit + credit note once approved). Idempotent: a void invoice
 * is skipped, and a second run finds nothing left to refund.
 */
export async function settleCancelledOrderInvoice(
  tx: Tx,
  o: Order,
): Promise<"none" | "voided" | "refund_requested"> {
  if (!o.invoiceId) return "none";
  const inv = await tx.em.findOne(InvoiceRow, { id: o.invoiceId as never });
  if (!inv || inv.status === "void") return "none";
  const { paid, left } = await refundable(tx.em, o, inv);
  if (paid === 0) {
    await voidInvoice(tx, inv, ORDER_CANCELLED_REASON);
    return "voided";
  }
  if (left <= 0) return "none";
  await createRefund(tx, await loadSettings(tx.em), {
    orderId: o.id,
    invoiceId: null,
    amountMinor: left,
    // Wallet credit works whatever the payment method (the cancelled order's refund request waits
    // for approval; staff can choose the way it was paid when they decide to pay it out).
    destination: "wallet",
    reason: "other",
    note: "Order cancelled",
    requestedBy: "staff",
    holdForApproval: true,
  });
  return "refund_requested";
}

export async function refundEvent(
  tx: Pick<Tx, "tenantID" | "now" | "em">,
  r: Refund,
  kind: "requested" | "processed" | "rejected" | "failed" | "resolved",
) {
  // Only a processed refund has a frozen conversion (it is frozen when the money moves); a
  // failed one's row stays — the reversal posts a negative ledger amount, never edits FX.
  const fx =
    kind === "processed" || kind === "failed"
      ? await frozenFxOfRefund(tx.em, `refund:${r.id}`)
      : null;
  const creditNote = r.creditNoteId
    ? await tx.em.findOne(CreditNoteRow, { id: r.creditNoteId as never })
    : null;
  // F-03: the refund's scope (its invoice's, else its order's) travels with the event.
  const scopeOf = r.invoiceId
    ? await tx.em.findOne(InvoiceRow, { id: r.invoiceId as never })
    : r.orderId
      ? await tx.em.findOne(OrderRow, { id: r.orderId as never })
      : null;
  return {
    version: 1 as const,
    dedupeKey: `refund-${kind}:${r.id}`,
    creditNoteNumber: creditNote?.number ?? null,
    tenantId: tx.tenantID,
    kind,
    refundId: r.id,
    orderId: r.orderId ?? null,
    invoiceId: r.invoiceId ?? null,
    payerUserId: r.payerUserId,
    amount: money(r.amountMinor, r.currency),
    destination: r.destination as RefundDestination,
    scopePath: scopeOf?.scopePath ?? null,
    reporting: fx
      ? {
          currency: fx.currency,
          rate: fx.rate,
          source: fx.source,
          fetchedAt: fx.fetchedAt.toISOString(),
          amountMinor: fx.amountMinor,
        }
      : null,
    occurredAt: tx.now.toISOString(),
  };
}

/** Credit note + ledger + wallet lot / card refund + order status — one transaction (the caller's). */
export async function processRefund(
  tx: Tx,
  r: Refund,
  o: Order | null,
  inv: Invoice,
  /** Stripe refunded already (dashboard / async refund via the webhook): record, don't call it. */
  providerRef?: string,
): Promise<void> {
  const { em } = tx;
  const s = await loadSettings(em);
  const credited = await em.find(CreditNoteRow, { invoiceId: inv.id as never });
  // A debit note (failed card refund) gives its credit note back.
  const debited = await em.find(DebitNoteRow, { invoiceId: inv.id as never });
  const sum = (xs: { netMinor: number; taxMinor: number }[], k: "netMinor" | "taxMinor") =>
    xs.reduce((x, c) => x + c[k], 0);
  const split = creditNoteSplit({
    refundGross: r.amountMinor,
    // total - tax is the net under both price entries (subtotal - discount is the gross when prices include VAT).
    invoiceNet: inv.totalMinor - inv.taxMinor,
    invoiceTax: inv.taxMinor,
    alreadyCreditedNet: sum(credited, "netMinor") - sum(debited, "netMinor"),
    alreadyCreditedTax: sum(credited, "taxMinor") - sum(debited, "taxMinor"),
  });
  const cn = em.create(CreditNoteRow, {
    id: newPublicId("creditNote"),
    tenantId: tx.tenantID as never,
    number: await takeNumber(
      em,
      await numberingAt(tx.actor, inv.scopeId, s),
      "credit_note",
      inv.entityId ?? null,
    ),
    invoiceId: inv.id as never,
    refundId: r.id as never,
    issuedOn: tx.today,
    reason: r.note || r.reason.replace(/_/g, " "),
    netMinor: split.net,
    taxMinor: split.tax,
    totalMinor: r.amountMinor,
    currency: r.currency,
    issuerEntityId: (inv.entityId ?? null) as never,
    zatca: null,
  });
  if (inv.zatca && inv.entityId) {
    // A KSA invoice's credit note is a ZATCA document too (381, referencing the invoice).
    const issuer = await resolveIssuer(tx.actor, inv.scopeId, inv.currency);
    if (issuer.entity && issuer.regime.eInvoicing === "zatca")
      cn.zatca = (await zatcaFor(
        em,
        fromPublicId("tenant", tx.tenantID),
        issuer,
        {
          kind: "credit_note",
          id: cn.id,
          number: cn.number,
          createdAt: tx.now,
          currency: cn.currency,
          rateBps: inv.rateBps,
          lines: [
            {
              description: `Credit · ${inv.number}`,
              quantity: 1,
              unitMinor: split.net,
              discountMinor: 0,
            },
          ],
        },
        381,
        { invoiceNumber: inv.number, reason: cn.reason },
        // A standard (B2B) invoice's credit note names the same buyer (ACA-783: a school).
        zatcaBuyerOf(inv.zatca),
      )) as never;
  }
  let settlement: { currency: string; exchangeRate: number | null } | null = null;
  // Refunded by the academy itself (its Stripe Dashboard): Stripe keeps our application fee then.
  if (r.destination === "card" && providerRef) {
    r.providerRef = providerRef;
    const pi = await em.findOne(
      PaymentIntentRow,
      { invoiceId: inv.id as never, status: "succeeded" },
      { orderBy: { createdAt: "desc" } },
    );
    // D-2: a dashboard refund reports at Stripe's rate too, read back from its balance transaction.
    // Best effort: a Stripe read failure must not lose the refund; it falls back to the ECB rate.
    settlement = await (
      await paymentProviderFor(tx.tenantID)
    )
      .refundSettlement({ refundRef: providerRef, accountRef: pi?.accountRef ?? null })
      .catch(() => null);
  } else if (r.destination === "card") {
    // Checked again where the money moves: payments and refunds may have changed since the request.
    const left = await refundChannelsLeft(em, inv.id, r.id);
    if (left.card < r.amountMinor)
      throw withCode(
        APIError.failedPrecondition(
          resolveRefundDestination("card", r.amountMinor, left).problem ??
            "This invoice was not paid by card for that amount",
        ).withDetails({ code: "refund_destination_exceeds_paid" }),
        "commerce_refund_destination_exceeds_paid",
      );
    const pi = (
      await em.find(
        PaymentIntentRow,
        { invoiceId: inv.id as never, status: "succeeded" },
        { orderBy: { createdAt: "desc" } },
      )
    ).find((x) => x.amountMinor >= r.amountMinor);
    if (!pi)
      throw withCode(
        APIError.failedPrecondition(
          "No single card payment on this invoice is large enough for that refund. Refund it in parts, or to wallet credit.",
        ).withDetails({ code: "refund_destination_exceeds_paid" }),
        "commerce_refund_destination_exceeds_paid",
      );
    {
      const re = await (
        await paymentProviderFor(tx.tenantID)
      ).refund({
        paymentIntentRef: pi.providerRef,
        amountMinor: r.amountMinor,
        // A direct charge is refunded on the academy's account, with Academorix's fee given back.
        accountRef: pi.accountRef ?? null,
        metadata: { tenant_id: tx.tenantID, refund_id: r.id, invoice_id: inv.id },
        idempotencyKey: `${tx.tenantID}:refund:${r.id}`,
      });
      const feeBack = refundedApplicationFee(pi.applicationFeeMinor, pi.amountMinor, r.amountMinor);
      if (pi.accountRef && feeBack > 0)
        await post(em, {
          kind: "platform_fee",
          memo: `Academorix Pay fee refunded · ${inv.number}`,
          entries: platformFeeEntries(-feeBack, r.currency),
          ref: { invoiceId: inv.id, refundId: r.id },
          key: `platform_fee_refund:${r.id}`,
          at: tx.now,
        });
      r.providerRef = re.id;
      settlement = re.settlement ?? null;
      await em.execute(
        `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at) VALUES (?, ?, 'refund', now())
         ON CONFLICT DO NOTHING`,
        [re.id, fromPublicId("tenant", tx.tenantID)],
      );
    }
  }
  const manual = isManualRefundDestination(r.destination);
  if (manual) {
    const left = await refundChannelsLeft(em, inv.id, r.id);
    const route = resolveRefundDestination(r.destination as RefundDestination, r.amountMinor, left);
    if (route.problem)
      throw withCode(
        APIError.failedPrecondition(route.problem).withDetails({
          code: "refund_destination_exceeds_paid",
        }),
        "commerce_refund_destination_exceeds_paid",
      );
  }
  await post(em, {
    kind: manual
      ? "refund_to_payout"
      : r.destination === "card"
        ? "refund_to_card"
        : "refund_to_wallet",
    memo: `Refund · ${cn.number}${manual ? " · to be paid out by the academy" : ""}`,
    entries: manual
      ? refundToPayoutEntries(split.net, split.tax, r.currency)
      : refundEntries(r.payerUserId, split.net, split.tax, r.currency, r.destination as "card"),
    ref: { invoiceId: inv.id, orderId: o?.id ?? null, refundId: r.id },
    costCentre: inv.scopePath,
    actorUserId: actorUserId(tx.actor),
    key: `refund:${r.id}`,
    at: tx.now,
  });
  // D-2: the refund reports at the rate of the day the money actually moved (its processing),
  // frozen: Stripe's rate when the card refund settled into the reporting currency, else the ECB.
  await freezeFx(tx, {
    subject: "refund",
    subjectKey: `refund:${r.id}`,
    invoiceId: inv.id,
    currency: r.currency,
    amountMinor: r.amountMinor,
    to: reportingCurrencyOf(s),
    stripe: settlement && {
      settlementCurrency: settlement.currency,
      exchangeRate: settlement.exchangeRate,
    },
  });
  if (r.destination === "wallet")
    await grantCredit(tx, {
      payerUserId: r.payerUserId,
      amountMinor: r.amountMinor,
      currency: r.currency,
      source: "refund",
      reason: `Refund ${cn.number}${o ? ` · ${o.number}` : ""}`,
      expiresOn: null,
      ledger: false,
      refundId: r.id,
    });
  r.status = "processed";
  r.processedAt = tx.now;
  r.creditNoteId = cn.id as never;
  if (manual) {
    // Booked, not paid: the academy still has to hand the money back.
    r.payoutStatus = "pending";
    await raiseFinanceAlert(em, {
      kind: "refund_payout_due",
      invoiceId: inv.id,
      payerUserId: r.payerUserId,
      amountMinor: r.amountMinor,
      currency: r.currency,
      detail: `Refund ${cn.number} is booked to be paid out by the academy (${r.destination.replace("_", " ")}). Pay it, then record the payout.`,
      dedupeKey: `refund_payout_due:${r.id}`,
    });
  }
  await em.flush();
  // Billing day 1 (R3): a refunded session pack takes back its unused credits (the rest is flagged).
  await reversePackCredits(tx, inv);
  if (o) {
    const done = (await em.find(RefundRow, { orderId: o.id as never, status: "processed" })).reduce(
      (x, y) => x + y.amountMinor,
      0,
    );
    const paid = (await invoicePayments(em, inv.id)).total;
    const target = statusAfterRefund(
      {
        status: o.status as OrderStatus,
        paidFromWallet: money(paid, o.currency),
        paidByCard: money(0, o.currency),
      },
      done,
    );
    if (target !== o.status && canTransitionOrder(o.status as OrderStatus, target))
      applyTransition(o, target, {
        at: tx.now.toISOString(),
        byUserId: actorUserId(tx.actor),
        note: cn.number,
      });
  }
  await tx.audit({
    action: "credit_note.issued",
    scopePath: inv.scopePath,
    target: { type: "invoice", id: inv.id, label: cn.number, athleteId: inv.athleteId ?? null },
    changes: [
      { field: "net", after: split.net, class: "public" },
      { field: "tax", after: split.tax, class: "public" },
      { field: "refundId", after: r.id, class: "internal" },
    ],
    dedupeKey: `credit_note.issued:${cn.id}`,
  });
  // A refund the academy pays out by hand is not "processed" for the family until it is paid.
  if (!manual)
    await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "processed") });
}

/**
 * Staff record that a cash / bank transfer / card terminal refund was handed back: who and when
 * (the actor, now), a reference; the liability is cleared against the till, bank or terminal, and
 * only now is the family told. Idempotent (a second call changes nothing).
 */
export async function markRefundPaidOut(tx: Tx, r: Refund, reference: string): Promise<void> {
  if (r.payoutStatus === "paid") return;
  if (r.payoutStatus !== "pending")
    throw coded.failedPrecondition(
      "commerce_this_refund_is_not_waiting_to_be",
      "This refund is not waiting to be paid out by the academy",
    );
  const who = actorUserId(tx.actor);
  if (!who) throw coded.failedPrecondition("commerce_payout_needs_user", "a payout needs a user");
  const ref = reference.trim();
  if (ref.length < 2 || ref.length > 120)
    throw coded.invalidArgument(
      "commerce_add_reference_for_payout_receipt_number_transfer",
      "Add a reference for the payout (receipt number, transfer id)",
    );
  const from = PAYOUT_SOURCE_ACCOUNT[r.destination as keyof typeof PAYOUT_SOURCE_ACCOUNT];
  await post(tx.em, {
    kind: "refund_paid_out",
    memo: `Refund paid out · ${ref}`,
    entries: refundPaidOutEntries(r.amountMinor, r.currency, from),
    ref: { invoiceId: r.invoiceId, orderId: r.orderId, refundId: r.id },
    actorUserId: who,
    key: `refund_paid_out:${r.id}`,
    at: tx.now,
  });
  r.payoutStatus = "paid";
  r.paidOutBy = who as never;
  r.paidOutAt = tx.now;
  r.payoutReference = ref;
  await tx.em.execute(
    `UPDATE finance_alerts SET resolved_at = now(), resolved_by = ?, resolution = 'Refund paid out'
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND dedupe_key = ? AND resolved_at IS NULL`,
    [fromPublicId("user", who), `refund_payout_due:${r.id}`],
  );
  await tx.audit({
    action: "refund.paid_out",
    scopePath:
      (await tx.em.findOne(InvoiceRow, { id: r.invoiceId as never }))?.scopePath ??
      (await tenantRoot(tx)),
    target: { type: "refund", id: r.id },
    changes: [
      { field: "amountMinor", after: r.amountMinor, class: "public" },
      { field: "destination", after: r.destination, class: "public" },
      { field: "reference", after: ref, class: "internal" },
    ],
  });
  await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "processed") });
}

export async function decideRefund(
  tx: Tx,
  r: Refund,
  approve: boolean,
  note: string | null,
): Promise<void> {
  if (refundAwaitsResolution(r as { status: "failed" }))
    return resolveFailedRefund(tx, r, approve, note);
  const decider = actorUserId(tx.actor);
  if (!decider)
    throw coded.failedPrecondition("commerce_decision_needs_user", "a decision needs a user");
  const blocker = refundDecisionBlocker(
    {
      status: r.status as "pending_approval",
      requestedByUserId: r.requestedByUserId as never,
      requestedBy: r.requestedBy as "staff",
      resolution: r.resolution ?? null,
    },
    decider,
  );
  if (blocker) throw coded.failedPrecondition("commerce_refunds_not_allowed_now", blocker);
  r.decidedByUserId = decider as never;
  r.decidedAt = tx.now;
  r.decisionNote = note;
  const { o, inv } = await targetOf(tx.em, r.orderId ?? null, r.invoiceId ?? null);
  if (inv) await syncInvoiceUnderLock(tx, inv);
  if (approve) {
    const { left } = await refundable(tx.em, o, inv, r.id);
    if (r.amountMinor > left)
      throw coded.failedPrecondition(
        "commerce_refund_cannot_exceed_what_was",
        "A refund can't exceed what was paid (less earlier refunds)",
      );
    await processRefund(tx, r, o, inv!);
  } else {
    r.status = "rejected";
    await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "rejected") });
  }
  await tx.audit({
    action: "refund.decided",
    scopePath: inv?.scopePath ?? o!.scopePath,
    target: { type: "refund", id: r.id, label: o?.number ?? inv?.number ?? null },
    changes: [{ field: "status", before: "pending_approval", after: r.status, class: "public" }],
    reason: note,
  });
}

/** A Stripe Refund object, as the webhook reads it (`refund.*`, or one listed on `charge.refunded`). */
export interface ProviderRefund {
  /** `re_…` */
  id: string;
  amountMinor: number;
  currency: string;
  paymentIntentRef: string | null;
  /** pending | requires_action | succeeded | failed | canceled */
  status: string;
  reason: string | null;
  /** Our refund id, when the refund was made by `processRefund` (metadata.refund_id). */
  refundId: string | null;
}

/**
 * Apply one Stripe refund to the ledger, idempotent on the `re_…` id: a refund made outside the
 * app (dashboard, async) is recorded as a processed `provider` refund — credit note, ledger,
 * order status, event, through `processRefund`; one Stripe failed or cancelled is reversed. Our
 * own refunds are already on the ledger and are left alone.
 */
/*
 * Postings of a payment's unapplied wallet credit (webhook.ts) and of dashboard refunds against it,
 * found by their STRUCTURED keys, never by memo wording:
 *   card_unapplied:<pi>                         the credit lot (Dr cash, Cr wallet)
 *   card_unapplied_refund:<pi>:<re>             a dashboard refund taking credit off the lots
 *   card_unapplied_refund_failed:<pi>:<re>      that refund failed at Stripe: the credit is returned (a new lot)
 * The first format of the two refund keys had no payment id (`…:<re>`); those older postings are still
 * read, tied to their payment by the `· <pi>` tail they carry in their memo.
 */
const UNAPPLIED_TXN = `t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;
const legacyKey = (prefix: string) =>
  `(t.idempotency_key LIKE '${prefix}:%' AND t.idempotency_key NOT LIKE '${prefix}:%:%' AND t.memo LIKE ?)`;

/**
 * A dashboard refund of a payment that left an unapplied wallet lot: the credit is debited first,
 * across the original lot and any lots returned after an earlier refund failed. Returns the minor
 * units taken off the credit (0 = none), "done" when the whole refund was that credit, or "spent"
 * when the family already used the credit (a finance alert is raised, nothing booked).
 */
async function takeOffUnappliedCredit(
  tx: Tx,
  inv: Invoice,
  re: ProviderRefund,
): Promise<number | "done" | "spent"> {
  const { em } = tx;
  const pi = re.paymentIntentRef!;
  const marker = `%· ${pi}`;
  const original = await em.execute<{ grant_id: string | null; amount: string }[]>(
    `SELECT t.grant_id::text AS grant_id, (-SUM(e.amount_minor) FILTER (WHERE e.account LIKE 'wallet:%'))::text AS amount
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE ${UNAPPLIED_TXN} AND t.idempotency_key = ?
      GROUP BY t.grant_id`,
    [`card_unapplied:${pi}`],
  );
  const lot = original[0];
  if (!lot?.grant_id || !Number(lot.amount)) return 0;
  const seen = await em.execute<{ n: number }[]>(
    `SELECT 1 AS n FROM ledger_transactions t
      WHERE ${UNAPPLIED_TXN} AND t.idempotency_key IN (?, ?)`,
    [`card_unapplied_refund:${pi}:${re.id}`, `card_unapplied_refund:${re.id}`],
  );
  if (seen.length) return "done"; // a redelivery of the same refund
  // What earlier refunds of this payment took off the credit, less what was returned after a failure.
  const refunded = await em.execute<{ s: string }[]>(
    `SELECT COALESCE(SUM(e.amount_minor), 0)::text AS s
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE ${UNAPPLIED_TXN} AND e.account LIKE 'wallet:%'
        AND (t.idempotency_key LIKE ? OR t.idempotency_key LIKE ? OR ${legacyKey("card_unapplied_refund")} OR ${legacyKey("card_unapplied_refund_failed")})`,
    [`card_unapplied_refund:${pi}:%`, `card_unapplied_refund_failed:${pi}:%`, marker, marker],
  );
  const coverLeft = Number(lot.amount) - Number(refunded[0]?.s ?? 0);
  if (coverLeft <= 0) return 0;
  // The credit now sits in the original lot and in any lot returned after a failed refund.
  const lotRows = await em.execute<{ grant_id: string }[]>(
    `SELECT DISTINCT t.grant_id::text AS grant_id FROM ledger_transactions t
      WHERE ${UNAPPLIED_TXN} AND t.grant_id IS NOT NULL
        AND (t.idempotency_key = ? OR t.idempotency_key LIKE ? OR ${legacyKey("card_unapplied_refund_failed")})`,
    [`card_unapplied:${pi}`, `card_unapplied_refund_failed:${pi}:%`, marker],
  );
  const ids = new Set(lotRows.map((r) => toPublicId("creditGrant", r.grant_id) as string));
  const lots = (await grantsRemaining(em, inv.payerUserId, inv.currency, tx.today)).filter((g) =>
    ids.has(g.id),
  );
  const want = Math.min(re.amountMinor, coverLeft);
  const available = lots.reduce((n, g) => n + Math.max(0, g.remainingMinor), 0);
  if (available < want) {
    await raiseFinanceAlert(em, {
      kind: "overpayment_credited",
      providerRef: pi,
      invoiceId: inv.id,
      payerUserId: inv.payerUserId,
      amountMinor: want,
      currency: inv.currency,
      detail: `A refund of ${want} (minor units) was made in Stripe for a card payment that was credited to the wallet, but that credit is already spent. Nothing was booked: settle it by hand.`,
      dedupeKey: `unapplied_refund_spent:${re.id}`,
    });
    return "spent";
  }
  const allocations: { grantId: string; amountMinor: number }[] = [];
  let need = want;
  for (const g of lots) {
    const take = Math.min(need, Math.max(0, g.remainingMinor));
    if (take > 0) allocations.push({ grantId: g.id, amountMinor: take });
    need -= take;
  }
  await post(em, {
    kind: "wallet_adjustment",
    memo: `Card payment credit refunded in Stripe · ${inv.number} · ${pi}`,
    entries: [
      { account: walletAccount(inv.payerUserId), amountMinor: want, currency: inv.currency },
      { account: "cash", amountMinor: -want, currency: inv.currency },
    ],
    ref: { invoiceId: inv.id, orderId: inv.orderId },
    allocations,
    key: `card_unapplied_refund:${pi}:${re.id}`,
    at: tx.now,
  });
  return want === re.amountMinor ? "done" : want;
}

/**
 * A dashboard refund that took credit off the wallet lots failed or was cancelled at Stripe: the money
 * is back in the academy's balance, so the credit goes back to the payer (a new lot; Dr cash, Cr
 * wallet), once. The next refund of the payment draws on that lot too (takeOffUnappliedCredit).
 * Returns whether anything was returned.
 */
async function returnUnappliedCredit(tx: Tx, re: ProviderRefund): Promise<boolean> {
  const { em } = tx;
  const pi = re.paymentIntentRef;
  if (!pi) return false;
  const orig = await em.execute<{ amount: string; invoice_id: string | null }[]>(
    `SELECT (SUM(e.amount_minor) FILTER (WHERE e.account LIKE 'wallet:%'))::text AS amount,
            t.invoice_id::text AS invoice_id
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE ${UNAPPLIED_TXN} AND t.idempotency_key IN (?, ?)
      GROUP BY t.invoice_id`,
    [`card_unapplied_refund:${pi}:${re.id}`, `card_unapplied_refund:${re.id}`],
  );
  const took = orig[0];
  if (!took || !Number(took.amount) || !took.invoice_id) return false;
  const inv = await em.findOne(InvoiceRow, {
    id: toPublicId("invoice", took.invoice_id) as never,
  });
  if (!inv) return false;
  await lockPayerWallet(em, tx.tenantID, inv.payerUserId);
  const key = `card_unapplied_refund_failed:${pi}:${re.id}`;
  const seen = await em.execute<{ n: number }[]>(
    `SELECT 1 AS n FROM ledger_transactions t
      WHERE ${UNAPPLIED_TXN} AND t.idempotency_key IN (?, ?)`,
    [key, `card_unapplied_refund_failed:${re.id}`],
  );
  if (seen.length) return false;
  const amount = Number(took.amount);
  const g = await grantCredit(tx, {
    payerUserId: inv.payerUserId,
    amountMinor: amount,
    currency: inv.currency,
    source: "refund",
    reason: `Refund of card payment credit did not go through at Stripe · ${inv.number}`,
    expiresOn: null,
    ledger: false,
  });
  await post(em, {
    kind: "wallet_adjustment",
    memo: `Card payment credit returned, refund failed at Stripe · ${inv.number} · ${pi}`,
    entries: [
      { account: "cash", amountMinor: amount, currency: inv.currency },
      { account: walletAccount(inv.payerUserId), amountMinor: -amount, currency: inv.currency },
    ],
    ref: { invoiceId: inv.id, orderId: inv.orderId, grantId: g.id },
    key,
    at: tx.now,
  });
  return true;
}

export async function applyProviderRefund(
  tx: Tx,
  re: ProviderRefund,
): Promise<"applied" | "ignored"> {
  const { em } = tx;
  const ours =
    (re.refundId ? await em.findOne(RefundRow, { id: re.refundId as never }) : null) ??
    (await em.findOne(RefundRow, { providerRef: re.id }));
  if (re.status === "failed" || re.status === "canceled") {
    // The wallet-credit part of the refund (if any) goes back to the payer; the invoice part ours.
    const returned = await returnUnappliedCredit(tx, re);
    if (ours) return failRefund(tx, ours);
    return returned ? "applied" : "ignored";
  }
  if (re.status !== "succeeded" && re.status !== "pending") return "ignored";
  if (ours) return "ignored";
  // Ours by its metadata but not committed yet (Stripe can call before processRefund's
  // transaction commits): fail the delivery so Stripe retries, never record it twice.
  if (re.refundId) throw APIError.unavailable("refund not recorded yet");
  if (!re.paymentIntentRef) return "ignored";
  const pi = await em.findOne(PaymentIntentRow, { providerRef: re.paymentIntentRef });
  const inv = pi ? await em.findOne(InvoiceRow, { id: pi.invoiceId as never }) : null;
  if (!inv || inv.currency !== re.currency.toUpperCase()) return "ignored";
  const o = inv.orderId ? await em.findOne(OrderRow, { id: inv.orderId as never }) : null;
  // Wallet before invoice (the order every spender uses), then one refund at a time per invoice.
  await lockPayerWallet(em, tx.tenantID, inv.payerUserId);
  await syncInvoiceUnderLock(tx, inv);
  // Card money that was credited to the wallet because the invoice could not take it (webhook.ts) is
  // refunded in the dashboard: take it off that lot first (Dr wallet, Cr cash). It is not a refund of
  // the invoice, so no credit note and no revenue reversal; only what is left over is.
  const unapplied = await takeOffUnappliedCredit(tx, inv, re);
  if (unapplied === "done") return "applied";
  if (unapplied === "spent") return "ignored";
  re = { ...re, amountMinor: re.amountMinor - unapplied };
  const { left } = await refundable(em, o, inv);
  if (checkRefundAmount(re.amountMinor, left)) {
    // shortcut: Stripe refunded more than our ledger says is refundable — left for a human to
    // reconcile (logged, no posting) rather than guessed; add a reconciliation queue if it occurs.
    warn("stripe refund exceeds refundable", { invoiceId: inv.id, refundRef: re.id });
    return "ignored";
  }
  const r = em.create(RefundRow, {
    id: newPublicId("refund"),
    tenantId: tx.tenantID as never,
    orderId: (o?.id ?? null) as never,
    invoiceId: inv.id as never,
    returnId: null,
    payerUserId: inv.payerUserId as never,
    amountMinor: re.amountMinor,
    currency: inv.currency,
    destination: "card",
    reason: "other",
    note: `Refunded in Stripe${re.reason ? ` (${re.reason.replace(/_/g, " ")})` : ""}`,
    status: "pending_approval",
    requestedByUserId: null,
    requestedBy: "provider",
    requestedAt: tx.now,
    decidedByUserId: null,
    decidedAt: null,
    decisionNote: null,
    processedAt: null,
    creditNoteId: null,
    providerRef: null,
  });
  await em.flush();
  await processRefund(tx, r, o, inv, re.id);
  await tx.audit({
    action: "refund.recorded",
    scopePath: inv.scopePath,
    target: {
      type: "refund",
      id: r.id,
      label: o?.number ?? inv.number,
      parent: { type: "invoice", id: inv.id },
    },
    changes: [
      { field: "amountMinor", after: r.amountMinor, class: "public" },
      { field: "providerRef", after: re.id, class: "internal" },
    ],
    dedupeKey: `refund.recorded:${re.id}`,
  });
  return "applied";
}

/**
 * Stripe could not return a processed card refund (S.77). In the webhook's one transaction:
 * reverse the ledger posting, issue a debit note reversing the credit note (own number, same net /
 * tax, Phase 1 QR for a KSA issuer), put the order back where it was before the refund and reopen
 * a kit return, mark the refund `failed` and emit `failed` — the approvals inbox shows it to staff
 * and the payer gets a `refund_failed` notice. Idempotent: a redelivery finds it failed already.
 */
async function failRefund(tx: Tx, r: Refund): Promise<"applied" | "ignored"> {
  if (r.status !== "processed" || r.destination !== "card") return "ignored";
  const { em } = tx;
  const cn = r.creditNoteId
    ? await em.findOne(CreditNoteRow, { id: r.creditNoteId as never })
    : null;
  const inv = cn ? await em.findOne(InvoiceRow, { id: cn.invoiceId as never }) : null;
  if (!cn || !inv) return "ignored";
  // Stripe gave no money back, so it took none of Academorix's fee back either: re-book it.
  const feeBack = await em.execute<{ s: string | null }[]>(
    `SELECT SUM(e.amount_minor)::text AS s FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.txn_id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND t.idempotency_key = ? AND e.account = 'platform_fees'`,
    [`platform_fee_refund:${r.id}`],
  );
  const feeBackMinor = -Number(feeBack[0]?.s ?? 0);
  if (feeBackMinor > 0)
    await post(em, {
      kind: "platform_fee",
      memo: `Academorix Pay fee · refund failed · ${cn.number}`,
      entries: platformFeeEntries(feeBackMinor, r.currency),
      ref: { invoiceId: inv.id, refundId: r.id },
      key: `platform_fee_refund_failed:${r.id}`,
      at: tx.now,
    });
  // The reversal keeps the refund's kind so every derived refunded figure nets back to zero.
  await post(em, {
    kind: "refund_to_card",
    memo: `Refund failed · ${cn.number}`,
    entries: refundEntries(r.payerUserId, cn.netMinor, cn.taxMinor, r.currency, "card").map(
      (e) => ({ ...e, amountMinor: -e.amountMinor }),
    ),
    ref: { invoiceId: inv.id, orderId: r.orderId ?? null, refundId: r.id },
    costCentre: inv.scopePath,
    actorUserId: null,
    key: `refund_failed:${r.id}`,
    at: tx.now,
  });
  const dn = em.create(DebitNoteRow, {
    id: newPublicId("debitNote"),
    tenantId: tx.tenantID as never,
    number: await nextNumber(em, "debit_note", "DN"),
    invoiceId: inv.id as never,
    refundId: r.id as never,
    creditNoteId: cn.id as never,
    issuedOn: tx.today,
    reason: `Card refund failed · reverses ${cn.number}`,
    netMinor: cn.netMinor,
    taxMinor: cn.taxMinor,
    totalMinor: cn.totalMinor,
    currency: cn.currency,
    issuerEntityId: (cn.issuerEntityId ?? null) as never,
    qr: debitNoteQr(inv.zatca, tx.now, cn.totalMinor, cn.taxMinor),
  });
  r.status = "failed";
  r.debitNoteId = dn.id as never;
  await em.flush();
  const reverted = await revertAfterFailedRefund(tx, r, inv, dn.number);
  await tx.audit({
    action: "refund.failed",
    scopePath: inv.scopePath,
    target: { type: "refund", id: r.id, label: cn.number, parent: { type: "invoice", id: inv.id } },
    changes: [
      { field: "status", before: "processed", after: "failed", class: "public" },
      { field: "debitNote", after: dn.number, class: "public" },
      ...(reverted.order
        ? [
            {
              field: "orderStatus",
              before: reverted.order.from,
              after: reverted.order.to,
              class: "public" as const,
            },
          ]
        : []),
      ...(reverted.returnReopened
        ? [
            {
              field: "returnStatus",
              before: "refunded",
              after: "received",
              class: "public" as const,
            },
          ]
        : []),
    ],
    dedupeKey: `refund.failed:${r.id}`,
  });
  await tx.audit({
    action: "debit_note.issued",
    scopePath: inv.scopePath,
    target: { type: "invoice", id: inv.id, label: dn.number, athleteId: inv.athleteId ?? null },
    changes: [
      { field: "net", after: dn.netMinor, class: "public" },
      { field: "tax", after: dn.taxMinor, class: "public" },
      { field: "creditNote", after: cn.number, class: "public" },
    ],
    dedupeKey: `debit_note.issued:${dn.id}`,
  });
  await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "failed") });
  return "applied";
}

/** ZATCA Phase 1 QR (tags 1–5) when the invoice was issued by a KSA entity; null otherwise. */
function debitNoteQr(
  zatca: Record<string, unknown> | null | undefined,
  at: Date,
  totalMinor: number,
  taxMinor: number,
): string | null {
  const seller = (zatca as { seller?: { name?: string; vatNumber?: string | null } } | null)
    ?.seller;
  if (!seller?.name || !seller.vatNumber) return null;
  return buildZatcaQr({
    sellerName: seller.name,
    vatNumber: seller.vatNumber,
    timestamp: at.toISOString(),
    total: zatcaAmount(totalMinor),
    vatTotal: zatcaAmount(taxMinor),
  });
}

/** Order back to its pre-refund status (or what the refunds still standing make it); return reopened. */
async function revertAfterFailedRefund(tx: Tx, r: Refund, inv: Invoice, dnNumber: string) {
  const { em } = tx;
  const out: { order: { from: string; to: string } | null; returnReopened: boolean } = {
    order: null,
    returnReopened: false,
  };
  const o = r.orderId ? await em.findOne(OrderRow, { id: r.orderId as never }) : null;
  if (o) {
    const still = (
      await em.find(RefundRow, { orderId: o.id as never, status: "processed" })
    ).reduce((x, y) => x + y.amountMinor, 0);
    const paid = (await invoicePayments(em, inv.id)).total;
    const to = statusAfterRefundFailed(
      {
        status: o.status as OrderStatus,
        history: o.history as never,
        paidFromWallet: money(paid, o.currency),
        paidByCard: money(0, o.currency),
      },
      still,
    );
    if (to !== o.status) {
      out.order = { from: o.status, to };
      // A reversal, not a forward transition: it is recorded in the history like any other change.
      o.status = to;
      o.history = [
        ...o.history,
        {
          status: to,
          at: tx.now.toISOString(),
          byUserId: null,
          note: `Refund failed · ${dnNumber}`,
        },
      ];
      o.updatedAt = tx.now;
    }
  }
  const ret = r.returnId ? await em.findOne(ReturnRow, { id: r.returnId as never }) : null;
  if (ret && ret.status === "refunded" && ret.refundId === r.id) {
    ret.status = "received";
    ret.refundId = null;
    ret.history = [
      ...ret.history,
      {
        status: "received",
        at: tx.now.toISOString(),
        byUserId: null,
        note: `Card refund failed · ${dnNumber} — refund it again`,
      },
    ];
    out.returnReopened = true;
  }
  await em.flush();
  return out;
}

/**
 * Staff resolve a failed card refund (from the approvals inbox or the refunds page): `approve`
 * credits the same amount to the family's wallet as a new refund (processed now, its own credit
 * note); otherwise it is closed as settled outside the app. Once only.
 */
async function resolveFailedRefund(
  tx: Tx,
  r: Refund,
  approve: boolean,
  note: string | null,
): Promise<void> {
  const decider = actorUserId(tx.actor);
  if (!decider)
    throw coded.failedPrecondition("commerce_decision_needs_user", "a decision needs a user");
  if (!approve && !note?.trim())
    throw coded.invalidArgument(
      "commerce_say_how_failed_refund_was_settled",
      "Say how the failed refund was settled",
    );
  const { o, inv } = await targetOf(tx.em, r.orderId ?? null, r.invoiceId ?? null);
  r.resolution = approve ? "reissued_to_wallet" : "closed";
  r.decisionNote = note;
  if (approve) {
    const s = await loadSettings(tx.em);
    const again = await createRefund(tx, s, {
      orderId: o?.id ?? null,
      invoiceId: o ? null : (inv?.id ?? null),
      amountMinor: r.amountMinor,
      destination: "wallet",
      reason: r.reason,
      note: `Card refund failed — credited to the wallet instead`,
      requestedBy: "staff",
      preApproved: true,
    });
    r.reissuedRefundId = again.id as never;
  }
  await tx.em.flush();
  await tx.audit({
    action: "refund.resolved",
    scopePath: inv?.scopePath ?? o!.scopePath,
    target: { type: "refund", id: r.id, label: o?.number ?? inv?.number ?? null },
    changes: [
      { field: "resolution", after: r.resolution, class: "public" },
      ...(r.reissuedRefundId
        ? [{ field: "reissuedRefundId", after: r.reissuedRefundId, class: "internal" as const }]
        : []),
    ],
    reason: note,
  });
  await tx.emit({ topic: "refund-changed", message: await refundEvent(tx, r, "resolved") });
}

export type { CreditNoteWire };
