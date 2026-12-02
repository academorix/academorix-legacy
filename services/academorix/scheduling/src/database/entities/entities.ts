import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { OccurrenceException, RatioRule, RsvpSettings } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * scheduling's tables. Sessions (`events`) belong to their team's scope node; resources to
 * their branch's node. Read models (teams, rosters, person links, ratio rules, facility
 * occupancy) are fed by their owners through internal endpoints / events and are never
 * written from request input.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export interface TeamCoachJson {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  /** head_coach | coach | assistant */
  role: string;
}

/** Read model: a team IS a scope node — its id and scope_id are the same UUID (tea_ / scp_). */
export const TeamRow = defineEntity({
  name: "TeamRow",
  tableName: "teams",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("team"),
    ...scopedColumns(),
    name: p.text(),
    sportKey: p.text(),
    ageGroup: p.text().nullable(),
    branchScopeId: publicIdRef("scope").nullable(),
    branchName: p.text(),
    /** Public staff ids (`stf_…`), head coach first. */
    coachStaffIds: textArray(),
    status: p.text(),
    /** Team level (Grassroots / Development / Elite …) from `tenancy.team-changed`. */
    level: p.text().default(""),
    /** The team's coaches from `tenancy.team-changed`, head coach first (names for detail + board). */
    coaches: p.json<TeamCoachJson[]>().defaultRaw("'[]'"),
    /** Team capacity limits (max athletes, max trialists, min attendance). */
    capacity: p
      .json<{
        maxAthletes: number | null;
        maxTrialists: number | null;
        minAttendance: number | null;
      } | null>()
      .nullable(),
    structureRevision: p.integer().default(0),
    updatedAt: ts(),
  },
});

/** Read model: who is on a team's active roster (names for squads, boards and feeds). */
export const RosterRow = defineEntity({
  name: "RosterRow",
  tableName: "roster_members",
  filters: tenantFilters(),
  properties: {
    teamId: publicIdPk("team").fieldName("team_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    firstName: p.text(),
    lastName: p.text(),
    dateOfBirth: p.text().nullable(),
    enrollmentId: p.text().nullable(),
    jerseyNumber: p.integer().nullable(),
    position: p.text().nullable(),
    /** eligible | ineligible (medical clearance expired) | null = unknown. */
    eligibility: p.text().nullable(),
    /** Squad role: captain | vice_captain | trialist | member. */
    role: p.text().default("member"),
    updatedAt: ts(),
  },
});

/**
 * Read model: a user's relationship to an athlete (guardian / self) or a staff record
 * (staff). Resolves the `own-children` and `self` conditions and "my" views.
 */
export const PersonLinkRow = defineEntity({
  name: "PersonLinkRow",
  tableName: "person_links",
  filters: tenantFilters(),
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    relation: p.text().primary(),
    targetId: p.text().primary(),
    ...tenantColumns(),
    updatedAt: ts(),
  },
});

/** A venue, hall, court, pitch, pool, lane or coach lane; children are booked with parents. */
export const ResourceRow = defineEntity({
  name: "ResourceRow",
  tableName: "resources",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("resource"),
    ...scopedColumns(),
    kind: p.text(),
    name: p.text(),
    parentId: publicIdRef("resource").nullable(),
    capacity: p.integer().nullable(),
    shared: p.boolean(),
    staffId: publicIdRef("staff").nullable(),
    sportKeys: textArray(),
    sortOrder: p.integer(),
    location: p.json<{ lat: number; lng: number } | null>().nullable(),
    /** ACA-706: a venue's fil_… of its `venue_picture` upload (never bytes or a URL). */
    pictureFileId: p.text().nullable(),
    archivedAt: ts().nullable(),
    version: p.integer(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export interface SeasonWindow {
  seasonId: string | null;
  name: string;
  startsOn: string;
  endsOn: string;
}

/** Read model: safety's supervision-ratio rules for the tenant (defaults until safety syncs). */
export const RatioRulesRow = defineEntity({
  name: "RatioRulesRow",
  tableName: "ratio_rules",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    rules: p.json<RatioRule[]>(),
    updatedAt: ts(),
  },
});

/** A recurring series (RRULE expanded in the academy's wall time). */
export const SeriesRow = defineEntity({
  name: "SeriesRow",
  tableName: "series",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("series"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    kind: p.text(),
    title: p.text(),
    timeZone: p.text(),
    startLocal: p.text(),
    durationMinutes: p.integer(),
    rrule: p.text(),
    resourceIds: textArray(),
    coachStaffIds: textArray(),
    skipBreaks: p.boolean(),
    exceptions: p.json<Record<string, OccurrenceException>>().defaultRaw("'{}'"),
    rsvp: p.json<RsvpSettings>(),
    version: p.integer(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** One session (a one-off, or a materialised occurrence of a series). */
export const EventRow = defineEntity({
  name: "EventRow",
  tableName: "events",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("event"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    branchScopeId: publicIdRef("scope").nullable(),
    sportKey: p.text(),
    kind: p.text(),
    status: p.text(),
    title: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    meetAt: ts().nullable(),
    /** Coach Studio: the attached session plan / lineup (studio ids). */
    sessionPlanId: p.text().nullable(),
    lineupId: p.text().nullable(),
    venue: p.text(),
    notes: p.text().nullable(),
    cancelReason: p.text().nullable(),
    seriesId: publicIdRef("series").nullable(),
    occurrenceKey: p.text().nullable(),
    resourceIds: textArray(),
    coachStaffIds: textArray(),
    /** The competition fixture a match event mirrors (`fixture-changed`). */
    fixtureId: p.text().nullable(),
    homeAway: p.text().nullable(),
    /** Spec 058: seats for bookings (null = no limit); only a `bookable` session takes them. */
    capacity: p.integer().nullable(),
    bookable: p.boolean().default(false),
    version: p.integer(),
    lastChasedAt: ts().nullable(),
    /** Spec 057 V.41: the one automatic smart RSVP reminder went out (smart-reminder.ts). */
    autoRemindedAt: ts().nullable(),
    /** History import (J2): the session's id in the old system; unique per tenant. */
    externalId: p.text().nullable(),
    /** Set when the session was loaded as history: it was never announced to anyone. */
    importedAt: ts().nullable(),
    /** ACA-706: fil_… of the session's `event_picture` upload (never bytes or a URL). */
    pictureFileId: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** An invitation + answer (RSVP state machine, optimistic lock on `version`). */
export const RsvpRow = defineEntity({
  name: "RsvpRow",
  tableName: "rsvps",
  filters: scopedFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...scopedColumns(),
    status: p.text(),
    note: p.text().nullable(),
    respondedBy: publicIdRef("user").nullable(),
    respondedAt: ts().nullable(),
    version: p.integer(),
  },
});

/** An ICS subscription (tenant-owned half; the token hash lives in the global `feed_tokens`). */
export const FeedRow = defineEntity({
  name: "FeedRow",
  tableName: "calendar_feeds",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("calendarFeed"),
    ...tenantColumns(),
    ownerKind: p.text(),
    ownerId: p.text(),
    label: p.text(),
    createdBy: publicIdRef("user"),
    tokenHint: p.text(),
    createdAt: ts(),
    revokedAt: ts().nullable(),
    lastFetchedAt: ts().nullable(),
  },
});

/**
 * Global by design: resolves a public feed URL to its tenant before any tenant is set.
 * Holds no PII — the feed id, its tenant, the SHA-256 of the token and the revocation time.
 */
export const FeedTokenRow = defineEntity({
  name: "FeedTokenRow",
  tableName: "feed_tokens",
  properties: {
    feedId: publicIdPk("calendarFeed").fieldName("feed_id"),
    tenantId: publicIdRef("tenant"),
    tokenHash: p.text(),
    revokedAt: ts().nullable(),
  },
});

/** A busy interval synced from a coach's own calendar — times only, never a title. */
export const BusyRow = defineEntity({
  name: "BusyRow",
  tableName: "busy_blocks",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    provider: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    /** An availability exception's reason (leave | tournament | other); null otherwise. */
    reason: p.text().nullable(),
  },
});

/** Read model: facility bookings + blocks (from facilities' events) the engine must respect. */
export const FacilitySlotRow = defineEntity({
  name: "FacilitySlotRow",
  tableName: "facility_slots",
  filters: tenantFilters(),
  properties: {
    id: p.text().primary(),
    ...tenantColumns(),
    kind: p.text(),
    resourceId: publicIdRef("resource"),
    title: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    headcount: p.integer(),
    live: p.boolean(),
    updatedAt: ts(),
  },
});

/** A coach's private-session availability (weekly, branch-local) and hourly rate. */
export interface WeeklyWindowJson {
  weekday: number;
  from: string;
  to: string;
}

export const PrivateCoachRow = defineEntity({
  name: "PrivateCoachRow",
  tableName: "private_coach_profiles",
  filters: tenantFilters(),
  properties: {
    staffId: publicIdPk("staff").fieldName("staff_id"),
    ...tenantColumns(),
    availability: p.json<WeeklyWindowJson[]>().defaultRaw("'[]'"),
    hourlyRateMinor: p.bigint("number"),
    currency: p.text(),
    updatedBy: publicIdRef("user").nullable(),
    updatedAt: ts(),
  },
});

/** One commerce order a priced private session placed (refs only; commerce owns the money). */
export interface PrivateOrderJson {
  externalRef: string;
  athleteId: string;
  payerUserId: string;
  amountMinor: number;
}

/** A 1:1 / small-group private session on the coach's branch node. */
export const PrivateBookingRow = defineEntity({
  name: "PrivateBookingRow",
  tableName: "private_bookings",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("privateBooking"),
    ...scopedColumns(),
    staffId: publicIdRef("staff"),
    athleteIds: textArray(),
    startsAt: ts(),
    endsAt: ts(),
    venue: p.text(),
    status: p
      .text()
      .comment(
        "requested | proposed | booked | cancelled | no_show (completed is derived from ends_at)",
      ),
    priceMinor: p.bigint("number").nullable(),
    currency: p.text().nullable(),
    orders: p.json<PrivateOrderJson[]>().defaultRaw("'[]'"),
    note: p.text().nullable(),
    cancelReason: p.text().nullable(),
    lateCancel: p.boolean().default(false),
    /** A family request's preferred start times (ISO, earliest first); [] for a staff booking. */
    preferredSlots: p.json<string[]>().defaultRaw("'[]'"),
    noShowBy: publicIdRef("user").nullable(),
    idempotencyKey: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A seat on a bookable session for one athlete (spec 058 E.11), on the session's team node. */
export const SessionBookingRow = defineEntity({
  name: "SessionBookingRow",
  tableName: "session_bookings",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("sessionBooking"),
    ...scopedColumns(),
    eventId: publicIdRef("event"),
    athleteId: publicIdRef("athlete"),
    /** booked | cancelled */
    status: p.text(),
    cancelReason: p.text().nullable(),
    idempotencyKey: p.text(),
    bookedBy: publicIdRef("user"),
    cancelledBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    cancelledAt: ts().nullable(),
  },
});

/** Spec 058 E.39: a place in a full session's waitlist; an offer holds a seat until it expires. */
export const SessionWaitlistRow = defineEntity({
  name: "SessionWaitlistRow",
  tableName: "session_waitlist",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("sessionWaitlist"),
    ...scopedColumns(),
    eventId: publicIdRef("event"),
    athleteId: publicIdRef("athlete"),
    /** waiting | offered | accepted | declined | expired | left */
    status: p.text(),
    joinedBy: publicIdRef("user"),
    paygAuthorized: p.boolean().default(false),
    idempotencyKey: p.text(),
    offerExpiresAt: ts().nullable(),
    heldBookingId: publicIdRef("sessionBooking").nullable(),
    bookingId: publicIdRef("sessionBooking").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * One import run that wrote rows (row MS-1e): the ids it created, so an undo can take exactly those out again. Ids only: no name,
 * title or value is kept here.
 */
export const ImportBatchRow = defineEntity({
  name: "ImportBatchRow",
  tableName: "import_batches",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("importBatch"),
    ...tenantColumns(),
    kind: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    status: p.text(),
    createdIds: p.json<string[]>(),
    undoneAt: ts().nullable(),
    undoneBy: publicIdRef("user").nullable(),
    removedIds: p.json<{ id: string; scopePath: string }[]>().nullable(),
    publishedAt: ts().nullable(),
  },
});

export const ENTITIES = [
  TeamRow,
  RosterRow,
  PersonLinkRow,
  ResourceRow,
  RatioRulesRow,
  SeriesRow,
  EventRow,
  RsvpRow,
  FeedRow,
  FeedTokenRow,
  BusyRow,
  FacilitySlotRow,
  PrivateCoachRow,
  PrivateBookingRow,
  SessionBookingRow,
  SessionWaitlistRow,
  ImportBatchRow,
];

export type Team = InferEntity<typeof TeamRow>;
export type Roster = InferEntity<typeof RosterRow>;
export type Resource = InferEntity<typeof ResourceRow>;
export type Series = InferEntity<typeof SeriesRow>;
export type Event = InferEntity<typeof EventRow>;
export type SessionWaitlist = InferEntity<typeof SessionWaitlistRow>;
export type Rsvp = InferEntity<typeof RsvpRow>;
export type Feed = InferEntity<typeof FeedRow>;
export type PrivateCoach = InferEntity<typeof PrivateCoachRow>;
export type PrivateBooking = InferEntity<typeof PrivateBookingRow>;
export type SessionBooking = InferEntity<typeof SessionBookingRow>;
