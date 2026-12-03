import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * support's entities (spec 046). `SupportGrantRow` and `SupportTicketRow` are tenant-owned
 * (tenant filter + RLS); the rest are global by design with access enforced in code — see
 * migrations/1_support.up.sql.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]");

/** Academy-scope Support Grant (tenant-owned). */
export const SupportGrantRow = defineEntity({
  name: "SupportGrantRow",
  tableName: "support_grants",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("supportGrant"),
    ...tenantColumns(),
    grantorUserId: publicIdRef("user"),
    grantorName: p.text(),
    impersonatedUserId: publicIdRef("user"),
    impersonatedName: p.text(),
    rootPath: p.text(),
    reason: p.text(),
    special: p.boolean(),
    hours: p.integer(),
    status: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
    endedAt: ts().nullable(),
    endedBy: publicIdRef("user").nullable(),
  },
});

/** Account-scope Support Grant (global, keyed by the grantor). */
export const AccountGrantRow = defineEntity({
  name: "AccountGrantRow",
  tableName: "account_grants",
  properties: {
    id: publicIdPk("supportGrant"),
    grantorUserId: publicIdRef("user"),
    grantorName: p.text(),
    originTenantId: publicIdRef("tenant").nullable(),
    originRootPath: p.text().nullable(),
    reason: p.text(),
    special: p.boolean(),
    hours: p.integer(),
    status: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
    endedAt: ts().nullable(),
    endedBy: publicIdRef("user").nullable(),
  },
});

export const SupportTicketRow = defineEntity({
  name: "SupportTicketRow",
  tableName: "support_tickets",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("supportTicket"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    surface: p.text(),
    route: p.text(),
    category: p.text(),
    message: p.text(),
    screenshotRef: p.text().nullable(),
    appVersion: p.text(),
    locale: p.text(),
    /** open | waiting_on_member | resolved | closed (ticket-policy.ts). */
    status: p.text(),
    createdAt: ts(),
    updatedAt: ts(),
    /** The operator who last replied; null until one does. */
    assigneeUserId: publicIdRef("user").nullable(),
    closedAt: ts().nullable(),
  },
});

/** One message in a ticket's thread (tenant-owned, like the ticket). */
export const SupportTicketMessageRow = defineEntity({
  name: "SupportTicketMessageRow",
  tableName: "support_ticket_messages",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("supportTicketMessage"),
    ...tenantColumns(),
    ticketId: publicIdRef("supportTicket"),
    /** member | operator */
    authorKind: p.text(),
    authorUserId: publicIdRef("user"),
    authorName: p.text(),
    body: p.text(),
    fileRefs: textArray().defaultRaw("'{}'"),
    createdAt: ts(),
  },
});

export const ImpersonationSessionRow = defineEntity({
  name: "ImpersonationSessionRow",
  tableName: "impersonation_sessions",
  properties: {
    id: publicIdPk("impersonationSession"),
    grantId: publicIdRef("supportGrant"),
    grantKind: p.text(),
    tenantId: publicIdRef("tenant").nullable(),
    rootPath: p.text().nullable(),
    operatorUserId: publicIdRef("user"),
    operatorName: p.text(),
    memberUserId: publicIdRef("user"),
    memberName: p.text(),
    special: p.boolean(),
    status: p.text(),
    startedAt: ts(),
    expiresAt: ts(),
    endedAt: ts().nullable(),
    endReason: p.text().nullable(),
    /** The operator's reason (sessions started from Ops, ACA-2638); null for console entries. */
    reason: p.text().nullable(),
    /** Where the session was started: "ops" | "console"; null for rows before migration 17. */
    startedFrom: p.text().nullable(),
  },
});

export const ImpersonationRequestRow = defineEntity({
  name: "ImpersonationRequestRow",
  tableName: "impersonation_requests",
  properties: {
    id: publicIdPk("event"),
    sessionId: publicIdRef("impersonationSession"),
    grantId: publicIdRef("supportGrant"),
    operatorUserId: publicIdRef("user"),
    memberUserId: publicIdRef("user"),
    tenantId: publicIdRef("tenant").nullable(),
    service: p.text(),
    endpoint: p.text(),
    method: p.text(),
    path: p.text(),
    outcome: p.text().nullable(),
    startedAt: ts(),
    endedAt: ts().nullable(),
  },
});

export const OperatorRosterRow = defineEntity({
  name: "OperatorRosterRow",
  tableName: "operator_roster",
  properties: {
    userId: publicIdPk("user"),
    name: p.text(),
    capabilities: textArray(),
    addedBy: publicIdRef("user").nullable(),
    addedAt: ts(),
    /** "Invited, not yet enrolled" until this time (may enrol a first factor); null = established. */
    enrolUntil: ts().nullable(),
  },
});

export const OperatorRosterChangeRow = defineEntity({
  name: "OperatorRosterChangeRow",
  tableName: "operator_roster_changes",
  properties: {
    id: publicIdPk("event"),
    userId: publicIdRef("user"),
    change: p.text(),
    capabilities: textArray(),
    changedBy: publicIdRef("user").nullable(),
    reason: p.text(),
    changedAt: ts(),
  },
});

/** The ops console's notes + operator actions (global, operator routes only); tenantId null = platform-wide. */
export const OperatorTenantLogRow = defineEntity({
  name: "OperatorTenantLogRow",
  tableName: "operator_tenant_log",
  properties: {
    id: publicIdPk("event"),
    tenantId: publicIdRef("tenant").nullable(),
    operatorUserId: publicIdRef("user"),
    operatorName: p.text(),
    kind: p.text(),
    action: p.text().nullable(),
    body: p.text(),
    /** What the action was about: a flag key, a setting key, `release.<platform>`, `platform.status`. */
    subjectKey: p.text().nullable(),
    /** The value before / after (masked by the owning service where the key is sensitive). */
    before: p.json().nullable(),
    after: p.json().nullable(),
    /** ACA-2446: "assistant" = confirmed on an Ops assistant card ("AI suggested"); null = typed. */
    origin: p.text().nullable(),
    createdAt: ts(),
  },
});

export type SupportGrantEntity = InferEntity<typeof SupportGrantRow>;
export type AccountGrantEntity = InferEntity<typeof AccountGrantRow>;
export type ImpersonationSessionEntity = InferEntity<typeof ImpersonationSessionRow>;
