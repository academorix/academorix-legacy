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

/**
 * The conversion into the academy's reporting currency frozen when the movement was written
 * (rows 2.48 / 2.73, decision D-2): never recomputed. Absent / null on events from before it,
 * or when no rate existed then — subscribers keep that money in its own currency, listed apart.
 */
export interface ReportingFxV1 {
  currency: string;
  /** Reporting major units per 1 major unit of the document's currency. */
  rate: number;
  source: string;
  fetchedAt: string;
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
  /** A reminder before the first autopay charge: the day the saved card is charged (spec 057 G8). */
  autopayOn?: string;
  /** `total` and `amountDue` in the reporting currency at the rates frozen per movement. */
  reporting?: (ReportingFxV1 & { totalMinor: number; amountDueMinor: number }) | null;
  occurredAt: string;
}

export interface RefundChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  /**
   * `failed`: Stripe could not return a processed card refund; the ledger posting is reversed, the
   * order / return reverted and a debit note issued. `resolved`: staff settled a failed refund
   * (credited the wallet instead — a new refund — or closed it); the refund itself stays failed.
   */
  kind: "requested" | "processed" | "rejected" | "failed" | "resolved";
  refundId: string;
  orderId: string | null;
  invoiceId: string | null;
  payerUserId: string;
  amount: MoneyV1;
  destination: "card" | "wallet";
  /** `amount` in the reporting currency at the refund's frozen rate. */
  reporting?: (ReportingFxV1 & { amountMinor: number }) | null;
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

/**
 * Spec 058 E.18 — a lot of session units with units left is 7 or 1 days from its last day
 * (`expiresOn`, inclusive). Ids and counts only; notifications tells the payer.
 */
export interface SessionUnitsExpiringV1 {
  version: 1;
  /** `session-units-expiring:<grantId>:<daysLeft>` — one notice per lot and threshold. */
  dedupeKey: string;
  tenantId: string;
  grantId: string;
  athleteId: string;
  payerUserId: string;
  units: number;
  expiresOn: string;
  daysLeft: number;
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

export const sessionUnitsExpiring = new Topic<SessionUnitsExpiringV1>("session-units-expiring", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `commerce.invoice-issued-for-registration` v1 — the first invoice of a membership that
 * `people.athlete-registered` asked for. People subscribes and shows the pay link on the offer
 * (`source: offer`) or the registration's result (`source: registration`). Ids + the pay path
 * only; the family opens `/pay/:invoiceId` in the app.
 */
export interface InvoiceIssuedForRegistrationV1 {
  version: 1;
  /** `registration-invoice:<athlete-registered dedupeKey>`. */
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  source: "create" | "import" | "registration" | "offer";
  /** The offer / registration id people sent on `athlete-registered`. */
  sourceId: string | null;
  membershipId: string;
  invoiceId: string;
  number: string;
  status: string;
  amountDue: MoneyV1;
  dueOn: string;
  /** The app route that pays it. */
  payPath: string;
  occurredAt: string;
}

export const invoiceIssuedForRegistration = new Topic<InvoiceIssuedForRegistrationV1>(
  "invoice-issued-for-registration",
  { deliveryGuarantee: "at-least-once" },
);

/**
 * Spec 058 E.29 — one session-units notice for the payer: booking confirmed / cancelled /
 * changed, low units, allowance renewed, extra-session approval and charge receipt. Flat (only the
 * fields of `kind` are set; see `EntitlementNotice` in the domain). Ids, counts and amounts only;
 * notifications renders the copy in the recipient's language. Staged through the outbox.
 */
export interface EntitlementNoticeV1 {
  version: 1;
  /** `<kind>:<fact key>` — one notice per fact. */
  dedupeKey: string;
  tenantId: string;
  kind:
    | "booking_confirmed"
    | "booking_cancelled"
    | "booking_changed"
    | "units_low"
    | "allowance_renewed"
    | "extra_approval"
    | "extra_receipt";
  recipientUserId: string;
  athleteId: string;
  bookingId: string | null;
  sessionId: string | null;
  grantId: string | null;
  extraId: string | null;
  invoiceId: string | null;
  source: "allowance" | "credits" | "payg" | null;
  outcome: "released" | "forfeited" | null;
  units: number | null;
  available: number | null;
  amountMinor: number | null;
  currency: string | null;
  cancelDeadline: string | null;
  cycleEnd: string | null;
  makeUp: boolean | null;
  occurredAt: string;
}

export const entitlementNotice = new Topic<EntitlementNoticeV1>("entitlement-notice", {
  deliveryGuarantee: "at-least-once",
});

/**
 * Spec 058 E.28 — an extra session changed status. Front desk keeps its approvals inbox from it
 * (a `pending_review` extra is a row there; any other status closes it). Ids, status and the
 * amount only; no names.
 */
export interface ExtraSessionChangedV1 {
  version: 1;
  /** `extra-session:<extraId>:<status>`. */
  dedupeKey: string;
  tenantId: string;
  extraId: string;
  athleteId: string;
  sessionId: string;
  attendedOn: string;
  status:
    | "pending_authorization"
    | "pending_review"
    | "invoiced"
    | "charged"
    | "waived"
    | "blocked"
    | "voided";
  flag: "policy_breach" | "no_payer" | "no_price" | "corrected" | null;
  amount: MoneyV1 | null;
  occurredAt: string;
}

export const extraSessionChanged = new Topic<ExtraSessionChangedV1>("extra-session-changed", {
  deliveryGuarantee: "at-least-once",
});
