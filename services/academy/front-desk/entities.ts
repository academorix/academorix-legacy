import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * frontdesk's tables. All are tenant-owned (RLS ENABLE + FORCE); scope checks happen against
 * the scope path each row carries (a session's team, a venue's branch, an approval's owner).
 * `desk_tenants` (raw SQL, no entity) is global by design: ids only, for the redaction cron.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** An Arrived / Checked in stage recorded at the desk (safety's timeline consumes the event). */
export const ArrivalRow = defineEntity({
  name: "ArrivalRow",
  tableName: "desk_arrivals",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("deskArrival"),
    ...tenantColumns(),
    eventId: p.text(),
    scopePath: p.text(),
    athleteId: publicIdRef("athlete"),
    stage: p.text(),
    /** "desk" (reception, a head coach's board) or "station" (the check-in station). */
    source: p.text().default("desk"),
    recordedBy: publicIdRef("user"),
    recordedByName: p.text(),
    recordedAt: ts(),
  },
});

/** One visitor-log entry: display name only, redacted 30 days after sign-out. */
export const VisitorRow = defineEntity({
  name: "VisitorRow",
  tableName: "visitors",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("visitor"),
    ...tenantColumns(),
    name: p.text(),
    company: p.text().nullable(),
    purpose: p.text(),
    hostName: p.text(),
    hostUserId: p.text().nullable(),
    badge: p.text(),
    area: p.text(),
    nearMinors: p.boolean(),
    escortUserId: p.text().nullable(),
    escortName: p.text().nullable(),
    inAt: ts(),
    outAt: ts().nullable(),
    checkedInBy: publicIdRef("user"),
    checkedInByName: p.text(),
    redactedAt: ts().nullable(),
  },
});

/** A venue that sells day passes, on a branch. */
export const VenueRow = defineEntity({
  name: "VenueRow",
  tableName: "day_pass_venues",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("dayPassVenue"),
    ...tenantColumns(),
    branchScopeId: publicIdRef("scope"),
    branchPath: p.text(),
    branchName: p.text(),
    name: p.text(),
    dailyCapacity: p.integer(),
    priceMinor: p.integer(),
    currency: p.text(),
    minUnaccompaniedAge: p.integer(),
    active: p.boolean(),
    createdAt: ts(),
  },
});

/** A day pass sold at the desk on a commerce order; used once. */
export const PassRow = defineEntity({
  name: "PassRow",
  tableName: "day_passes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("dayPass"),
    ...tenantColumns(),
    venueId: publicIdRef("dayPassVenue"),
    validOn: p.text(),
    holderName: p.text(),
    orderId: p.text(),
    orderNumber: p.text().nullable(),
    status: p.text(),
    soldAt: ts(),
    soldBy: publicIdRef("user"),
    soldByName: p.text(),
    usedAt: ts().nullable(),
  },
});

/**
 * The approvals inbox (read model). `id` is `<kind>:<source id>`. Rows for refunds,
 * transfers and documents come from their owners' events; playing-up, discount and leave
 * requests are raised here until their modules have a request API (`origin = desk`).
 */
export const ApprovalRow = defineEntity({
  name: "ApprovalRow",
  tableName: "approvals",
  filters: tenantFilters(),
  properties: {
    id: p.text().primary(),
    ...tenantColumns(),
    kind: p.text(),
    sourceId: p.text(),
    origin: p.text(),
    scopePath: p.text().nullable(),
    status: p.text(),
    title: p.text(),
    summary: p.text(),
    requestedBy: p.text().nullable(),
    requestedByName: p.text(),
    requestedAt: ts(),
    amount: p.json<{ amountMinor: number; currency: string } | null>().nullable(),
    athlete: p.json<{ id: string; name: string } | null>().nullable(),
    href: p.text(),
    priority: p.text(),
    payload: p.json<Record<string, string | number | boolean | null>>(),
    decidedBy: p.text().nullable(),
    decidedAt: ts().nullable(),
    note: p.text().nullable(),
    updatedAt: ts(),
  },
});

/** Open invoices per payer (from `invoice-changed`), for the walk-in lookup's balance. */
export const InvoiceRefRow = defineEntity({
  name: "InvoiceRefRow",
  tableName: "desk_invoices",
  filters: tenantFilters(),
  properties: {
    invoiceId: p.text().primary(),
    ...tenantColumns(),
    payerUserId: p.text(),
    amountDueMinor: p.integer(),
    currency: p.text(),
    open: p.boolean(),
    /** YYYY-MM-DD from `invoice-changed`; null for rows not seen since it was added. */
    dueOn: p.text().nullable(),
    updatedAt: ts(),
  },
});

/** Per-academy desk settings: the walk-in POS payer commerce bills when no family pays. */
export const SettingsRow = defineEntity({
  name: "SettingsRow",
  tableName: "desk_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    walkInPayerUserId: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** A cashier session (till): float in, count out; four-eyes over the variance threshold. */
export const CashierSessionRow = defineEntity({
  name: "CashierSessionRow",
  tableName: "cashier_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("cashierSession"),
    ...tenantColumns(),
    cashierUserId: publicIdRef("user"),
    cashierName: p.text(),
    status: p.text(),
    currency: p.text(),
    floatMinor: p.integer(),
    openedAt: ts(),
    closedAt: ts().nullable(),
    countedMinor: p.integer().nullable(),
    expectedMinor: p.integer().nullable(),
    varianceMinor: p.integer().nullable(),
    varianceReason: p.text().nullable(),
    reviewedBy: publicIdRef("user").nullable(),
    reviewedByName: p.text().nullable(),
    reviewedAt: ts().nullable(),
    reviewNote: p.text().nullable(),
  },
});

/** Cash in / out, or a desk payment (with its receipt number) on a till. */
export const TillMovementRow = defineEntity({
  name: "TillMovementRow",
  tableName: "till_movements",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("tillMovement"),
    ...tenantColumns(),
    sessionId: publicIdRef("cashierSession"),
    kind: p.text(),
    method: p.text().nullable(),
    amountMinor: p.integer(),
    currency: p.text(),
    note: p.text().nullable(),
    orderId: p.text().nullable(),
    orderNumber: p.text().nullable(),
    invoiceNumber: p.text().nullable(),
    payerName: p.text().nullable(),
    reference: p.text().nullable(),
    receiptSeq: p.integer().nullable(),
    receiptNumber: p.text().nullable(),
    at: ts(),
    byUserId: publicIdRef("user"),
    byName: p.text(),
  },
});

export const ENTITIES = [
  ArrivalRow,
  VisitorRow,
  VenueRow,
  PassRow,
  ApprovalRow,
  InvoiceRefRow,
  SettingsRow,
  CashierSessionRow,
  TillMovementRow,
];
export type CashierSession = InferEntity<typeof CashierSessionRow>;
export type TillMovement = InferEntity<typeof TillMovementRow>;
export type Arrival = InferEntity<typeof ArrivalRow>;
export type Visitor = InferEntity<typeof VisitorRow>;
export type Venue = InferEntity<typeof VenueRow>;
export type Pass = InferEntity<typeof PassRow>;
export type Approval = InferEntity<typeof ApprovalRow>;
