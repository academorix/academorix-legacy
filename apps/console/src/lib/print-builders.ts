import type { AdminInvoiceRow, VerifyPickupResult, VisitorView } from "@academorix/api";

import type {
  BadgeDoc,
  InvoiceDoc,
  ManualMethod,
  PickupSlipDoc,
  PrintMoney,
  ReceiptDoc,
} from "./print-job.ts";

/*
 * From what the console already holds to what is printed (backlog 3D.8). Pure: the print
 * dialog is the only side effect and it lives in `printDocument`. Each builder drops what must
 * never reach paper — a pickup code, a photo, medical detail — by never copying it.
 */

const sub = (a: PrintMoney, b: PrintMoney): PrintMoney => ({
  amountMinor: a.amountMinor - b.amountMinor,
  currency: a.currency,
});

/** What has been paid on an invoice so far (total − still due; never negative). */
export function amountReceived(inv: Pick<AdminInvoiceRow, "total" | "amountDue">): PrintMoney {
  const paid = sub(inv.total, inv.amountDue);
  return { ...paid, amountMinor: Math.max(0, paid.amountMinor) };
}

/** A receipt exists once something was received; a void invoice has none. */
export function canPrintReceipt(
  inv: Pick<AdminInvoiceRow, "total" | "amountDue" | "status">,
): boolean {
  return inv.status !== "void" && amountReceived(inv).amountMinor > 0;
}

/**
 * The receipt for an invoice. Right after recording a payment pass what was just received
 * (`received`, `method`, `reference`); from the list it acknowledges everything received so far.
 */
export function receiptDoc(
  inv: AdminInvoiceRow,
  just?: { received: PrintMoney; method: ManualMethod; reference: string; paidOn?: string },
): ReceiptDoc {
  return {
    kind: "receipt",
    invoiceNumber: inv.number,
    paidOn: just?.paidOn ?? inv.paidOn,
    payer: inv.payerName,
    athlete: inv.athleteName,
    received: just?.received ?? amountReceived(inv),
    total: inv.total,
    balance: inv.amountDue,
    method: just?.method ?? null,
    reference: just?.reference.trim() ? just.reference.trim() : null,
  };
}

/** The invoice as printed; `statusLabel` is the console's own word for its status. */
export function invoiceDoc(inv: AdminInvoiceRow, statusLabel: string): InvoiceDoc {
  return {
    kind: "invoice",
    number: inv.number,
    status: statusLabel,
    issuedOn: inv.issuedOn,
    dueOn: inv.dueOn,
    payer: inv.payerName,
    athlete: inv.athleteName,
    lines: inv.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      total: l.total,
    })),
    discount: inv.discount,
    tax: inv.tax,
    total: inv.total,
    amountDue: inv.amountDue,
    paidOn: inv.paidOn,
  };
}

/** A visitor's badge, for someone who is on site (a signed-out or redacted visitor has none). */
export function canPrintBadge(v: Pick<VisitorView, "outAt" | "redactedAt">): boolean {
  return !v.outAt && !v.redactedAt;
}

export function badgeDoc(v: VisitorView, purposeLabel: string): BadgeDoc {
  return {
    kind: "badge",
    name: v.name,
    company: v.company,
    purpose: purposeLabel,
    host: v.hostName,
    area: v.area,
    badge: v.badge,
    inAt: v.inAt,
    escortRequired: v.nearMinors,
    escortName: v.escortName,
  };
}

/** The slip for a released pickup; a blocked one, or one without a verified record, has none. */
export function pickupSlipDoc(
  r: VerifyPickupResult,
  session: string | null,
  relationshipLabel: string | null,
): PickupSlipDoc | null {
  if (r.outcome !== "released" || !r.pickupEvent || !r.athleteName) return null;
  return {
    kind: "pickup",
    athlete: r.athleteName,
    collector: r.collector?.name ?? r.pickupEvent.collectorName,
    relationship: relationshipLabel,
    session: session ?? r.pickupEvent.eventTitle,
    at: r.pickupEvent.at,
    verifiedBy: r.pickupEvent.verifiedByName,
  };
}
