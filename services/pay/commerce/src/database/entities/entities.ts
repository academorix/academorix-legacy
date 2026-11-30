import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type { RegionPriceJson } from "../../modules/commerce/functions/region-price.function";
import type { InvoiceSnapshot } from "../../modules/commerce/functions/snapshot.function";

/*
 * commerce entities (defineEntity, no decorators). Money columns are bigint minor units; no
 * entity stores a balance or an amount paid — those are SUMs over the ledger (ledger.ts).
 * The ledger tables themselves, the idempotency table, counters and the outbox are written with
 * SQL inside withTenant (append-only / row-locked), so they have no entity.
 */

const ts = () => p.datetime().columnType("timestamptz");
const tsNull = () => p.datetime().columnType("timestamptz").nullable();
const minor = () => p.bigint("number");
const textArray = () => p.array().columnType("text[]");

export interface InvoiceLineJson {
  description: string;
  quantity: number;
  unitMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
}

export interface OrderLineJson {
  id: string;
  productId: string | null;
  kind: string;
  description: string;
  variant: string | null;
  athleteId: string | null;
  quantity: number;
  unitMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  returnWindowDays: number | null;
}

export interface StatusChangeJson {
  status: string;
  at: string;
  byUserId: string | null;
  note: string | null;
}

export const ProductRow = defineEntity({
  name: "ProductRow",
  tableName: "products",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("product"),
    ...tenantColumns(),
    kind: p.text(),
    name: p.text(),
    description: p.text(),
    priceMinor: minor(),
    currency: p.text(),
    returnWindowDays: p.integer().nullable(),
    variants: textArray(),
    sessions: p.integer().nullable(),
    active: p.boolean(),
    createdAt: ts(),
  },
});

export const PlanRow = defineEntity({
  name: "PlanRow",
  tableName: "membership_plans",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("plan"),
    ...tenantColumns(),
    name: p.text(),
    cadence: p.text(),
    priceMinor: minor(),
    currency: p.text(),
    /** Price per commercial region (row 20.18); empty = the base price everywhere. */
    regionPrices: p.json<RegionPriceJson[]>().defaultRaw("'[]'::jsonb"),
    teamId: publicIdRef("team").nullable(),
    description: p.text(),
    active: p.boolean(),
    createdAt: ts(),
  },
});

export const MembershipRow = defineEntity({
  name: "MembershipRow",
  tableName: "memberships",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("membership"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    payerUserId: publicIdRef("user"),
    planName: p.text(),
    priceMinor: minor(),
    currency: p.text(),
    cadence: p.text(),
    status: p.text(),
    currentPeriodStart: p.date(),
    currentPeriodEnd: p.date(),
    nextBillOn: p.date().nullable(),
    siblingDiscountBps: p.integer(),
    planId: publicIdRef("plan").nullable(),
    cancelAtPeriodEnd: p.boolean(),
    pausedAt: tsNull(),
    pendingPlanId: publicIdRef("plan").nullable(),
    sourceKey: p.text(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const InvoiceRow = defineEntity({
  name: "InvoiceRow",
  tableName: "invoices",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("invoice"),
    ...scopedColumns(),
    number: p.text(),
    payerUserId: publicIdRef("user"),
    athleteId: publicIdRef("athlete").nullable(),
    membershipId: publicIdRef("membership").nullable(),
    orderId: publicIdRef("order").nullable(),
    status: p.text(),
    currency: p.text(),
    lines: p.json<InvoiceLineJson[]>(),
    subtotalMinor: minor(),
    discountMinor: minor(),
    taxMinor: minor(),
    totalMinor: minor(),
    rateBps: p.integer(),
    entityId: publicIdRef("entity").nullable(),
    issuedOn: p.date(),
    dueOn: p.date(),
    paidOn: p.date().nullable(),
    zatca: p.json<Record<string, unknown>>().nullable(),
    voidedAt: tsNull(),
    voidReason: p.text().nullable(),
    remindedAt: tsNull(),
    notes: p.text().nullable(),
    /** Supplier + payer as at issue (money audit D-B2); null on invoices issued before it. */
    snapshot: p.json<InvoiceSnapshot>().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const OrderRow = defineEntity({
  name: "OrderRow",
  tableName: "orders",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("order"),
    ...scopedColumns(),
    number: p.text(),
    payerUserId: publicIdRef("user"),
    status: p.text(),
    currency: p.text(),
    lines: p.json<OrderLineJson[]>(),
    subtotalMinor: minor(),
    discountMinor: minor(),
    taxMinor: minor(),
    totalMinor: minor(),
    discountIds: textArray(),
    promoCode: p.text().nullable(),
    invoiceId: publicIdRef("invoice").nullable(),
    history: p.json<StatusChangeJson[]>(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    paidOn: p.date().nullable(),
    fulfilledOn: p.date().nullable(),
    externalRef: p.text().nullable(),
  },
});

export const RefundRow = defineEntity({
  name: "RefundRow",
  tableName: "refunds",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("refund"),
    ...tenantColumns(),
    orderId: publicIdRef("order").nullable(),
    invoiceId: publicIdRef("invoice").nullable(),
    returnId: publicIdRef("return").nullable(),
    payerUserId: publicIdRef("user"),
    amountMinor: minor(),
    currency: p.text(),
    destination: p.text(),
    reason: p.text(),
    note: p.text(),
    status: p.text(),
    requestedByUserId: publicIdRef("user").nullable(),
    requestedBy: p.text(),
    requestedAt: ts(),
    decidedByUserId: publicIdRef("user").nullable(),
    decidedAt: tsNull(),
    decisionNote: p.text().nullable(),
    processedAt: tsNull(),
    creditNoteId: publicIdRef("creditNote").nullable(),
    providerRef: p.text().nullable(),
    debitNoteId: publicIdRef("debitNote").nullable(),
    resolution: p.text().nullable(),
    reissuedRefundId: publicIdRef("refund").nullable(),
    /** Cash / bank transfer / card terminal refunds: `pending` until staff record the payout. */
    payoutStatus: p.text().nullable(),
    paidOutBy: publicIdRef("user").nullable(),
    paidOutAt: tsNull(),
    payoutReference: p.text().nullable(),
  },
});

export const CreditNoteRow = defineEntity({
  name: "CreditNoteRow",
  tableName: "credit_notes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("creditNote"),
    ...tenantColumns(),
    number: p.text(),
    invoiceId: publicIdRef("invoice"),
    /** Null for a credit note on an invoice's unpaid balance (no refund behind it). */
    refundId: publicIdRef("refund").nullable(),
    /** The unpaid balance of a part-paid invoice was credited: no money moved. */
    forOpenAmount: p.boolean().default(false),
    issuedOn: p.date(),
    reason: p.text(),
    netMinor: minor(),
    taxMinor: minor(),
    totalMinor: minor(),
    currency: p.text(),
    issuerEntityId: publicIdRef("entity").nullable(),
    zatca: p.json<Record<string, unknown>>().nullable(),
  },
});

/** Reverses a credit note when the card refund behind it failed (S.77). */
export const DebitNoteRow = defineEntity({
  name: "DebitNoteRow",
  tableName: "debit_notes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("debitNote"),
    ...tenantColumns(),
    number: p.text(),
    invoiceId: publicIdRef("invoice"),
    refundId: publicIdRef("refund"),
    creditNoteId: publicIdRef("creditNote"),
    issuedOn: p.date(),
    reason: p.text(),
    netMinor: minor(),
    taxMinor: minor(),
    totalMinor: minor(),
    currency: p.text(),
    issuerEntityId: publicIdRef("entity").nullable(),
    qr: p.text().nullable(),
  },
});

export const CreditGrantRow = defineEntity({
  name: "CreditGrantRow",
  tableName: "credit_grants",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("creditGrant"),
    ...tenantColumns(),
    payerUserId: publicIdRef("user"),
    source: p.text(),
    amountMinor: minor(),
    currency: p.text(),
    grantedAt: ts(),
    expiresOn: p.date().nullable(),
    reason: p.text(),
    grantedBy: publicIdRef("user").nullable(),
  },
});

export const ReturnRow = defineEntity({
  name: "ReturnRow",
  tableName: "returns",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("return"),
    ...tenantColumns(),
    orderId: publicIdRef("order"),
    lineId: p.text(),
    payerUserId: publicIdRef("user"),
    itemName: p.text(),
    quantity: p.integer(),
    reason: p.text(),
    resolution: p.text(),
    exchangeVariant: p.text().nullable(),
    note: p.text(),
    status: p.text(),
    requestedAt: ts(),
    windowEndsOn: p.date(),
    history: p.json<StatusChangeJson[]>(),
    refundId: publicIdRef("refund").nullable(),
  },
});

export interface EvidenceJson {
  kind: string;
  name: string;
  addedAt: string;
  addedByUserId: string;
  /** Staff-written evidence text, sent to Stripe on submit; never returned to a client. */
  text?: string;
  /** A `dispute_evidence` upload attached to the dispute (platform files). */
  fileId?: string;
}

export const DisputeRow = defineEntity({
  name: "DisputeRow",
  tableName: "disputes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("dispute"),
    ...tenantColumns(),
    providerRef: p.text(),
    orderId: publicIdRef("order").nullable(),
    invoiceId: publicIdRef("invoice").nullable(),
    payerUserId: publicIdRef("user"),
    amountMinor: minor(),
    currency: p.text(),
    reason: p.text(),
    status: p.text(),
    openedAt: ts(),
    evidenceDueBy: ts(),
    evidence: p.json<EvidenceJson[]>(),
    submittedAt: tsNull(),
    closedAt: tsNull(),
  },
});

export interface CaseNoteJson {
  at: string;
  byUserId: string;
  body: string;
  internal: boolean;
  /** `commerce_attachment` file ids (platform/files), owned by the case. */
  fileIds?: string[];
}
export interface CaseOutcomeJson {
  kind: string;
  amount: { amountMinor: number; currency: string } | null;
  summary: string;
}

export const CaseRow = defineEntity({
  name: "CaseRow",
  tableName: "cases",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("case"),
    ...tenantColumns(),
    number: p.text(),
    payerUserId: publicIdRef("user"),
    athleteId: publicIdRef("athlete").nullable(),
    orderId: publicIdRef("order").nullable(),
    category: p.text(),
    priority: p.text(),
    subject: p.text(),
    description: p.text(),
    status: p.text(),
    openedAt: ts(),
    slaDueAt: ts(),
    assigneeUserId: publicIdRef("user").nullable(),
    notes: p.json<CaseNoteJson[]>(),
    outcome: p.json<CaseOutcomeJson>().nullable(),
    resolvedAt: tsNull(),
  },
});

export const DiscountRow = defineEntity({
  name: "DiscountRow",
  tableName: "discounts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("discount"),
    ...tenantColumns(),
    name: p.text(),
    code: p.text().nullable(),
    kind: p.text(),
    value: p.integer(),
    currency: p.text().nullable(),
    appliesTo: textArray(),
    validFrom: p.date().nullable(),
    validUntil: p.date().nullable(),
    maxRedemptions: p.integer().nullable(),
    perPayerLimit: p.integer().nullable(),
    minSubtotalMinor: minor(),
    active: p.boolean(),
    /** Spec 058 E.35: the sessions a PAYG / session promotion funds ({} = any). */
    sessionEligibility: p.json<Record<string, unknown>>().defaultRaw("'{}'::jsonb"),
    /** Spec 058 E.35: stacks on the sibling discount, else the family gets the larger one. */
    stacksWithSibling: p.boolean().defaultRaw("true"),
    createdAt: ts(),
  },
});

export interface InstalmentJson {
  n: number;
  dueOn: string;
  amount: { amountMinor: number; currency: string };
  status: string;
  paidOn: string | null;
}

export const PaymentPlanRow = defineEntity({
  name: "PaymentPlanRow",
  tableName: "payment_plans",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("paymentPlan"),
    ...tenantColumns(),
    payerUserId: publicIdRef("user"),
    invoiceId: publicIdRef("invoice").nullable(),
    orderId: publicIdRef("order").nullable(),
    description: p.text(),
    totalMinor: minor(),
    currency: p.text(),
    instalments: p.json<InstalmentJson[]>(),
    autopay: p.boolean(),
    paymentMethodId: publicIdRef("paymentMethod").nullable(),
    status: p.text(),
    createdAt: ts(),
  },
});

export const PaymentMethodRow = defineEntity({
  name: "PaymentMethodRow",
  tableName: "payment_methods",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("paymentMethod"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    provider: p.text(),
    providerRef: p.text(),
    /** The Stripe account the card is saved on (`acct_…`); null = the platform account. */
    accountRef: p.text().nullable(),
    brand: p.text(),
    last4: p.text().nullable(),
    expMonth: p.integer().nullable(),
    expYear: p.integer().nullable(),
    isDefault: p.boolean(),
    autopay: p.boolean(),
    addedAt: ts(),
    removedAt: tsNull(),
  },
});

export const PaymentIntentRow = defineEntity({
  name: "PaymentIntentRow",
  tableName: "payment_intents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("paymentIntent"),
    ...tenantColumns(),
    invoiceId: publicIdRef("invoice"),
    payerUserId: publicIdRef("user"),
    providerRef: p.text(),
    clientSecret: p.text().nullable(),
    amountMinor: minor(),
    currency: p.text(),
    status: p.text(),
    paymentMethodId: publicIdRef("paymentMethod").nullable(),
    /** Academorix Pay: the connected account the direct charge was made ON (`acct_…`); null = platform. */
    accountRef: p.text().nullable(),
    /** Academorix's `application_fee_amount` on a direct charge (0 on the platform account). */
    applicationFeeMinor: minor().default(0),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** One provider outcome for a payment intent (row 2.20): the card success rate's raw facts. */
export const PaymentAttemptRow = defineEntity({
  name: "PaymentAttemptRow",
  tableName: "payment_attempts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("paymentAttempt"),
    ...tenantColumns(),
    paymentIntentId: publicIdRef("paymentIntent"),
    invoiceId: publicIdRef("invoice"),
    providerRef: p.text(),
    providerEvent: p.text(),
    outcome: p.text(),
    declineCode: p.text().nullable(),
    amountMinor: minor(),
    currency: p.text(),
    attemptedAt: ts(),
  },
});

/**
 * The hirer's address for a guest invoice (V21): one row per guest invoice, written and purged with
 * plain SQL in guest-invoice.ts. Declared here so the entity / migration check covers it; the address is
 * personal data (AGENTS.md PII table), never returned by an endpoint.
 */
export const GuestInvoiceContactRow = defineEntity({
  name: "GuestInvoiceContactRow",
  tableName: "guest_invoice_contacts",
  filters: tenantFilters(),
  properties: {
    invoiceId: publicIdPk("invoice"),
    ...tenantColumns(),
    payerEmail: p.text(),
    createdAt: ts().defaultRaw("now()"),
  },
});

export const ENTITIES = [
  ProductRow,
  PlanRow,
  MembershipRow,
  InvoiceRow,
  OrderRow,
  RefundRow,
  CreditNoteRow,
  DebitNoteRow,
  CreditGrantRow,
  ReturnRow,
  DisputeRow,
  CaseRow,
  DiscountRow,
  PaymentPlanRow,
  PaymentMethodRow,
  PaymentIntentRow,
  PaymentAttemptRow,
  GuestInvoiceContactRow,
];

export type Invoice = InferEntity<typeof InvoiceRow>;
export type Order = InferEntity<typeof OrderRow>;
export type Refund = InferEntity<typeof RefundRow>;
export type CreditGrantE = InferEntity<typeof CreditGrantRow>;
export type Membership = InferEntity<typeof MembershipRow>;
export type Product = InferEntity<typeof ProductRow>;
export type Plan = InferEntity<typeof PlanRow>;
export type ReturnE = InferEntity<typeof ReturnRow>;
export type DisputeE = InferEntity<typeof DisputeRow>;
export type CaseE = InferEntity<typeof CaseRow>;
export type DiscountE = InferEntity<typeof DiscountRow>;
export type PaymentPlanE = InferEntity<typeof PaymentPlanRow>;
export type PaymentMethodE = InferEntity<typeof PaymentMethodRow>;
export type PaymentIntentE = InferEntity<typeof PaymentIntentRow>;
export type CreditNoteE = InferEntity<typeof CreditNoteRow>;
export type DebitNoteE = InferEntity<typeof DebitNoteRow>;
