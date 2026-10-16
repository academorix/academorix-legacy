import { evidenceId } from "@academorix/domain";
import { money } from "./billing";
import type { CaseE, DisputeE, PaymentPlanE, Product, ReturnE } from "./entities";
import type { CaseWire, DisputeWire, PaymentPlanWire, ProductWire, ReturnWire } from "./wire";

/** Row → wire mappers for the records whose shape is 1:1 with the domain contract. */

export function caseWire(c: CaseE, staff: boolean): CaseWire {
  return {
    id: c.id,
    number: c.number,
    payerUserId: c.payerUserId,
    athleteId: c.athleteId ?? null,
    orderId: c.orderId ?? null,
    category: c.category,
    priority: c.priority,
    subject: c.subject,
    description: c.description,
    status: c.status,
    openedAt: c.openedAt.toISOString(),
    slaDueAt: c.slaDueAt.toISOString(),
    assigneeUserId: c.assigneeUserId ?? null,
    // Internal notes never reach the family.
    notes: c.notes.filter((n) => staff || !n.internal).map((n) => ({ ...n })),
    outcome: c.outcome ? { ...c.outcome } : null,
    resolvedAt: c.resolvedAt?.toISOString() ?? null,
  };
}

export function returnWire(r: ReturnE): ReturnWire {
  return {
    id: r.id,
    orderId: r.orderId,
    lineId: r.lineId,
    payerUserId: r.payerUserId,
    itemName: r.itemName,
    quantity: r.quantity,
    reason: r.reason,
    resolution: r.resolution,
    exchangeVariant: r.exchangeVariant ?? null,
    note: r.note,
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    windowEndsOn: r.windowEndsOn,
    history: r.history.map((h) => ({ ...h })),
    refundId: r.refundId ?? null,
  };
}

export function disputeWire(d: DisputeE): DisputeWire {
  return {
    id: d.id,
    providerRef: d.providerRef,
    orderId: d.orderId ?? null,
    invoiceId: d.invoiceId ?? null,
    payerUserId: d.payerUserId,
    amount: money(d.amountMinor, d.currency),
    reason: d.reason,
    status: d.status,
    openedAt: d.openedAt.toISOString(),
    evidenceDueBy: d.evidenceDueBy.toISOString(),
    evidence: d.evidence.map((e, i) => ({
      id: evidenceId(e, i),
      kind: e.kind,
      name: e.name,
      addedAt: e.addedAt,
      addedByUserId: e.addedByUserId,
      fileId: e.fileId ?? null,
      mime: e.mime ?? null,
      sizeBytes: e.sizeBytes ?? null,
      text: e.text ?? null,
    })),
    submittedAt: d.submittedAt?.toISOString() ?? null,
    closedAt: d.closedAt?.toISOString() ?? null,
  };
}

export function planWire(p: PaymentPlanE): PaymentPlanWire {
  return {
    id: p.id,
    payerUserId: p.payerUserId,
    invoiceId: p.invoiceId ?? null,
    orderId: p.orderId ?? null,
    description: p.description,
    total: money(p.totalMinor, p.currency),
    instalments: p.instalments.map((i) => ({ ...i, amount: { ...i.amount } })),
    autopay: p.autopay,
    paymentMethodId: p.paymentMethodId ?? null,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
  };
}

export function productWire(p: Product): ProductWire {
  return {
    id: p.id,
    kind: p.kind,
    name: p.name,
    description: p.description,
    price: money(p.priceMinor, p.currency),
    returnWindowDays: p.returnWindowDays ?? null,
    variants: [...p.variants],
    sessions: p.sessions ?? null,
    validityDays: p.validityDays ?? null,
    active: p.active,
  };
}
