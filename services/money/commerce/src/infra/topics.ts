import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "../../../../lib/queued-jobs";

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
  kind:
    | "issued"
    | "paid"
    /** A payment that left something due (a part payment): `paid` is what came in, `amountDue` what is left. */
    | "payment_received"
    | "payment_failed"
    | "reminder"
    | "overdue"
    | "voided";
  /**
   * `payment_received` and `paid`: the amount this payment brought in (integer minor units), so a
   * subscriber books it from the event itself and not from the drop between two events, which
   * breaks when the events arrive out of order.
   */
  paid?: MoneyV1;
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
  /**
   * Additive (billing day 1, item 10): a reminder's "Pay by" date — the due date plus the academy's
   * renewal grace (`commerce.dunning.graceDays`), the day an unpaid membership is suspended.
   */
  payBy?: string;
  /** `total` and `amountDue` in the reporting currency at the rates frozen per movement. */
  reporting?:
    | (ReportingFxV1 & {
        totalMinor: number;
        amountDueMinor: number;
        /** With `paid`: that payment's own frozen amount in the reporting currency. */
        paidMinor?: number;
      })
    | null;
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
  /** The credit note's number (CN-…) once issued: the family-facing reference, never the internal id. */
  creditNoteNumber?: string | null;
  /** card | wallet | cash | bank_transfer | card_terminal (see RefundDestination in the domain). */
  destination: "card" | "wallet" | "cash" | "bank_transfer" | "card_terminal";
  /**
   * Additive (F-03): the refund's scope path, its invoice's else its order's, so a consumer that
   * lists refunds (the front desk's approvals inbox) shows each one only to staff of that scope.
   * Absent on events published before it existed.
   */
  scopePath?: string | null;
  /** `amount` in the reporting currency at the refund's frozen rate. */
  reporting?: (ReportingFxV1 & { amountMinor: number }) | null;
  occurredAt: string;
}

/**
 * A card provider outcome for a payment intent (row 2.20): `payment_intent.succeeded` or
 * `.payment_failed`, one per webhook delivery. Ids, an outcome and money only — no card data, no
 * payer. Reports keeps it to compute the card success rate.
 */
export interface PaymentAttemptRecordedV1 {
  version: 1;
  /** `payment-attempt:<provider event id>`. */
  dedupeKey: string;
  tenantId: string;
  attemptId: string;
  invoiceId: string;
  outcome: "succeeded" | "failed";
  declineCode: string | null;
  amount: MoneyV1;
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

/**
 * `commerce.membership-suspended` v1 — dunning suspended a membership for an unpaid invoice and
 * the sessions it had reserved were cancelled (`bookingsCancelled`, 0 when none were booked).
 * Notifications tells the payer once (mandatory: email + push). Ids and a count only.
 */
export interface MembershipSuspendedV1 {
  version: 1;
  /** `membership-suspended:invoice:<invoiceId>` — one notice per invoice, however many memberships. */
  dedupeKey: string;
  tenantId: string;
  membershipId: string;
  athleteId: string;
  payerUserId: string;
  invoiceId: string;
  /** Booked sessions cancelled across every membership the invoice covers. */
  bookingsCancelled: number;
  /** Memberships on hold for this invoice; `membershipId` is the first of them. Absent = 1. */
  membershipCount?: number;
  occurredAt: string;
}

/**
 * `commerce.commerce-notice` v1 (notification gaps audit, 2026-11-11) — something staff did or the
 * card network opened that the payer, or the academy's finance staff, should hear about: a chargeback
 * opened (`dispute_opened`, finance staff, with its reply deadline), staff cancelled a payment plan
 * (`plan_cancelled`) or paused a membership (`membership_paused`) for the payer. Ids, dates and an
 * amount only; the payer is the record's own payer, resolved here, never from a request.
 * Additive (NL6): staff moved a shop order (`order_updated`: fulfilled / completed / cancelled) or a
 * return (`return_updated`: approved / rejected / received / exchanged); `status` says which, and a
 * return carries its order id. A subscriber that doesn't know a kind ignores it.
 */
export interface CommerceNoticeV1 {
  version: 1;
  /** One notice per occurrence (`dispute.opened:<provider ref>`, `plan.cancelled:<id>`, …). */
  dedupeKey: string;
  tenantId: string;
  kind:
    | "dispute_opened"
    | "plan_cancelled"
    | "membership_paused"
    | "order_updated"
    | "return_updated";
  /** The payer to tell; null for a dispute (finance staff are resolved by notifications). */
  payerUserId: string | null;
  athleteId: string | null;
  /** The dispute / payment plan / membership id. */
  refId: string;
  /** The record's scope path (finance staff are those whose grant covers it). */
  scopePath: string;
  amountMinor?: number;
  currency?: string;
  /** Dispute: when the academy must reply by. */
  dueBy?: string;
  /** Membership pause window (ISO dates). */
  from?: string;
  until?: string;
  /** Order / return: the status it moved to. */
  status?: string;
  /** Return: the order it belongs to. */
  orderId?: string;
  /** Order / return: the order's number (`ORD-…`), for the payer's notice. Never an item name. */
  orderNumber?: string;
  occurredAt: string;
}

/**
 * `guest-invoice-paid`: the balance of a GUEST invoice (an outside hirer who pays through a pay link, no account)
 * reached zero by the signed provider path. Not `invoice-changed`: its "paid" needs a payer user, a guest has none.
 * One message per invoice (`dedupeKey` is the invoice id); a part payment fires nothing. Ids, the externalRef the
 * caller gave ("hire-quote:<quoteId>") and integer minor units only.
 */
export interface GuestInvoicePaidV1 {
  version: 1;
  /** `guest-invoice-paid:<invoiceId>`. */
  dedupeKey: string;
  tenantId: string;
  externalRef: string;
  invoiceId: string;
  /** What came in on the invoice, integer minor units. */
  amountMinor: number;
  currency: string;
  paidAt: string;
}

export const guestInvoicePaid = new Topic<GuestInvoicePaidV1>("guest-invoice-paid", {
  deliveryGuarantee: "at-least-once",
});

export const commerceNotice = new Topic<CommerceNoticeV1>("commerce-notice", {
  deliveryGuarantee: "at-least-once",
});

export const membershipSuspended = new Topic<MembershipSuspendedV1>("membership-suspended", {
  deliveryGuarantee: "at-least-once",
});

export const invoiceChanged = new Topic<InvoiceChangedV1>("invoice-changed", {
  deliveryGuarantee: "at-least-once",
});

export const refundChanged = new Topic<RefundChangedV1>("refund-changed", {
  deliveryGuarantee: "at-least-once",
});

export const paymentAttemptRecorded = new Topic<PaymentAttemptRecordedV1>(
  "payment-attempt-recorded",
  { deliveryGuarantee: "at-least-once" },
);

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
 * `commerce.plan-changed` v1 (plan sites-builder-2026-11-12 §13 follow-up) — a membership plan was
 * created or changed: renamed, repriced, re-perioded, retired or put back on sale. Marketing drops
 * the academy website's cached live data when its published site shows that plan (or programme
 * fees), so a retired or repriced plan leaves the site at once instead of at the cache's end.
 * Ids, a flag and a time only: subscribers read the plan's current state through commerce.
 */
export interface PlanChangedV1 {
  version: 1;
  /** `plan-changed:<planId>:<operation key>` — one message per write. */
  dedupeKey: string;
  tenantId: string;
  /** `pln_…` */
  planId: string;
  kind: "created" | "updated";
  /** On sale after the write. */
  active: boolean;
  occurredAt: string;
}

export const planChanged = new Topic<PlanChangedV1>("plan-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `commerce-job-requested` v1 (row 20.14) — a member queued a large opening-balances import; the
 * request returned at once and commerce's own worker (`api-opening-balances.ts`) runs it in the
 * background as that member (their AuthData, captured server-side at request time — never
 * request input), reporting on the notifications job. Not staged through the outbox: nothing is
 * posted until the worker runs. The CSV is not in the message: it waits in commerce's cache
 * until the worker claims it. Internal to commerce: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const commerceJobRequested = new Topic<JobRequestedV1>("commerce-job-requested", {
  deliveryGuarantee: "at-least-once",
});

/**
 * Spec 058 E.29 — one session-units notice for the payer: booking confirmed / cancelled /
 * changed, low units, allowance renewed, extra-session approval and charge receipt. Flat (only the
 * fields of `kind` are set; see `EntitlementNotice` in the domain). Ids, counts and amounts only;
 * notifications renders the copy in the recipient's language. Staged through the outbox. A funded
 * booking's confirmed / cancelled notice replaces scheduling's seat notice (one per booking); it
 * is not staged when `session-booking-changed` says the seat notice covers it (`fundedNotice`).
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
  /** booking_confirmed / booking_cancelled: the session's start, as the funding recorded it. */
  sessionStartsAt?: string | null;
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
  flag: "policy_breach" | "no_payer" | "no_price" | "corrected" | "academy_paused" | null;
  amount: MoneyV1 | null;
  occurredAt: string;
}

export const extraSessionChanged = new Topic<ExtraSessionChangedV1>("extra-session-changed", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `commerce.session-booking-release` v1 (billing day 1, D4 / S4) — an online pay-as-you-go booking
 * was not paid before its hold ended: scheduling cancels the booking so its seat goes back. Staged
 * in commerce's outbox with the hold's expiry (so it is published at least once, and a failed
 * delivery retries); scheduling's handler is idempotent per booking (it cancels only a live one).
 * Ids and a fixed reason only.
 */
export interface SessionBookingReleaseV1 {
  version: 1;
  /** `session-booking-release:<booking uuid>`. */
  dedupeKey: string;
  tenantId: string;
  /** sbk_… */
  bookingId: string;
  reason: string;
  occurredAt: string;
}

export const sessionBookingRelease = new Topic<SessionBookingReleaseV1>("session-booking-release", {
  deliveryGuarantee: "at-least-once",
});
