import { Topic } from "encore.dev/pubsub";

/*
 * commerce's domain events (v1). Staged in the write's transaction (outbox.ts) and published
 * after commit — at-least-once, so every subscriber dedupes on `dedupeKey`. Subscribers import
 * only these Topics (notifications turns them into NotificationIntents).
 */

export interface MoneyV1 {
  amountMinor: number;
  currency: string;
}

export interface InvoiceChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "issued" | "paid" | "payment_failed" | "reminder" | "overdue" | "voided";
  invoiceId: string;
  number: string;
  payerUserId: string;
  athleteId: string | null;
  scopePath: string;
  total: MoneyV1;
  amountDue: MoneyV1;
  dueOn: string;
  /** Dunning: days relative to the due date (reminder / overdue); 0 otherwise. */
  dayOffset: number;
  occurredAt: string;
}

export interface RefundChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "requested" | "processed" | "rejected";
  refundId: string;
  orderId: string | null;
  invoiceId: string | null;
  payerUserId: string;
  amount: MoneyV1;
  destination: "card" | "wallet";
  occurredAt: string;
}

export interface WalletCreditedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  grantId: string;
  payerUserId: string;
  amount: MoneyV1;
  source: string;
  reason: string;
  expiresOn: string | null;
  occurredAt: string;
}

export const invoiceChanged = new Topic<InvoiceChangedV1>("invoice-changed", {
  deliveryGuarantee: "at-least-once",
});

export const refundChanged = new Topic<RefundChangedV1>("refund-changed", {
  deliveryGuarantee: "at-least-once",
});

export const walletCredited = new Topic<WalletCreditedV1>("wallet-credited", {
  deliveryGuarantee: "at-least-once",
});
