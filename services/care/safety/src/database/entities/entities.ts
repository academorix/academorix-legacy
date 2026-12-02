import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import type { RtpPlan, SafeguardingNote } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * safety's tables. Everything is tenant-owned (RLS + the ORM tenant filter). The read model
 * (athletes, guardians, teams, staff, directory, DSL rota) is written only by the internal sync
 * endpoints and people's events — never from a public request body.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

// --- read model ---------------------------------------------------------------------------------

export const AthleteRow = defineEntity({
  name: "AthleteRow",
  tableName: "athletes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...tenantColumns(),
    scopePath: p.text(),
    firstName: p.text(),
    lastName: p.text(),
    dateOfBirth: p.text(),
    photoUrl: p.text().nullable(),
    status: p.text(),
    athleteUserId: publicIdRef("user").nullable(),
    /** The erased member whose own login this row had (account erasure); read by medical's erasure. */
    erasedLoginUserId: publicIdRef("user").nullable(),
    medicalAlert: p.boolean().default(false),
    /** The people snapshot seq last applied (athlete-updated `sourceSeq`); null = none yet. */
    sourceSeq: p.bigint("number").nullable(),
    updatedAt: ts(),
  },
});

export const GuardianRow = defineEntity({
  name: "GuardianRow",
  tableName: "athlete_guardians",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    isPrimary: p.boolean(),
    updatedAt: ts(),
  },
});

export const AthleteTeamRow = defineEntity({
  name: "AthleteTeamRow",
  tableName: "athlete_teams",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    teamId: publicIdPk("team").fieldName("team_id"),
    ...tenantColumns(),
    teamName: p.text(),
    teamPath: p.text(),
    updatedAt: ts(),
  },
});

export const DirectoryRow = defineEntity({
  name: "DirectoryRow",
  tableName: "directory",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    name: p.text(),
    kind: p.text(),
    office: p.boolean().default(false),
    updatedAt: ts(),
  },
});

export const StaffRow = defineEntity({
  name: "StaffRow",
  tableName: "staff",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("staff"),
    ...tenantColumns(),
    userId: publicIdRef("user").nullable(),
    name: p.text(),
    title: p.text(),
    teamIds: textArray(),
    assignmentBlocked: p.text().nullable(),
    updatedAt: ts(),
  },
});

export const DslRow = defineEntity({
  name: "DslRow",
  tableName: "dsl_rota",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    name: p.text(),
    updatedAt: ts(),
  },
});

// --- pickup -------------------------------------------------------------------------------------

export const AuthorisationRow = defineEntity({
  name: "AuthorisationRow",
  tableName: "pickup_authorisations",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("pickupAuthorisation"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    name: p.text(),
    relationship: p.text(),
    phone: p.text().nullable(),
    photoRef: p.text().nullable(),
    isGuardian: p.boolean(),
    guardianUserId: publicIdRef("user").nullable(),
    validFrom: p.text(),
    validUntil: p.text().nullable(),
    days: p.json<number[] | null>().nullable(),
    addedBy: publicIdRef("user"),
    addedAt: ts(),
    revokedAt: ts().nullable(),
    /**
     * ACA-2769: the guardian who added this person lost their link to the child; off the desk list,
     * codes refused, photo not served, until a remaining guardian confirms them again.
     */
    suspendedAt: ts().nullable(),
  },
});

/**
 * ACA-2769: the last `guardian-linked` seq applied per child and guardian (people's
 * `athletes.facts_seq`, commit-ordered). An older or equal event is ignored, so a stale "linked"
 * can't re-link a removed guardian or un-revoke their pickup row; `linked` false is the tombstone
 * an add-only snapshot (athlete-registered) respects. No athlete foreign key: an "unlinked" that
 * arrives before the athlete is still recorded.
 */
export const GuardianLinkVersionRow = defineEntity({
  name: "GuardianLinkVersionRow",
  tableName: "guardian_link_versions",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    seq: p.bigint("number").nullable(),
    linked: p.boolean(),
    updatedAt: ts(),
  },
});

export const CodeRow = defineEntity({
  name: "CodeRow",
  tableName: "pickup_codes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("pickupCode"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    authorisationId: publicIdRef("pickupAuthorisation").nullable(),
    codeHash: p.text(),
    codeHint: p.text(),
    issuedBy: publicIdRef("user"),
    issuedAt: ts(),
    expiresAt: ts(),
    usedAt: ts().nullable(),
    cancelledAt: ts().nullable(),
  },
});

export const PickupEventRow = defineEntity({
  name: "PickupEventRow",
  tableName: "pickup_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("pickupEvent"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    eventId: publicIdRef("event").nullable(),
    eventTitle: p.text().nullable(),
    outcome: p.text(),
    method: p.text(),
    collectorName: p.text(),
    authorisationId: publicIdRef("pickupAuthorisation").nullable(),
    codeHint: p.text().nullable(),
    verifiedBy: publicIdRef("user"),
    verifiedByName: p.text(),
    at: ts(),
    reason: p.text(),
  },
});

// --- timeline -----------------------------------------------------------------------------------

export const MarkRow = defineEntity({
  name: "MarkRow",
  tableName: "timeline_marks",
  filters: tenantFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    stage: p.text().primary(),
    ...tenantColumns(),
    at: ts(),
    byUser: publicIdRef("user"),
    note: p.text().nullable(),
  },
});

export const StartRow = defineEntity({
  name: "StartRow",
  tableName: "session_starts",
  filters: tenantFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    ...tenantColumns(),
    startedAt: ts(),
    startedBy: publicIdRef("user"),
  },
});

// --- consent + access log -----------------------------------------------------------------------

export const ConsentRow = defineEntity({
  name: "ConsentRow",
  tableName: "consents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("consentEntry"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    granted: p.boolean(),
    byUser: publicIdRef("user"),
    byName: p.text(),
    at: ts(),
    note: p.text().nullable(),
    /** The wording version the decision was given against (A9); null if unversioned or older. */
    textVersion: p.text().nullable(),
    /** Where a first-use family consent decision was given (mobile | console); null otherwise. */
    channel: p.text().nullable(),
    /**
     * ACA-2584: who stands behind the decision. `person` (the guardian, or an adult athlete for
     * their own kinds), `paper` (staff attested a signed paper form, `paperFormId`; `byUser` is
     * the staff member) or `paper_legacy` (a staff-recorded decision migrated from people).
     */
    basis: p.text().default("person"),
    paperFormId: publicIdRef("consentPaperForm").nullable(),
    /** The migrated decision this row came from (legacy import, idempotent); null for live rows. */
    sourceRef: p.text().nullable(),
    /**
     * ACA-2584 (CTO ruling, 28 Nov): on an adult athlete's first own decision for a kind they
     * decide themselves, the guardian's decision from their childhood it superseded; null otherwise.
     */
    supersedes: publicIdRef("consentEntry").nullable(),
  },
});

/**
 * ACA-2584 (CTO ruling, FIG-88): a guardian's signed paper consent form staff put on file — the
 * evidence behind a `paper` Consent Centre row (append-only). Never the form's contents: the scan
 * is a private `consent_paper_form` file, signed per read through `ownedFileUrl`.
 */
export const PaperFormRow = defineEntity({
  name: "PaperFormRow",
  tableName: "consent_paper_forms",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("consentPaperForm"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    /** upload | legacy_people_link | legacy_guest */
    source: p.text(),
    fileId: publicIdRef("file").nullable(),
    formTemplateId: publicIdRef("documentTemplate").nullable(),
    formVersion: p.integer().nullable(),
    attestedBy: publicIdRef("user"),
    attestedByName: p.text(),
    attestedAt: ts(),
    attestationVersion: p.text(),
    createdAt: ts().defaultRaw("now()"),
  },
});

export const AccessRow = defineEntity({
  name: "AccessRow",
  tableName: "access_log",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("accessLogEntry"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    actorUserId: publicIdRef("user"),
    actorName: p.text(),
    actorRole: p.text(),
    resource: p.text(),
    action: p.text(),
    at: ts(),
    reason: p.text(),
    eventId: publicIdRef("event").nullable(),
  },
});

// --- safeguarding (restricted: RLS also requires app.safeguarding = 'on') -------------------------

export const CaseRow = defineEntity({
  name: "CaseRow",
  tableName: "safeguarding_cases",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("safeguardingCase"),
    ...tenantColumns(),
    reference: p.text(),
    /** Null: a concern from the community about an item with no tagged athlete (M1). */
    athleteId: publicIdRef("athlete").nullable(),
    category: p.text(),
    severity: p.text(),
    summary: p.text(),
    raisedBy: publicIdRef("user"),
    raisedByName: p.text(),
    raisedAt: ts(),
    status: p.text(),
    assignedTo: publicIdRef("user").nullable(),
    assignedToName: p.text().nullable(),
    restrictedTo: textArray(),
    /** `safeguarding_evidence` file ids (platform/files), sealed to the case's readers. */
    evidenceFileIds: textArray(),
    readerNames: p.json<Record<string, string>>().defaultRaw("'{}'"),
    notes: p.json<SafeguardingNote[]>().defaultRaw("'[]'"),
    closedAt: ts().nullable(),
    /** The child's date of birth (YYYY-MM-DD), copied here when the academy is erased (retention). */
    athleteDateOfBirth: p.text().nullable(),
    version: p.integer(),
  },
});

export const CounterRow = defineEntity({
  name: "CounterRow",
  tableName: "case_counters",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    year: p.integer().primary(),
    seq: p.integer(),
  },
});

// --- credentials + settings ---------------------------------------------------------------------

export const CredentialRow = defineEntity({
  name: "CredentialRow",
  tableName: "credentials",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("credential"),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    kind: p.text(),
    issuer: p.text(),
    referenceLast4: p.text().nullable(),
    issuedOn: p.text(),
    expiresOn: p.text(),
    verifiedBy: publicIdRef("user").nullable(),
    recordedAt: ts(),
    remindedDays: p.json<number[]>().defaultRaw("'[]'"),
    /** Minutes of training the credential needs in its cycle (ACA-1507); null = no target. */
    trainingMinutesRequired: p.integer().nullable(),
  },
});

/**
 * A staff member's standing (ACA-1372, flag `safety.staffStanding`): a volunteer, and the day they
 * turn 18 while that is still ahead (never the date of birth). Written only by `safety.manage`
 * through `PUT /safety/staff/:staffId/standing`; no row = an adult employee. Read by the vetting
 * gate (`staffClearance` `canLead`), the session start and the safeguarding case reads.
 */
export const StaffStandingRow = defineEntity({
  name: "StaffStandingRow",
  tableName: "staff_standing",
  filters: tenantFilters(),
  properties: {
    staffId: publicIdPk("staff").fieldName("staff_id"),
    ...tenantColumns(),
    volunteer: p.boolean().default(false),
    adultOn: p.text().nullable(),
    updatedBy: publicIdRef("user").nullable(),
    updatedAt: ts(),
  },
});

/**
 * Training hours logged against a credential (ACA-1507, flag `safety.trainingHours`): minutes, a
 * course title, the day and an optional certificate file. Deleted with its credential.
 */
export const TrainingRow = defineEntity({
  name: "TrainingRow",
  tableName: "credential_training",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("credentialTraining"),
    ...tenantColumns(),
    credentialId: publicIdRef("credential"),
    staffId: publicIdRef("staff"),
    minutes: p.integer(),
    title: p.text(),
    doneOn: p.text(),
    certificateFileId: publicIdRef("file").nullable(),
    loggedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
  },
});

// The former `safety_settings` row moved to the Settings Service (./settings-read.ts, row 2.8).

// --- incidents ----------------------------------------------------------------------------------

export interface SignOff {
  by: string;
  byName: string;
  at: string;
  agreed: boolean;
  comment: string | null;
}

export const IncidentRow = defineEntity({
  name: "IncidentRow",
  tableName: "incidents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("incident"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    eventId: publicIdRef("event").nullable(),
    eventTitle: p.text().nullable(),
    kind: p.text(),
    occurredAt: ts(),
    location: p.text(),
    bodyPart: p.text().nullable(),
    description: p.text(),
    firstAidGiven: p.text(),
    suspectedConcussion: p.boolean(),
    outcome: p.text(),
    reportedBy: publicIdRef("user"),
    reportedByName: p.text(),
    reportedAt: ts(),
    status: p.text(),
    signOff: p.json<SignOff | null>().nullable(),
    rtp: p.json<RtpPlan | null>().nullable(),
    /** `incident_attachment` file ids (platform/files), attached at report time. */
    attachmentFileIds: textArray(),
    version: p.integer(),
  },
});

// --- emergency ----------------------------------------------------------------------------------

export interface SessionSnapshot {
  id: string;
  title: string;
  teamName: string;
  startsAt: string;
  endsAt: string;
  venue: string;
}

export const BroadcastRow = defineEntity({
  name: "BroadcastRow",
  tableName: "emergency_broadcasts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("emergencyBroadcast"),
    ...tenantColumns(),
    kind: p.text(),
    title: p.text(),
    message: p.text(),
    eventIds: textArray(),
    sessions: p.json<SessionSnapshot[]>().defaultRaw("'[]'"),
    sentBy: publicIdRef("user"),
    sentByName: p.text(),
    sentAt: ts(),
    closedAt: ts().nullable(),
    /** The first recipients were handed off: live for coaches and families. Null = "Not sent". */
    notifiedAt: ts().nullable(),
    /** Recipients confirmed handed off so far (recipient order, chunks of 500). */
    handedOff: p.integer().default(0),
    /** Every recipient was handed off ("Sent"). */
    handoffCompletedAt: ts().nullable(),
    /** When the latest hand-off attempt started (stale after 2 minutes: a crashed attempt). */
    handoffStartedAt: ts().nullable(),
    /** Hand-off attempts running now (Discard is refused while above 0). */
    handoffRunning: p.integer().default(0),
    /** A confirmed delivery recorded `emergency.sent` and ran the cancel step (once). */
    sentRecordedAt: ts().nullable(),
    /** The idempotency key of the send that stored it (unique per academy). */
    requestKey: p.text().nullable(),
    cancelSessions: p.boolean().default(false),
    /** The "cancel sessions" step was claimed (once, by the first path to see a confirmed delivery). */
    cancelClaimedAt: ts().nullable(),
    /** What the "cancel sessions" step did, once. */
    cancelResult: p
      .json<{
        cancelled: number;
        notCancelled: { eventId: string; reason: string; message: string }[];
      }>()
      .nullable(),
    /** Staff discarded an alert nobody was told about. */
    discardedAt: ts().nullable(),
    /** The send (or Send again) asked for the hand-off; stored with the alert, so a sweeper finds it. */
    handoffRequestedAt: ts().nullable(),
    /** The attempt holding the hand-off now (one per alert); `handoffStartedAt` is its heartbeat. */
    handoffLease: p.uuid().nullable(),
    /** Sweeps that ran an idle hand-off again since the last confirmed chunk. */
    handoffSweeps: p.integer().default(0),
    /** The sweeper gave up (on-call paged); Send again asks afresh. */
    handoffGaveUpAt: ts().nullable(),
  },
});

export const RecipientRow = defineEntity({
  name: "RecipientRow",
  tableName: "emergency_recipients",
  filters: tenantFilters(),
  properties: {
    broadcastId: publicIdPk("emergencyBroadcast").fieldName("broadcast_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    ...tenantColumns(),
    name: p.text(),
    role: p.text(),
    athleteIds: textArray(),
    ackAt: ts().nullable(),
    ackStatus: p.text().nullable(),
    ackNote: p.text().nullable(),
    /** When this recipient was handed off to notifications: they see the alert from then on. */
    notifiedAt: ts().nullable(),
    /** Notifications reported this recipient's emergency push failed for good (ACA-2242). */
    undeliveredAt: ts().nullable(),
    /** Why (ACA-2251): "failed" (the heartbeat counts it) or "no_device". Null on older rows = failed. */
    undeliveredReason: p.text().nullable(),
    /** Staff who confirmed reaching them another way (ack status "reached"); null = their own ack. */
    ackBy: publicIdRef("user").nullable(),
    ackByName: p.text().nullable(),
  },
});

export const ENTITIES = [
  AthleteRow,
  GuardianRow,
  AthleteTeamRow,
  DirectoryRow,
  StaffRow,
  DslRow,
  AuthorisationRow,
  GuardianLinkVersionRow,
  CodeRow,
  PickupEventRow,
  MarkRow,
  StartRow,
  ConsentRow,
  PaperFormRow,
  AccessRow,
  CaseRow,
  CounterRow,
  CredentialRow,
  StaffStandingRow,
  TrainingRow,
  IncidentRow,
  BroadcastRow,
  RecipientRow,
];

export type Athlete = InferEntity<typeof AthleteRow>;
export type Staff = InferEntity<typeof StaffRow>;
export type Authorisation = InferEntity<typeof AuthorisationRow>;
export type Code = InferEntity<typeof CodeRow>;
export type PickupEventEntity = InferEntity<typeof PickupEventRow>;
export type Case = InferEntity<typeof CaseRow>;
export type Credential = InferEntity<typeof CredentialRow>;
export type Training = InferEntity<typeof TrainingRow>;
export type StaffStandingEntity = InferEntity<typeof StaffStandingRow>;
export type Incident = InferEntity<typeof IncidentRow>;
export type Broadcast = InferEntity<typeof BroadcastRow>;
export type Recipient = InferEntity<typeof RecipientRow>;
export type PaperForm = InferEntity<typeof PaperFormRow>;
