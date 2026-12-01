import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * workforce's tables. All tenant-owned: tenant filter + RLS ENABLE + FORCE (migrations 1, 2). A staff
 * member is a user id; a venue is a facilities venue id (a scheduling resource), with no
 * cross-service foreign key. Staff references that account erasure clears are nullable.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

/** A duty shift: a role at a venue between two instants. */
export const ShiftRow = defineEntity({
  name: "ShiftRow",
  tableName: "workforce_shifts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceShift"),
    ...tenantColumns(),
    venueId: publicIdRef("resource"),
    role: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    /** open | assigned | cancelled */
    status: p.text().default("open"),
    offSite: p.boolean().default(false),
    remoteAllowed: p.boolean().default(false),
    note: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
    /** Set when the rota was published (migration 2); null while a draft. */
    publishedAt: ts().nullable(),
    publishedBy: publicIdRef("user").nullable(),
    /** The template slot a generated shift came from (migration 2), or null. */
    templateSlotId: publicIdRef("workforceTemplateSlot").nullable(),
    /** Which of the slot's `requiredStaff` seats this shift is (1-based), or null. */
    templateSeat: p.integer().columnType("smallint").nullable(),
  },
});

/** A named weekly pattern for one venue (migration 2). */
export const TemplateRow = defineEntity({
  name: "TemplateRow",
  tableName: "workforce_shift_templates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceTemplate"),
    ...tenantColumns(),
    name: p.text(),
    venueId: publicIdRef("resource"),
    note: p.text().nullable(),
    archivedAt: ts().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

/** One slot of a template: a weekday, a local start and end minute, a role and a head count. */
export const TemplateSlotRow = defineEntity({
  name: "TemplateSlotRow",
  tableName: "workforce_shift_template_slots",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceTemplateSlot"),
    ...tenantColumns(),
    templateId: publicIdRef("workforceTemplate"),
    /** 0 = Sunday … 6 = Saturday, in the academy's zone. */
    weekday: p.integer().columnType("smallint"),
    startMinute: p.integer().columnType("smallint"),
    endMinute: p.integer().columnType("smallint"),
    role: p.text(),
    requiredStaff: p.integer().columnType("smallint").default(1),
    requiredCredential: p.text().nullable(),
    offSite: p.boolean().default(false),
    remoteAllowed: p.boolean().default(false),
    createdAt: ts(),
  },
});

/** Who is on a shift. One live (not released) row per staff member per shift. */
export const AssignmentRow = defineEntity({
  name: "AssignmentRow",
  tableName: "workforce_assignments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceAssignment"),
    ...tenantColumns(),
    shiftId: publicIdRef("workforceShift"),
    staffId: publicIdRef("user").nullable(),
    /** assigned | confirmed | released */
    status: p.text().default("assigned"),
    assignedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
  },
});

/** A swap against one of the taker's shifts, or a cover offer (no named taker). */
export const SwapRow = defineEntity({
  name: "SwapRow",
  tableName: "workforce_swaps",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceSwap"),
    ...tenantColumns(),
    shiftId: publicIdRef("workforceShift"),
    fromStaffId: publicIdRef("user").nullable(),
    /** The named taker; null = an open cover offer any eligible staff member may accept. */
    toStaffId: publicIdRef("user").nullable(),
    /** swap | cover */
    kind: p.text(),
    offeredShiftId: publicIdRef("workforceShift").nullable(),
    /** asked | accepted | approved | declined | cancelled | rejected | expired */
    state: p.text().default("asked"),
    reason: p.text().nullable(),
    respondedBy: publicIdRef("user").nullable(),
    respondedAt: ts().nullable(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    decisionNote: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** One availability window: weekly (weekday) or for one date. Minutes of the academy's day. */
export const AvailabilityRow = defineEntity({
  name: "AvailabilityRow",
  tableName: "workforce_availability",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceAvailability"),
    ...tenantColumns(),
    staffId: publicIdRef("user").nullable(),
    /** weekly | date */
    kind: p.text(),
    /** 0 (Sunday) to 6, for a weekly window. */
    weekday: p.integer().columnType("smallint").nullable(),
    /** YYYY-MM-DD, for a date window. */
    onDate: p.date().nullable(),
    fromMinute: p.integer().columnType("smallint"),
    toMinute: p.integer().columnType("smallint"),
    available: p.boolean(),
    note: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A leave request. Used days are computed from approved rows, never stored. */
export const LeaveRequestRow = defineEntity({
  name: "LeaveRequestRow",
  tableName: "workforce_leave_requests",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceLeave"),
    ...tenantColumns(),
    staffId: publicIdRef("user").nullable(),
    /** annual | sick | unpaid | other */
    kind: p.text(),
    fromDate: p.date(),
    toDate: p.date(),
    /** Whole working days the staff member states. */
    days: p.integer(),
    note: p.text().nullable(),
    /** requested | approved | declined | cancelled */
    state: p.text().default("requested"),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    decisionNote: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** Entitled days per staff member, year and kind. */
export const LeaveBalanceRow = defineEntity({
  name: "LeaveBalanceRow",
  tableName: "workforce_leave_balances",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceLeaveBalance"),
    ...tenantColumns(),
    staffId: publicIdRef("user").nullable(),
    year: p.integer(),
    kind: p.text(),
    entitledDays: p.integer(),
    setBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * One clock-in or clock-out. Append-only: no endpoint updates or deletes a row. The place check
 * keeps only `atVenue` and `distanceM`: never a coordinate, never a trail.
 */
export const ClockEventRow = defineEntity({
  name: "ClockEventRow",
  tableName: "workforce_clock_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceClockEvent"),
    ...tenantColumns(),
    staffId: publicIdRef("user").nullable(),
    shiftId: publicIdRef("workforceShift").nullable(),
    /** in | out */
    kind: p.text(),
    /** own_phone | manager */
    method: p.text(),
    /** Server time the event was accepted. */
    at: ts(),
    /** The time the phone says it saw the moment (an offline marker). */
    phoneSeenAt: ts().nullable(),
    recordedOffline: p.boolean().default(false),
    atVenue: p.boolean().nullable(),
    distanceM: p.integer().nullable(),
    flags: textArray(),
    reason: p.text().nullable(),
    /** The manager, for method `manager`. */
    enteredBy: publicIdRef("user").nullable(),
    /** `{}`, or the presence proof that backed a phone event (`presence.ts` `ClockProof`): ids, the yes and the time. */
    proof: p.json<Record<string, unknown>>().defaultRaw("'{}'"),
    createdAt: ts(),
  },
});

/**
 * A duty task (migration 2; the contract's `WorkforceTaskWire`): on a shift and / or for one staff
 * member. On a shift with nobody named it is for whoever is on the shift. The title is the academy's
 * words and never names a child.
 */
export const TaskRow = defineEntity({
  name: "TaskRow",
  tableName: "workforce_tasks",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceTask"),
    ...tenantColumns(),
    shiftId: publicIdRef("workforceShift").nullable(),
    staffId: publicIdRef("user").nullable(),
    title: p.text(),
    /** YYYY-MM-DD, the academy's local date. */
    dueOn: p.date(),
    /** open | done | cancelled */
    state: p.text().default("open"),
    doneBy: publicIdRef("user").nullable(),
    doneAt: ts().nullable(),
    /** The task template it came from (migration 5), or null. */
    templateId: publicIdRef("workforceTaskTemplate").nullable(),
    /** opening | closing when it is a line of a checklist; null for a plain task. */
    checklist: p.text().nullable(),
    /** The template line it came from (0-based), or null. */
    position: p.integer().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * A task template (migration 5, ACA-937): a named, ordered list of task lines the academy reuses. Kind
 * `tasks` is any set of duty tasks; `opening` / `closing` is one venue's checklist. Applying it writes
 * one duty task per line on a shift. The academy's own words only; never a person or a child.
 */
export const TaskTemplateRow = defineEntity({
  name: "TaskTemplateRow",
  tableName: "workforce_task_templates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceTaskTemplate"),
    ...tenantColumns(),
    name: p.text(),
    /** tasks | opening | closing */
    kind: p.text(),
    venueId: publicIdRef("resource").nullable(),
    items: textArray(),
    archivedAt: ts().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

/**
 * One staff phone bound, or asked to be bound, to a staff account (W5). Only the PUBLIC half of the phone's key is kept, with a
 * short fingerprint; no biometric value. One active phone per person; a manager decides.
 */
export const DeviceRow = defineEntity({
  name: "DeviceRow",
  tableName: "workforce_devices",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceDevice"),
    ...tenantColumns(),
    staffId: publicIdRef("user"),
    label: p.text(),
    /** ios | android */
    platform: p.text(),
    publicKey: p.text(),
    fingerprint: p.text(),
    /** requested | active | rejected | revoked | replaced */
    status: p.text().default("requested"),
    requestedAt: ts(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    decisionNote: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * A one-time presence-proof challenge sent to a person's active bound phone (ACA-1975): 60 seconds, answered once. Deleted with
 * the person on account erasure.
 */
export const PresenceChallengeRow = defineEntity({
  name: "PresenceChallengeRow",
  tableName: "workforce_presence_challenges",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforcePresenceChallenge"),
    ...tenantColumns(),
    staffId: publicIdRef("user"),
    deviceId: publicIdRef("workforceDevice"),
    /** clock_in | clock_out | inspection_visit */
    purpose: p.text(),
    subject: p.text().nullable(),
    nonce: p.text(),
    expiresAt: ts(),
    usedAt: ts().nullable(),
    createdAt: ts(),
  },
});

/**
 * A presence proof (ACA-1975): a bound phone's signed yes / no with the device id and the server's time, or a manager's manual
 * entry (never a yes). Spent once by what it proves. Never the signature, never anything biometric.
 */
export const PresenceProofRow = defineEntity({
  name: "PresenceProofRow",
  tableName: "workforce_presence_proofs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforcePresenceProof"),
    ...tenantColumns(),
    staffId: publicIdRef("user").nullable(),
    /** device | manual */
    method: p.text(),
    verified: p.boolean(),
    deviceId: publicIdRef("workforceDevice").nullable(),
    challengeId: publicIdRef("workforcePresenceChallenge").nullable(),
    /** clock_in | clock_out | inspection_visit */
    purpose: p.text(),
    subject: p.text().nullable(),
    at: ts(),
    recordedBy: publicIdRef("user").nullable(),
    reason: p.text().nullable(),
    spentAt: ts().nullable(),
    spentRef: p.text().nullable(),
    createdAt: ts(),
  },
});

/**
 * A shift handover note left at clock-out (ACA-1507, flag `workforce.handover`): four checks and a
 * short note for the next person. One per person per shift; kept 90 days (`expiresAt`), then the
 * daily purge deletes it. The note never holds a child's health (refused by the server).
 */
export const HandoverRow = defineEntity({
  name: "HandoverRow",
  tableName: "workforce_handovers",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceHandover"),
    ...tenantColumns(),
    shiftId: publicIdRef("workforceShift").nullable(),
    venueId: publicIdRef("resource").nullable(),
    fromStaffId: publicIdRef("user").nullable(),
    /** The next person; null with `toNextShift` = whoever runs the venue's next shift. */
    toStaffId: publicIdRef("user").nullable(),
    /**
     * Sent with no recipient, to the venue's next shift (migration 8). Never set by the erasure, so
     * a named recipient's erased link never re-addresses the handover to the next shift.
     */
    toNextShift: p.boolean().default(false),
    /** The author's clock-out on the shift, when there was one before the handover. */
    clockEventId: publicIdRef("workforceClockEvent").nullable(),
    keysReturned: p.boolean(),
    pickupsDone: p.boolean(),
    issueReported: p.boolean(),
    equipmentBack: p.boolean(),
    note: p.text().nullable(),
    createdAt: ts(),
    expiresAt: ts(),
    readAt: ts().nullable(),
    readBy: publicIdRef("user").nullable(),
  },
});

/**
 * One staff member's status in one academy (ACA-1837): the word they show now with the instant it
 * clears itself, and their own choice to have a status worked out from the schedule and the
 * clock-in. A word is one of four closed words, never free text, never a place. All three of
 * `word`, `setAt` and `clearsAt` are null or none is (the migration enforces it). Nothing worked
 * out is stored. Deleted with the account.
 */
export const StatusRow = defineEntity({
  name: "StatusRow",
  tableName: "workforce_staff_status",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("workforceStatus"),
    ...tenantColumns(),
    staffId: publicIdRef("user"),
    /** on_the_pitch | in_a_session | off_today | at_a_tournament, or null (no word). */
    word: p.text().nullable(),
    setAt: ts().nullable(),
    clearsAt: ts().nullable(),
    autoFromSchedule: p.boolean().default(false),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

export const ENTITIES = [
  ShiftRow,
  TemplateRow,
  TemplateSlotRow,
  AssignmentRow,
  SwapRow,
  AvailabilityRow,
  LeaveRequestRow,
  LeaveBalanceRow,
  ClockEventRow,
  TaskRow,
  TaskTemplateRow,
  DeviceRow,
  PresenceChallengeRow,
  PresenceProofRow,
  HandoverRow,
  StatusRow,
];
export type ShiftEntity = InferEntity<typeof ShiftRow>;
export type TemplateEntity = InferEntity<typeof TemplateRow>;
export type TemplateSlotEntity = InferEntity<typeof TemplateSlotRow>;
export type AssignmentEntity = InferEntity<typeof AssignmentRow>;
export type SwapEntity = InferEntity<typeof SwapRow>;
export type AvailabilityEntity = InferEntity<typeof AvailabilityRow>;
export type LeaveRequestEntity = InferEntity<typeof LeaveRequestRow>;
export type LeaveBalanceEntity = InferEntity<typeof LeaveBalanceRow>;
export type ClockEventEntity = InferEntity<typeof ClockEventRow>;
export type TaskEntity = InferEntity<typeof TaskRow>;
export type TaskTemplateEntity = InferEntity<typeof TaskTemplateRow>;
export type DeviceEntity = InferEntity<typeof DeviceRow>;
export type PresenceChallengeEntity = InferEntity<typeof PresenceChallengeRow>;
export type PresenceProofEntity = InferEntity<typeof PresenceProofRow>;
export type HandoverEntity = InferEntity<typeof HandoverRow>;
export type StatusEntity = InferEntity<typeof StatusRow>;
