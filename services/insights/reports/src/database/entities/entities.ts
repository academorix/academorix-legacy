import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * reports' tables. Every figure is derived at read time from READ MODELS this service keeps
 * in its own database, fed by the owning services' events (attendance, scheduling, commerce,
 * people) and internal sync endpoints — reports never query another service's database.
 * The only records it owns are saved reports and their schedules. `schedule_index` is global
 * by design: the cron finds due schedules across tenants from it (ids + times, no PII).
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export interface CoachRef {
  id: string;
  name: string;
  title: string;
}

export const RptTeamRow = defineEntity({
  name: "RptTeamRow",
  tableName: "rpt_teams",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("team"),
    ...scopedColumns(),
    name: p.text(),
    sportKey: p.text(),
    branchScopeId: p.text(),
    branchName: p.text(),
    capacity: p.integer(),
    coaches: p.json<CoachRef[]>(),
    status: p.text(),
    updatedAt: ts(),
  },
});

export const RptAthleteRow = defineEntity({
  name: "RptAthleteRow",
  tableName: "rpt_athletes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...tenantColumns(),
    name: p.text(),
    photoUrl: p.text().nullable(),
    updatedAt: ts(),
    /** Set when the athlete's own (adult) account was erased: name + photo stay masked. */
    erasedAt: ts().nullable(),
  },
});

export const RptEnrollmentRow = defineEntity({
  name: "RptEnrollmentRow",
  tableName: "rpt_enrollments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("enrollment"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    startedOn: p.text(),
    endedOn: p.text().nullable(),
    endReason: p.text().nullable(),
    updatedAt: ts(),
  },
});

export const RptSessionRow = defineEntity({
  name: "RptSessionRow",
  tableName: "rpt_sessions",
  filters: tenantFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    title: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    status: p.text(),
    venue: p.text(),
    homeAway: p.text().nullable(),
    updatedAt: ts(),
  },
});

export const RptMarkRow = defineEntity({
  name: "RptMarkRow",
  tableName: "rpt_marks",
  filters: tenantFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    status: p.text(),
    rsvp: p.text().nullable(),
    confirmed: p.boolean(),
    at: ts(),
  },
});

export const RptInvoiceRow = defineEntity({
  name: "RptInvoiceRow",
  tableName: "rpt_invoices",
  filters: tenantFilters(),
  properties: {
    invoiceId: publicIdPk("invoice").fieldName("invoice_id"),
    ...tenantColumns(),
    number: p.text(),
    payerUserId: publicIdRef("user"),
    athleteId: publicIdRef("athlete").nullable(),
    currency: p.text(),
    totalMinor: p.integer(),
    amountDueMinor: p.integer(),
    issuedAt: ts(),
    dueOn: p.text(),
    status: p.text(),
    updatedAt: ts(),
    // Frozen by commerce in the reporting currency (row 2.48); null = none frozen.
    reportingCurrency: p.text().nullable(),
    reportingTotalMinor: p.integer().nullable(),
    reportingAmountDueMinor: p.integer().nullable(),
  },
});

/** One collection (a drop in an invoice's amount due), keyed by the event's dedupe key. */
export const RptCollectionRow = defineEntity({
  name: "RptCollectionRow",
  tableName: "rpt_collections",
  filters: tenantFilters(),
  properties: {
    dedupeKey: p.text().primary().fieldName("dedupe_key"),
    ...tenantColumns(),
    invoiceId: publicIdRef("invoice"),
    amountMinor: p.integer(),
    currency: p.text(),
    at: ts(),
    reportingCurrency: p.text().nullable(),
    reportingAmountMinor: p.integer().nullable(),
  },
});

/** One refund (commerce `refund-changed`), its latest state; finance counts processed ones. */
export const RptRefundRow = defineEntity({
  name: "RptRefundRow",
  tableName: "rpt_refunds",
  filters: tenantFilters(),
  properties: {
    refundId: publicIdPk("refund").fieldName("refund_id"),
    ...tenantColumns(),
    invoiceId: publicIdRef("invoice").nullable(),
    amountMinor: p.integer(),
    currency: p.text(),
    status: p.text(),
    processedAt: p.datetime().columnType("timestamptz").nullable(),
    updatedAt: ts(),
    reportingCurrency: p.text().nullable(),
    reportingAmountMinor: p.integer().nullable(),
  },
});

/** One provider outcome for a payment intent (commerce `payment-attempt-recorded`), row 2.20. */
export const RptPaymentAttemptRow = defineEntity({
  name: "RptPaymentAttemptRow",
  tableName: "rpt_payment_attempts",
  filters: tenantFilters(),
  properties: {
    attemptId: publicIdPk("paymentAttempt").fieldName("attempt_id"),
    ...tenantColumns(),
    invoiceId: publicIdRef("invoice"),
    outcome: p.text(),
    declineCode: p.text().nullable(),
    amountMinor: p.bigint("number"),
    currency: p.text(),
    attemptedAt: ts(),
  },
});

export const RptLeadRow = defineEntity({
  name: "RptLeadRow",
  tableName: "rpt_leads",
  filters: tenantFilters(),
  properties: {
    leadId: publicIdPk("lead").fieldName("lead_id"),
    ...tenantColumns(),
    stage: p.text(),
    source: p.text(),
    sportKey: p.text().nullable(),
    branchScopeId: p.text().nullable(),
    trialBooked: p.boolean(),
    registered: p.boolean(),
    lostReason: p.text().nullable(),
    createdAt: ts(),
  },
});

/** Names + e-mails of staff (schedule recipients, payer names in arrears). */
export const RptPersonRow = defineEntity({
  name: "RptPersonRow",
  tableName: "rpt_people",
  filters: tenantFilters(),
  properties: {
    /** The key is (tenant, user), in that order: a user can belong to several academies (migration 2). */
    tenantId: tenantColumns().tenantId.primary(),
    userId: publicIdPk("user").fieldName("user_id"),
    name: p.text(),
    email: p.text(),
    updatedAt: ts(),
    /** Set when the member's account was erased: name + e-mail stay masked. */
    erasedAt: ts().nullable(),
  },
});

export const RptSettingsRow = defineEntity({
  name: "RptSettingsRow",
  tableName: "rpt_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    timeZone: p.text(),
    currency: p.text(),
    updatedAt: ts(),
  },
});

export const SavedReportRow = defineEntity({
  name: "SavedReportRow",
  tableName: "saved_reports",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("savedReport"),
    ...tenantColumns(),
    name: p.text(),
    reportKey: p.text(),
    filters: p.json<Record<string, string | null>>(),
    groupBy: p.text().nullable(),
    ownerUserId: publicIdRef("user"),
    ownerName: p.text(),
    shared: p.boolean(),
    createdAt: ts(),
  },
});

export const ScheduleRow = defineEntity({
  name: "ScheduleRow",
  tableName: "report_schedules",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("reportSchedule"),
    ...tenantColumns(),
    savedReportId: publicIdRef("savedReport"),
    cadence: p.text(),
    weekday: p.integer(),
    dayOfMonth: p.integer(),
    hour: p.integer(),
    timeZone: p.text(),
    recipientUserIds: textArray(),
    attachCsv: p.boolean(),
    active: p.boolean(),
    createdBy: publicIdRef("user"),
    lastRunAt: ts().nullable(),
    lastOutcome: p.text().nullable(),
    nextRunAt: ts().nullable(),
  },
});

/** Global by design: which schedule of which tenant is due when (the cron's index; no PII). */
export const ScheduleIndexRow = defineEntity({
  name: "ScheduleIndexRow",
  tableName: "schedule_index",
  properties: {
    scheduleId: publicIdPk("reportSchedule").fieldName("schedule_id"),
    tenantId: publicIdRef("tenant"),
    nextRunAt: ts().nullable(),
  },
});

export const ENTITIES = [
  RptTeamRow,
  RptAthleteRow,
  RptEnrollmentRow,
  RptSessionRow,
  RptMarkRow,
  RptInvoiceRow,
  RptCollectionRow,
  RptRefundRow,
  RptPaymentAttemptRow,
  RptLeadRow,
  RptPersonRow,
  RptSettingsRow,
  SavedReportRow,
  ScheduleRow,
  ScheduleIndexRow,
];

export type RptTeam = InferEntity<typeof RptTeamRow>;
export type SavedReportRec = InferEntity<typeof SavedReportRow>;
export type ScheduleRec = InferEntity<typeof ScheduleRow>;
