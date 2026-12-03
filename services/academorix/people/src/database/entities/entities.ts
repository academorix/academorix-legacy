import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { GuardianAttestationEvidence, TrialVideoConsent } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * people — athletes, guardians, documents, enrollments, transfers, and the enrollment / CRM
 * pipeline (leads, trials, registrations, waitlists, offers). Every table is tenant-owned
 * (RLS ENABLE + FORCE, migrations/1_people.up.sql) except `sweep_schedule`, which holds only
 * tenant ids and due times for the scheduled sweep.
 *
 * Scoped tables (scope_id + scope_path, followed on `scope-changed`):
 *   athletes            the branch of the athlete's first placement (the root while unplaced)
 *   enrollments, transfers, team_refs, trial_sessions, waitlist_entries, offers   the team node
 *   leads, registrations                                                          branch / root
 */

type Consents = Record<string, boolean>;
type ConsentLog = Record<string, { by: string | null; at: string | null }>;
type Communication = { channels: string[]; language: string };
type Money = { amountMinor: number; currency: string };

/** One athlete. Never deleted: archived is a leaver (history, invoices, attendance keep it). */
export const AthleteRow = defineEntity({
  name: "AthleteRow",
  tableName: "athletes",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...scopedColumns(),
    firstName: p.text(),
    lastName: p.text(),
    dateOfBirth: p.date(),
    gender: p.text(),
    photoUrl: p.text().nullable(),
    /** The chosen character avatar: preset ids only (`parseAvatarConfig`); null = default. */
    avatar: p.json<Record<string, unknown>>().nullable(),
    /** Who saved the current choice (a guardian or the athlete themself); null with no choice (ACA-3346). */
    avatarChosenByUserId: publicIdRef("user").nullable(),
    /** When the current choice was saved; set and cleared with `avatarChosenByUserId`. */
    avatarChosenAt: p.datetime().columnType("timestamptz").nullable(),
    status: p.text(),
    personId: publicIdRef("person").nullable(),
    medicalNotes: p.text().nullable(),
    /** valid | expired | unknown — mirrored from `medical.medical-status-changed`. */
    medicalClearance: p.text().default("unknown"),
    /** The athlete's own login (older athletes), for `self` access. */
    userId: publicIdRef("user").nullable(),
    /** The payer asked for when the first membership was requested (commerce owns the truth). */
    payerUserId: publicIdRef("user").nullable(),
    createdBy: publicIdRef("user").nullable(),
    /** Optimistic lock of the profile fields `updateAthlete` writes; bumped by it alone. */
    version: p.integer().default(0),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** Append-only lifecycle history (suspend / reactivate / archive). */
export const StatusChangeRow = defineEntity({
  name: "StatusChangeRow",
  tableName: "athlete_status_changes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("athleteStatusChange"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    fromStatus: p.text(),
    toStatus: p.text(),
    action: p.text(),
    reason: p.text().nullable(),
    at: p.datetime().columnType("timestamptz"),
    byUserId: publicIdRef("user").nullable(),
    byName: p.text(),
  },
});

/** The academy's contact record for a guardian (the identity user is the login). */
export const GuardianRow = defineEntity({
  name: "GuardianRow",
  tableName: "guardians",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    firstName: p.text(),
    lastName: p.text(),
    email: p.text(),
    phone: p.text().nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** Guardian ↔ athlete: relationship, contact order, consents (with who/when), preferences. */
export const GuardianLinkRow = defineEntity({
  name: "GuardianLinkRow",
  tableName: "guardian_links",
  filters: tenantFilters(),
  properties: {
    ...tenantColumns(),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    relationship: p.text(),
    isPrimary: p.boolean(),
    order: p.integer().fieldName("contact_order"),
    consents: p.json<Consents>(),
    consentLog: p.json<ConsentLog>(),
    custodyNote: p.text().nullable(),
    /**
     * The academy's record under its custody notes (ACA-2776, migration 29): false when this
     * guardian holds no parental authority, so they can't help the child back into their own
     * login. Staff set it; true for every existing link.
     */
    parentalAuthority: p.boolean().fieldName("parental_authority").default(true),
    canPickUp: p.boolean(),
    communication: p.json<Communication>(),
    /**
     * pending_claim | pending_confirmation | active | suspended | former | ended — only `active`
     * grants family access (spec 052; see core.ts `newLinkStatus`). `former`: the athlete turned 18
     * and took over (ACA-2775, handover.ts). `ended`: the person's access to the academy ended
     * (ACA-2769 b1, member-access-end.ts); kept for the record, grants nothing.
     */
    status: p.text(),
    /**
     * What an athlete who took over gave this former guardian back (`payments`; `everything` makes
     * the link `active` again). Empty for every other link (migration 28).
     */
    shared: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
    /**
     * ACA-2769 b1 (migration 32): when an `ended` link ended, who ended it (the actor of the
     * removal) and the cause category (removed | left | deprovisioned | account_deleted,
     * migration 33). Kept after a later
     * re-link as the record of the last end; null for a link that never ended.
     */
    endedAt: p.datetime().columnType("timestamptz").nullable(),
    endedBy: publicIdRef("user").nullable(),
    endCause: p.text().nullable(),
  },
});

/**
 * An invite to claim one or more children (spec 052). Only the token's SHA-256 is stored.
 * `athleteIds` holds row uuids (toPublicId("athlete", …) at the boundary).
 */
export const FamilyInviteRow = defineEntity({
  name: "FamilyInviteRow",
  tableName: "family_invites",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("familyInvite"),
    ...tenantColumns(),
    /** guardian | athlete_self */
    kind: p.text(),
    athleteIds: p.array().columnType("uuid[]"),
    guardianUserId: publicIdRef("user"),
    guardianEmail: p.text(),
    /** email | paper | sms (`sms`: a guardian's help, by text only to the athlete's verified number, ACA-2776) */
    channel: p.text(),
    tokenHash: p.text(),
    expiresAt: p.datetime().columnType("timestamptz"),
    /**
     * held | awaiting_approval | awaiting_readmission | sent | accepted | revoked | expired.
     * `awaiting_approval`: a minor's own-login invite staff sent, waiting for a guardian's yes
     * (ACA-2775, own-login-invites.ts). `awaiting_readmission`: a guardian invite for a person whose
     * access to the academy ended, waiting for staff to confirm their return (ACA-2769 b1).
     */
    status: p.text(),
    resendCount: p.integer(),
    resendDay: p.date().nullable(),
    paperReason: p.text().nullable(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
    acceptedAt: p.datetime().columnType("timestamptz").nullable(),
    revokedAt: p.datetime().columnType("timestamptz").nullable(),
    /** The guardian who said yes to a minor's own-login invite, and when (ACA-2775). */
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: p.datetime().columnType("timestamptz").nullable(),
    /**
     * ACA-2550 (migration 30): the invitee's 18+ and authority attestation, set when they accepted
     * a guardian invite (who, when, text version); null before that, for an own-login invite, or
     * when none was given while `people.guardianAttestation` was off.
     */
    guardianAttestation: p.json<GuardianAttestationEvidence>().nullable(),
    /**
     * ACA-2769 b1 (migration 32): an invite made while the person's return was held carries the
     * earlier end's time and category (shown to staff as a date and a category only), and who on the
     * staff confirmed the return and when. Null on every other invite.
     */
    readmissionEndedAt: p.datetime().columnType("timestamptz").nullable(),
    readmissionCause: p.text().nullable(),
    readmissionConfirmedBy: publicIdRef("user").nullable(),
    readmissionConfirmedAt: p.datetime().columnType("timestamptz").nullable(),
  },
});

/**
 * The 18th-birthday handover job's record (ACA-2775, handover.ts): one row per athlete and stage
 * (`notice` | `handed_over`), so a rerun never tells anyone twice or flips twice. `completedAt` is
 * set once the notices and events after the commit went out. `formerGuardianIds` holds user row
 * uuids (toPublicId("user", …) at the boundary).
 */
export const AthleteHandoverRow = defineEntity({
  name: "AthleteHandoverRow",
  tableName: "athlete_handovers",
  filters: tenantFilters(),
  properties: {
    ...tenantColumns(),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    stage: p.text().primary(),
    academyDay: p.date(),
    formerGuardianIds: p.array().columnType("uuid[]").defaultRaw("'{}'"),
    createdAt: p.datetime().columnType("timestamptz"),
    completedAt: p.datetime().columnType("timestamptz").nullable(),
  },
});

/** Global by design (ids only): which academy holds an invite for which user. */
export const FamilyInviteInboxRow = defineEntity({
  name: "FamilyInviteInboxRow",
  tableName: "family_invite_inbox",
  properties: {
    inviteId: publicIdPk("familyInvite").fieldName("invite_id"),
    tenantId: publicIdRef("tenant"),
    userId: publicIdRef("user"),
  },
});

/** A document record (the file arrives with Documents & Media). The number is never returned. */
export const DocumentRow = defineEntity({
  name: "DocumentRow",
  tableName: "athlete_documents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("document"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    type: p.text(),
    label: p.text().nullable(),
    number: p.text().nullable(),
    issuedOn: p.date().nullable(),
    expiresOn: p.date().nullable(),
    verifiedBy: publicIdRef("user").nullable(),
    verifiedByName: p.text().nullable(),
    verifiedAt: p.datetime().columnType("timestamptz").nullable(),
    uploadedBy: publicIdRef("user"),
    uploadedByName: p.text(),
    uploadedAt: p.datetime().columnType("timestamptz"),
    fileId: p.text().nullable(),
    rejectedBy: publicIdRef("user").nullable(),
    rejectedAt: p.datetime().columnType("timestamptz").nullable(),
    rejectionReason: p.text().nullable(),
    archivedAt: p.datetime().columnType("timestamptz").nullable(),
    /** Set when a new copy replaced this record (it is archived at the same time). */
    replacedById: publicIdRef("document").nullable(),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** A placement on a team for a season. Never deleted: ending sets ended_on + end_reason. */
export const EnrollmentRow = defineEntity({
  name: "EnrollmentRow",
  tableName: "enrollments",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("enrollment"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    seasonId: publicIdRef("season"),
    sportKey: p.text(),
    squadRole: p.text(),
    jerseyNumber: p.integer().nullable(),
    startedOn: p.date(),
    endedOn: p.date().nullable(),
    endReason: p.text().nullable(),
    transferId: publicIdRef("transfer").nullable(),
    attributeSetVersion: p.integer(),
    attributes: p.json<Record<string, number | string | boolean>>(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** team → team or branch → branch; requested → approved → completed (or rejected / cancelled). */
export const TransferRow = defineEntity({
  name: "TransferRow",
  tableName: "transfers",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("transfer"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    fromEnrollmentId: publicIdRef("enrollment"),
    fromTeamId: publicIdRef("team"),
    toTeamId: publicIdRef("team"),
    fromBranchScopeId: publicIdRef("scope"),
    toBranchScopeId: publicIdRef("scope"),
    effectiveOn: p.date(),
    reason: p.text(),
    carryOver: p.json<{ attributes: boolean; squadRole: boolean; jerseyNumber: boolean }>(),
    status: p.text(),
    requestedBy: publicIdRef("user"),
    requestedByName: p.text(),
    requestedAt: p.datetime().columnType("timestamptz"),
    decidedBy: publicIdRef("user").nullable(),
    decidedByName: p.text().nullable(),
    decidedAt: p.datetime().columnType("timestamptz").nullable(),
    decisionNote: p.text().nullable(),
    completedBy: publicIdRef("user").nullable(),
    completedAt: p.datetime().columnType("timestamptz").nullable(),
    toEnrollmentId: publicIdRef("enrollment").nullable(),
  },
});

/**
 * Local read model of a team (structure owns teams, seasons, age rules, windows; commerce owns
 * plans). Written from `tenancy.team-changed` / `season-changed` / `age-rule-changed` /
 * `window-changed` (the dev seed may still call `people.syncTeam`).
 */
export const TeamRefRow = defineEntity({
  name: "TeamRefRow",
  tableName: "team_refs",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("team"),
    ...scopedColumns(),
    branchScopeId: publicIdRef("scope"),
    branchPath: p.text(),
    branchName: p.text(),
    seasonId: publicIdRef("season"),
    seasonName: p.text(),
    seasonStatus: p.text(),
    name: p.text(),
    sportKey: p.text(),
    ageGroup: p.text(),
    level: p.text(),
    capacity: p.integer(),
    status: p.text(),
    ageRule: p.json<{ cutoff: string; minAge: number | null; maxAge: number }>().nullable(),
    coachUserIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    plan: p.json<{ id: string; name: string; price: Money }>().nullable(),
    registrationWindow: p
      .json<{
        id: string;
        name: string;
        capacity: number | null;
        registered: number;
        closesAt: string;
      }>()
      .nullable(),
    /** The `tenancy.team-changed` revision this row holds (0 = synced by the interim feed). */
    structureRevision: p.integer().default(0),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** Local read model of a trial session (scheduling owns sessions). */
export const TrialSessionRow = defineEntity({
  name: "TrialSessionRow",
  tableName: "trial_sessions",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("event"),
    ...scopedColumns(),
    teamId: publicIdRef("team").nullable(),
    title: p.text(),
    sportKey: p.text(),
    branchName: p.text(),
    venue: p.text(),
    startsAt: p.datetime().columnType("timestamptz"),
    endsAt: p.datetime().columnType("timestamptz"),
    capacity: p.integer(),
    status: p.text(),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** A lead in the acquisition pipeline. */
export const LeadRow = defineEntity({
  name: "LeadRow",
  tableName: "leads",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("lead"),
    ...scopedColumns(),
    stage: p.text(),
    source: p.text(),
    sourceDetail: p.text().nullable(),
    referredByUserId: publicIdRef("user").nullable(),
    referredByName: p.text().nullable(),
    contact: p.json<{
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
      /** The contacts a website family did not prove with the code (SI20); absent = nothing recorded. */
      unverified?: ("email" | "phone")[];
    }>(),
    child: p.json<{ firstName: string; dateOfBirth: string | null }>().nullable(),
    sportKey: p.text().nullable(),
    branchScopeId: publicIdRef("scope").nullable(),
    ownerUserId: publicIdRef("user").nullable(),
    ownerName: p.text().nullable(),
    consent: p.json<{ marketing: boolean; recordedAt: string | null; via: string | null }>(),
    /** What the family answered on the website's registration form (SI20 e); moves to the registration. */
    websiteAnswers: p
      .json<{ key: string | null; version: number | null; answers: Record<string, unknown> }>()
      .nullable(),
    followUpOn: p.date().nullable(),
    lostReason: p.text().nullable(),
    trialBookingId: publicIdRef("trialBooking").nullable(),
    registrationId: publicIdRef("registration").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
    stageChangedAt: p.datetime().columnType("timestamptz"),
  },
});

/** Append-only lead history: notes, calls, stage changes, trial and system entries. */
export const LeadActivityRow = defineEntity({
  name: "LeadActivityRow",
  tableName: "lead_activities",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("leadActivity"),
    ...tenantColumns(),
    leadId: publicIdRef("lead"),
    kind: p.text(),
    body: p.text(),
    at: p.datetime().columnType("timestamptz"),
    byUserId: publicIdRef("user").nullable(),
    byName: p.text().nullable(),
    purpose: p.text().nullable(),
  },
});

/** A child booked onto a trial session (from a lead or a registration). */
export const TrialBookingRow = defineEntity({
  name: "TrialBookingRow",
  tableName: "trial_bookings",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("trialBooking"),
    ...tenantColumns(),
    eventId: publicIdRef("event"),
    leadId: publicIdRef("lead").nullable(),
    registrationId: publicIdRef("registration").nullable(),
    childName: p.text(),
    status: p.text(),
    outcome: p.text().nullable(),
    note: p.text().nullable(),
    bookedAt: p.datetime().columnType("timestamptz"),
    bookedByUserId: publicIdRef("user").nullable(),
  },
});

/** Teams › Trials: a trial session for one team (scoped to the team node). */
export const TrialSlotRow = defineEntity({
  name: "TrialSlotRow",
  tableName: "trial_slots",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("trialSlot"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    venue: p.text(),
    startsAt: p.datetime().columnType("timestamptz"),
    endsAt: p.datetime().columnType("timestamptz"),
    capacity: p.integer(),
    createdByUserId: publicIdRef("user").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
  },
});

/** Teams › Trials: a child invited to a trial session (scope = the slot's team node). */
export const TrialCandidateRow = defineEntity({
  name: "TrialCandidateRow",
  tableName: "trial_candidates",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("trialCandidate"),
    ...scopedColumns(),
    slotId: publicIdRef("trialSlot"),
    teamId: publicIdRef("team"),
    child: p.json<{ firstName: string; lastName: string; dateOfBirth: string; gender: string }>(),
    guardian: p.json<{
      firstName: string;
      lastName: string;
      email: string;
      phone: string | null;
    }>(),
    source: p.text().nullable(),
    status: p.text(),
    decision: p.text().nullable(),
    note: p.text().nullable(),
    registrationId: publicIdRef("registration").nullable(),
    invitedAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
    /** Trial-day video (video.trialDay, migration 16): the recorded consent; null = never asked. */
    videoConsent: p.json<TrialVideoConsent>().nullable(),
  },
});

/** A family's request for a place. */
export const RegistrationRow = defineEntity({
  name: "RegistrationRow",
  tableName: "registrations",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("registration"),
    ...scopedColumns(),
    channel: p.text(),
    status: p.text(),
    submittedAt: p.datetime().columnType("timestamptz"),
    child: p.json<{
      firstName: string;
      lastName: string;
      dateOfBirth: string;
      gender: string;
      medicalNotes?: string | null;
    }>(),
    athleteId: publicIdRef("athlete").nullable(),
    guardian: p.json<{
      userId: string | null;
      firstName: string;
      lastName: string;
      email: string;
      phone: string | null;
    }>(),
    sportKey: p.text(),
    preferredTeamId: publicIdRef("team").nullable(),
    windowId: p.text().nullable(),
    marketingConsent: p.boolean(),
    message: p.text().nullable(),
    /** Row 15.25: a referral code, canonical, only for a family new to the academy. */
    referralCode: p.text().nullable(),
    /** Row 12.37: the academy's own questions — the form key + version answered, and the answers. */
    formKey: p.text().nullable(),
    formVersion: p.integer().nullable(),
    formAnswers: p.json<Record<string, unknown>>().nullable(),
    leadId: publicIdRef("lead").nullable(),
    decidedAt: p.datetime().columnType("timestamptz").nullable(),
    decidedByUserId: publicIdRef("user").nullable(),
    declineReason: p.text().nullable(),
    result: p
      .json<{
        athleteId: string | null;
        teamId: string | null;
        enrollmentId: string | null;
        invoiceId: string | null;
        waitlistEntryId: string | null;
      }>()
      .nullable(),
    /**
     * ACA-1912 (migration 26): what people knows about the request's kit (`KitState` in
     * `../../modules/crm/actions/registration-kit-rules.ts`). The column defaults to NULL (unknown); the create path sets
     * `none` explicitly. Only the create writes it through the ORM: the hand-out and its settle
     * move it with conditional SQL (`../../modules/crm/actions/registration-kit-outbox.ts`), and a decision reads it
     * under the row lock, never from this property.
     */
    kitState: p.text().nullable(),
    /**
     * ACA-2550 (migration 30): the requesting guardian's 18+ and authority attestation (who, when,
     * text version), written with the request; null for the front desk, older rows, or none given
     * while `people.guardianAttestation` was off.
     */
    guardianAttestation: p.json<GuardianAttestationEvidence>().nullable(),
  },
});

/** One place in a team's queue. */
export const WaitlistEntryRow = defineEntity({
  name: "WaitlistEntryRow",
  tableName: "waitlist_entries",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("waitlistEntry"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    windowId: p.text().nullable(),
    registrationId: publicIdRef("registration").nullable(),
    athleteId: publicIdRef("athlete").nullable(),
    child: p.json<{ firstName: string; lastName: string; dateOfBirth: string; gender?: string }>(),
    guardianUserId: publicIdRef("user"),
    guardianName: p.text(),
    priority: p.text(),
    status: p.text(),
    joinedAt: p.datetime().columnType("timestamptz"),
    offerId: publicIdRef("offer").nullable(),
    note: p.text().nullable(),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** A held place with a deadline. */
export const OfferRow = defineEntity({
  name: "OfferRow",
  tableName: "offers",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("offer"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    waitlistEntryId: publicIdRef("waitlistEntry").nullable(),
    registrationId: publicIdRef("registration").nullable(),
    athleteId: publicIdRef("athlete").nullable(),
    child: p.json<{ firstName: string; lastName: string; dateOfBirth: string; gender?: string }>(),
    guardianUserId: publicIdRef("user"),
    guardianName: p.text(),
    origin: p.text(),
    planId: publicIdRef("plan").nullable(),
    status: p.text(),
    sentAt: p.datetime().columnType("timestamptz"),
    expiresAt: p.datetime().columnType("timestamptz"),
    decidedAt: p.datetime().columnType("timestamptz").nullable(),
    decidedByUserId: publicIdRef("user").nullable(),
    reason: p.text().nullable(),
    invoiceId: publicIdRef("invoice").nullable(),
    enrollmentId: publicIdRef("enrollment").nullable(),
    /** The first invoice's pay link, from `commerce.invoice-issued-for-registration`. */
    payLink: p
      .json<{
        invoiceId: string;
        number: string;
        amountDue: Money;
        status: string;
        path: string;
      }>()
      .nullable(),
  },
});

/** The tenant's root scope node (from `scope-changed`, or filled on first use). */
export const TenantRootRow = defineEntity({
  name: "TenantRootRow",
  tableName: "tenant_roots",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    scopeId: publicIdRef("scope"),
    path: p.text(),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * Global by design: which tenants the scheduled sweep must visit and when (tenant ids and
 * timestamps only, no tenant data). The sweep enters each due tenant with withTenant.
 */
export const SweepScheduleRow = defineEntity({
  name: "SweepScheduleRow",
  tableName: "sweep_schedule",
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    dueAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * ACA-2584 (CTO ruling, FIG-88): the Consent Centre's current answer per athlete for the kinds
 * people used to keep on guardian links (photo, emergency_treatment, transport), mirrored from
 * safety's `consent-changed` and the guardian's own write. people never decides a consent here.
 */
export const AthleteConsentRow = defineEntity({
  name: "AthleteConsentRow",
  tableName: "athlete_consents",
  filters: tenantFilters(),
  properties: {
    ...tenantColumns(),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    kind: p.text().primary(),
    /** The answer in force when announced (ACA-1883), never the raw yes. */
    granted: p.boolean(),
    /** When an in-force yes stops counting on its own (end of a photo grace); null: no end. */
    inForceUntil: p.datetime().columnType("timestamptz").nullable(),
    /** person | paper | paper_legacy */
    basis: p.text(),
    decidedAt: p.datetime().columnType("timestamptz"),
    byUser: publicIdRef("user").nullable(),
    /**
     * D1 (ACA-2584): the latest decision on record when announced, and when safety read the
     * answer. The mirror keeps the greater (decisions_through, resolved_at), never the newer
     * `decidedAt` (a standing guardian no can be older than the desk yes it outranks).
     */
    decisionsThrough: p.datetime().columnType("timestamptz").nullable(),
    resolvedAt: p.datetime().columnType("timestamptz").nullable(),
    /** R4: a migrated tick nobody's name was recorded with: "Recorded by the academy, not confirmed". */
    unattributed: p.boolean().default(false),
    /** R2: a paper form received after a guardian's own no, waiting for the guardian to confirm. */
    pendingPaper: p.boolean().default(false),
    updatedAt: p.datetime().columnType("timestamptz").defaultRaw("now()"),
  },
});

/** The academies whose staff-recorded consents were handed to the Consent Centre (once). */
export const ConsentLegacyExportRow = defineEntity({
  name: "ConsentLegacyExportRow",
  tableName: "consent_legacy_exports",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    exportedAt: p.datetime().columnType("timestamptz"),
    rowCount: p.integer(),
  },
});

/**
 * One athlete-import run that created athletes (row MS-1e / ACA-688): who ran it, when, and the athlete ids it created, so the run can
 * be undone. Ids only; no name or contact is kept here.
 */
export const ImportBatchRow = defineEntity({
  name: "ImportBatchRow",
  tableName: "import_batches",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("importBatch"),
    ...tenantColumns(),
    kind: p.text(),
    runKey: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: p.datetime().columnType("timestamptz"),
    status: p.text(),
    createdIds: p.json<string[]>(),
    undoneAt: p.datetime().columnType("timestamptz").nullable(),
    undoneBy: publicIdRef("user").nullable(),
  },
});

export const PEOPLE_ENTITIES = [
  ImportBatchRow,
  AthleteRow,
  StatusChangeRow,
  GuardianRow,
  GuardianLinkRow,
  FamilyInviteRow,
  FamilyInviteInboxRow,
  AthleteHandoverRow,
  DocumentRow,
  EnrollmentRow,
  TransferRow,
  TeamRefRow,
  TrialSessionRow,
  LeadRow,
  LeadActivityRow,
  TrialBookingRow,
  TrialSlotRow,
  TrialCandidateRow,
  RegistrationRow,
  WaitlistEntryRow,
  OfferRow,
  TenantRootRow,
  SweepScheduleRow,
  AthleteConsentRow,
  ConsentLegacyExportRow,
];

export type Athlete = InferEntity<typeof AthleteRow>;
export type GuardianLinkEntity = InferEntity<typeof GuardianLinkRow>;
export type AthleteConsentEntity = InferEntity<typeof AthleteConsentRow>;
export type FamilyInviteEntity = InferEntity<typeof FamilyInviteRow>;
export type AthleteHandoverEntity = InferEntity<typeof AthleteHandoverRow>;
export type GuardianEntity = InferEntity<typeof GuardianRow>;
export type DocumentEntity = InferEntity<typeof DocumentRow>;
export type EnrollmentEntity = InferEntity<typeof EnrollmentRow>;
export type TransferEntity = InferEntity<typeof TransferRow>;
export type TeamRef = InferEntity<typeof TeamRefRow>;
export type TrialSessionEntity = InferEntity<typeof TrialSessionRow>;
export type LeadEntity = InferEntity<typeof LeadRow>;
export type LeadActivityEntity = InferEntity<typeof LeadActivityRow>;
export type TrialBookingEntity = InferEntity<typeof TrialBookingRow>;
export type TrialSlotEntity = InferEntity<typeof TrialSlotRow>;
export type TrialCandidateEntity = InferEntity<typeof TrialCandidateRow>;
export type RegistrationEntity = InferEntity<typeof RegistrationRow>;
export type WaitlistEntryEntity = InferEntity<typeof WaitlistEntryRow>;
export type OfferEntity = InferEntity<typeof OfferRow>;
