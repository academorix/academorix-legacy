import {
  checkRefundAmount,
  creditNoteSplit,
  refundDecisionBlocker,
  refundEntries,
  refundNeedsApproval,
  refundableMinor,
  statusAfterRefund,
  canTransitionOrder,
  type OrderStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import log from "encore.dev/log";

import { applyTransition, money, zatcaFor } from "./billing";
import {
  CreditNoteRow,
  InvoiceRow,
  OrderRow,
  PaymentIntentRow,
  RefundRow,
  type Invoice,
  type Order,
  type Refund,
} from "./entities";
import { resolveIssuer } from "./issuer";
import { invoicePayments, post } from "./ledger";
import { actorUserId, type Tx } from "./op";
import { loadSettings, nextNumber, type Settings } from "./settings";
import { paymentProvider } from "./stripe";
import { grantCredit } from "./wallet";
import type { CreditNoteWire, RefundViewWire, RefundWire } from "./wire";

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
  if (orderId && !o) throw APIError.notFound("order not found");
  const invId = o?.invoiceId ?? invoiceId;
  const inv = invId ? await em.findOne(InvoiceRow, { id: invId as never }) : null;
  if (!o && !inv) throw APIError.invalidArgument("Choose an order or an invoice to refund");
  return { o, inv };
}

/** Paid on the order's invoice (or the invoice), and what is still refundable. */
export async function refundable(
  em: EntityManager,
  o: Order | null,
  inv: Invoice | null,
  exceptId?: string,
) {
  const paid = inv ? (await invoicePayments(em, inv.id)).total : 0;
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
        },
        viewerUserId,
      )
    : "sign in";
  return {
    ...refundWire(r),
    creditNote: cn
      ? {
          id: cn.id,
          number: cn.number,
          invoiceId: cn.invoiceId,
          invoiceNumber: inv?.number ?? "",
          refundId: cn.refundId,
          issuedOn: cn.issuedOn,
          reason: cn.reason,
          net: money(cn.netMinor, cn.currency),
          tax: money(cn.taxMinor, cn.currency),
          total: money(cn.totalMinor, cn.currency),
          issuerEntityId: cn.issuerEntityId ?? null,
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
  destination: "card" | "wallet";
  reason: string;
  note: string;
  requestedBy: "family" | "staff";
  returnId?: string | null;
  /** A received return was approved already — no second approval. */
  preApproved?: boolean;
}

export async function createRefund(
  tx: Tx,
  settings: Settings,
  input: CreateRefundInput,
): Promise<Refund> {
  const { em } = tx;
  const { o, inv } = await targetOf(em, input.orderId, input.invoiceId);
  if (input.note.length > 500) throw APIError.invalidArgument("Keep the note under 500 characters");
  const { left } = await refundable(em, o, inv);
  const problem = checkRefundAmount(input.amountMinor, left);
  if (problem) throw APIError.failedPrecondition(problem);
  const requester = actorUserId(tx.actor);
  if (!requester) throw APIError.failedPrecondition("a refund needs a requesting user");
  const r = em.create(RefundRow, {
    id: newPublicId("refund"),
    tenantId: tx.tenantID as never,
    orderId: (o?.id ?? null) as never,
    invoiceId: (inv?.id ?? null) as never,
    returnId: (input.returnId ?? null) as never,
    payerUserId: (o?.payerUserId ?? inv!.payerUserId) as never,
    amountMinor: input.amountMinor,
    currency: o?.currency ?? inv!.currency,
    destination: input.destination,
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
    !input.preApproved &&
    refundNeedsApproval(
      input.amountMinor,
      input.requestedBy,
      settings.refundApprovalThreshold.amountMinor,
    );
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
    ],
    reason: input.note || null,
  });
  if (!needsApproval) {
    r.decidedByUserId = requester as never;
    r.decidedAt = tx.now;
    await processRefund(tx, r, o, inv!);
  } else await tx.emit({ topic: "refund-changed", message: refundEvent(tx, r, "requested") });
  return r;
}

export function refundEvent(
  tx: Pick<Tx, "tenantID" | "now">,
  r: Refund,
  kind: "requested" | "processed" | "rejected" | "failed",
) {
  return {
    version: 1 as const,
    dedupeKey: `refund-${kind}:${r.id}`,
    tenantId: tx.tenantID,
    kind,
    refundId: r.id,
    orderId: r.orderId ?? null,
    invoiceId: r.invoiceId ?? null,
    payerUserId: r.payerUserId,
    amount: money(r.amountMinor, r.currency),
    destination: r.destination as "card" | "wallet",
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
  const split = creditNoteSplit({
    refundGross: r.amountMinor,
    invoiceNet: inv.subtotalMinor - inv.discountMinor,
    invoiceTax: inv.taxMinor,
    alreadyCreditedNet: credited.reduce((x, c) => x + c.netMinor, 0),
    alreadyCreditedTax: credited.reduce((x, c) => x + c.taxMinor, 0),
  });
  const cn = em.create(CreditNoteRow, {
    id: newPublicId("creditNote"),
    tenantId: tx.tenantID as never,
    number: await nextNumber(em, "credit_note", s.numbering.creditNotePrefix),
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
      )) as never;
  }
  if (r.destination === "card" && providerRef) r.providerRef = providerRef;
  else if (r.destination === "card") {
    const pi = await em.findOne(
      PaymentIntentRow,
      { invoiceId: inv.id as never, status: "succeeded" },
      { orderBy: { createdAt: "desc" } },
    );
    if (pi) {
      const re = await paymentProvider().refund({
        paymentIntentRef: pi.providerRef,
        amountMinor: r.amountMinor,
        // A destination charge is refunded out of the academy's connected account, not ours.
        reverseTransfer: !!pi.destinationRef,
        metadata: { tenant_id: tx.tenantID, refund_id: r.id, invoice_id: inv.id },
        idempotencyKey: `${tx.tenantID}:refund:${r.id}`,
      });
      r.providerRef = re.id;
      await em.execute(
        `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at) VALUES (?, ?, 'refund', now())
         ON CONFLICT DO NOTHING`,
        [re.id, fromPublicId("tenant", tx.tenantID)],
      );
    }
  }
  await post(em, {
    kind: r.destination === "card" ? "refund_to_card" : "refund_to_wallet",
    memo: `Refund · ${cn.number}`,
    entries: refundEntries(
      r.payerUserId,
      split.net,
      split.tax,
      r.currency,
      r.destination as "card",
    ),
    ref: { invoiceId: inv.id, orderId: o?.id ?? null, refundId: r.id },
    costCentre: inv.scopePath,
    actorUserId: actorUserId(tx.actor),
    key: `refund:${r.id}`,
    at: tx.now,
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
  await em.flush();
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
  await tx.emit({ topic: "refund-changed", message: refundEvent(tx, r, "processed") });
}

export async function decideRefund(
  tx: Tx,
  r: Refund,
  approve: boolean,
  note: string | null,
): Promise<void> {
  const decider = actorUserId(tx.actor);
  if (!decider) throw APIError.failedPrecondition("a decision needs a user");
  const blocker = refundDecisionBlocker(
    {
      status: r.status as "pending_approval",
      requestedByUserId: r.requestedByUserId as never,
      requestedBy: r.requestedBy as "staff",
    },
    decider,
  );
  if (blocker) throw APIError.failedPrecondition(blocker);
  r.decidedByUserId = decider as never;
  r.decidedAt = tx.now;
  r.decisionNote = note;
  const { o, inv } = await targetOf(tx.em, r.orderId ?? null, r.invoiceId ?? null);
  if (approve) {
    const { left } = await refundable(tx.em, o, inv, r.id);
    if (r.amountMinor > left)
      throw APIError.failedPrecondition(
        "A refund can't exceed what was paid (less earlier refunds)",
      );
    await processRefund(tx, r, o, inv!);
  } else {
    r.status = "rejected";
    await tx.emit({ topic: "refund-changed", message: refundEvent(tx, r, "rejected") });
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
export async function applyProviderRefund(
  tx: Tx,
  re: ProviderRefund,
): Promise<"applied" | "ignored"> {
  const { em } = tx;
  const ours =
    (re.refundId ? await em.findOne(RefundRow, { id: re.refundId as never }) : null) ??
    (await em.findOne(RefundRow, { providerRef: re.id }));
  if (re.status === "failed" || re.status === "canceled")
    return ours ? failRefund(tx, ours) : "ignored";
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
  const { left } = await refundable(em, o, inv);
  if (checkRefundAmount(re.amountMinor, left)) {
    // shortcut: Stripe refunded more than our ledger says is refundable — left for a human to
    // reconcile (logged, no posting) rather than guessed; add a reconciliation queue if it occurs.
    log.warn("stripe refund exceeds refundable", { invoiceId: inv.id, refundRef: re.id });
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

/** Stripe could not return a processed card refund: reverse its posting, mark it `failed`. */
async function failRefund(tx: Tx, r: Refund): Promise<"applied" | "ignored"> {
  if (r.status !== "processed" || r.destination !== "card") return "ignored";
  const { em } = tx;
  const cn = r.creditNoteId
    ? await em.findOne(CreditNoteRow, { id: r.creditNoteId as never })
    : null;
  const inv = cn ? await em.findOne(InvoiceRow, { id: cn.invoiceId as never }) : null;
  if (!cn || !inv) return "ignored";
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
  r.status = "failed";
  await em.flush();
  await tx.audit({
    action: "refund.failed",
    scopePath: inv.scopePath,
    target: { type: "refund", id: r.id, label: cn.number, parent: { type: "invoice", id: inv.id } },
    changes: [{ field: "status", before: "processed", after: "failed", class: "public" }],
    dedupeKey: `refund.failed:${r.id}`,
  });
  await tx.emit({ topic: "refund-changed", message: refundEvent(tx, r, "failed") });
  return "applied";
}

export type { CreditNoteWire };
