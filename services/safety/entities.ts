import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

// --- Pickup authorisations --------------------------------------------------------------

export const PickupAuthorisationRow = defineEntity({
  name: "PickupAuthorisationRow",
  tableName: "pickup_authorisations",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("pickupAuthorisation"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    name: p.text(),
    relationship: p.text(),
    phone: p.text().nullable(),
    photoRef: p.text().nullable(),
    isGuardian: p.boolean(),
    validFrom: p.date(),
    validUntil: p.date().nullable(),
    days: p.array().columnType("int[]").nullable(),
    addedBy: publicIdRef("user"),
    addedAt: ts(),
    revokedAt: ts().nullable(),
  },
});

/** One-time pickup codes: the code itself is stored as an HMAC hash (single-use, expiring). */
export const PickupCodeRow = defineEntity({
  name: "PickupCodeRow",
  tableName: "pickup_codes",
  filters: tenantFilters(),
  properties: {
    codeHash: p.text().primary(), // HMAC(code, tenant_secret) — no plaintext storage
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    authorisationId: publicIdRef("pickupAuthorisation").nullable(),
    issuedBy: publicIdRef("user"),
    issuedAt: ts(),
    expiresAt: ts(),
    usedAt: ts().nullable(),
    cancelledAt: ts().nullable(),
  },
});

/** Recorded releases and blocks — append-only gate log. */
export const PickupEventRow = defineEntity({
  name: "PickupEventRow",
  tableName: "pickup_events",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("pickupEvent"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    eventId: publicIdRef("event").nullable(),
    outcome: p.text(),
    method: p.text(),
    collectorName: p.text(),
    authorisationId: publicIdRef("pickupAuthorisation").nullable(),
    codeHash: p.text().nullable(), // Reference to the HMAC hash
    verifiedBy: publicIdRef("user"),
    at: ts(),
    reason: p.text(),
  },
});

// --- Safeguarding (restrictive RLS) ----------------------------------------------------

export const SafeguardingCaseRow = defineEntity({
  name: "SafeguardingCaseRow",
  tableName: "safeguarding_cases",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("safeguardingCase"),
    ...tenantColumns(),
    reference: p.text().unique(),
    athleteId: publicIdRef("athlete"),
    category: p.text(),
    severity: p.text(),
    summary: p.text(),
    raisedBy: publicIdRef("user"),
    raisedAt: ts(),
    status: p.text(),
    assignedTo: publicIdRef("user").nullable(),
    restrictedTo: p.array().columnType("text[]").defaultRaw("'{}'"),
    notes: p.json().defaultRaw("'[]'"),
    closedAt: ts().nullable(),
  },
});

// --- Staff credentials ----------------------------------------------------------------

export const StaffCredentialRow = defineEntity({
  name: "StaffCredentialRow",
  tableName: "staff_credentials",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("staffCredential"),
    ...scopedColumns(),
    staffId: publicIdRef("staff"),
    kind: p.text(), // background_check, licence, first_aid, safeguarding_certificate
    name: p.text(),
    reference: p.text().nullable(), // Last 4 only on the client
    issuedOn: p.date(),
    expiresOn: p.date().nullable(),
    verifiedBy: publicIdRef("user").nullable(),
    verifiedAt: ts().nullable(),
    documentRef: p.text().nullable(),
    notes: p.text().nullable(),
    recordedBy: publicIdRef("user"),
    recordedAt: ts(),
  },
});

// --- Ratio rules ----------------------------------------------------------------------

export const RatioRuleRow = defineEntity({
  name: "RatioRuleRow",
  tableName: "ratio_rules",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("ratioRule"),
    ...scopedColumns(),
    sportKey: p.text(),
    ageGroupId: publicIdRef("ageGroup").nullable(),
    minCoaches: p.integer(),
    maxAthletesPerCoach: p.integer().nullable(),
    notes: p.text().nullable(),
    active: p.boolean(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

// --- Emergency broadcast --------------------------------------------------------------

export const EmergencyBroadcastRow = defineEntity({
  name: "EmergencyBroadcastRow",
  tableName: "emergency_broadcasts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("emergencyBroadcast"),
    ...tenantColumns(),
    title: p.text(),
    message: p.text(),
    severity: p.text(), // info, warning, critical
    branchScopeId: publicIdRef("scope").nullable(),
    teamId: publicIdRef("team").nullable(),
    audience: p.text(), // all, branch, team, staff_only
    method: p.text(), // push, in_app, sms
    launchedBy: publicIdRef("user"),
    launchedAt: ts(),
    expiresAt: ts().nullable(),
    cancelledAt: ts().nullable(),
  },
});

export const EmergencyAcknowledgementRow = defineEntity({
  name: "EmergencyAcknowledgementRow",
  tableName: "emergency_acknowledgements",
  filters: tenantFilters(),
  properties: {
    broadcastId: publicIdRef("emergencyBroadcast").fieldName("broadcast_id"),
    userId: publicIdRef("user").fieldName("user_id"),
    ...tenantColumns(),
    acknowledgedAt: ts(),
    latitude: p.float().nullable(),
    longitude: p.float().nullable(),
  },
});

// --- Access log ------------------------------------------------------------------------

export const AccessLogRow = defineEntity({
  name: "AccessLogRow",
  tableName: "access_log",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("accessLog"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    viewerUserId: publicIdRef("user"),
    viewerName: p.text(),
    resource: p.text(), // medical_card, medical_profile, safeguarding_case
    scope: p.text(), // full, emergency, status
    basis: p.text(), // guardian, medical_staff, on_duty_coach, status_role
    eventId: publicIdRef("event").nullable(),
    hiddenFromFamily: p.boolean(), // true for safeguarding reads
    at: ts(),
  },
});

// --- Incident / injury reports ---------------------------------------------------------

export const IncidentReportRow = defineEntity({
  name: "IncidentReportRow",
  tableName: "incident_reports",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("incidentReport"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    eventId: publicIdRef("event").nullable(),
    kind: p.text(), // injury, near_miss, behavioural, property, other
    severity: p.text(),
    description: p.text(),
    location: p.text().nullable(),
    witnesses: p.text().nullable(),
    reportedBy: publicIdRef("user"),
    reportedAt: ts(),
    reviewedBy: publicIdRef("user").nullable(),
    reviewedAt: ts().nullable(),
    reviewNotes: p.text().nullable(),
    status: p.text(), // open, under_review, resolved, rtp
    injuryId: publicIdRef("injury").nullable(),
  },
});

// --- Consents (append-only history) ---------------------------------------------------

export const ConsentRecordRow = defineEntity({
  name: "ConsentRecordRow",
  tableName: "consent_records",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("consentRecord"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    guardianUserId: publicIdRef("user"),
    kind: p.text(), // photo, medical, transport
    granted: p.boolean(),
    byUserId: publicIdRef("user"),
    at: ts(),
    note: p.text().nullable(),
  },
});

// --- Read model entities (projected from people service) --------------------------------

export const AthleteRow = defineEntity({
  name: "AthleteRow",
  tableName: "athletes",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...scopedColumns(),
    fullName: p.text(),
    preferredName: p.text().nullable(),
    dateOfBirth: p.date(),
    sex: p.text().nullable(),
    photoRef: p.text().nullable(),
    medicalAlert: p.boolean().default(false),
    status: p.text(),
    enrolledOn: p.date().nullable(),
    archivedOn: p.date().nullable(),
  },
});

export const AthleteTeamRow = defineEntity({
  name: "AthleteTeamRow",
  tableName: "athlete_teams",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("athleteTeam"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    joinedOn: p.date(),
    leftOn: p.date().nullable(),
    status: p.text(),
  },
});

export const GuardianRow = defineEntity({
  name: "GuardianRow",
  tableName: "athlete_guardians",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("guardian"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    userId: publicIdRef("user"),
    relationship: p.text(),
    isPrimary: p.boolean(),
    canAuthorisePickup: p.boolean(),
    canViewMedical: p.boolean(),
    addedAt: ts(),
  },
});

export const DirectoryRow = defineEntity({
  name: "DirectoryRow",
  tableName: "directory",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("directory"),
    ...scopedColumns(),
    personId: publicIdRef("person"),
    fullName: p.text(),
    email: p.text().nullable(),
    phone: p.text().nullable(),
    role: p.text(),
    status: p.text(),
  },
});

export const StaffRow = defineEntity({
  name: "StaffRow",
  tableName: "staff",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("staff"),
    ...scopedColumns(),
    userId: publicIdRef("user").nullable(),
    fullName: p.text(),
    email: p.text().nullable(),
    phone: p.text().nullable(),
    role: p.text(),
    status: p.text(),
    hiredOn: p.date().nullable(),
    leftOn: p.date().nullable(),
  },
});

export const DslRow = defineEntity({
  name: "DslRow",
  tableName: "dsl_rota",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("dsl"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    fullName: p.text(),
    email: p.text(),
    phone: p.text(),
    onDutyFrom: ts().nullable(),
    onDutyUntil: ts().nullable(),
    lastSyncAt: ts().nullable(),
  },
});

export const SettingsRow = defineEntity({
  name: "SettingsRow",
  tableName: "safety_settings",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("safetySettings").fieldName("tenant_id"),
    ...tenantColumns(),
    ratioRules: p.json().nullable(),
    pickupPolicy: p.json().nullable(),
    autonomy: p.json().nullable(),
    region: p.text(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const CounterRow = defineEntity({
  name: "CounterRow",
  tableName: "case_counters",
  filters: tenantFilters(),
  properties: {
    key: p.text().primary(),
    ...tenantColumns(),
    value: p.integer(),
  },
});

export const MarkRow = defineEntity({
  name: "MarkRow",
  tableName: "timeline_marks",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("timelineMark"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    note: p.text().nullable(),
    markedAt: ts(),
    markedBy: publicIdRef("user"),
  },
});

export const StartRow = defineEntity({
  name: "StartRow",
  tableName: "session_starts",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("sessionStart"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    sessionId: publicIdRef("session"),
    startedAt: ts(),
    startedBy: publicIdRef("user"),
  },
});

export const ENTITIES = [
  PickupAuthorisationRow,
  PickupCodeRow,
  PickupEventRow,
  SafeguardingCaseRow,
  StaffCredentialRow,
  RatioRuleRow,
  EmergencyBroadcastRow,
  EmergencyAcknowledgementRow,
  AccessLogRow,
  IncidentReportRow,
  ConsentRecordRow,
  // Read model entities
  AthleteRow,
  AthleteTeamRow,
  GuardianRow,
  DirectoryRow,
  StaffRow,
  DslRow,
  SettingsRow,
  CounterRow,
  MarkRow,
  StartRow,
];

export type PickupAuthorisation = InferEntity<typeof PickupAuthorisationRow>;
export type PickupCode = InferEntity<typeof PickupCodeRow>;
export type PickupEvent = InferEntity<typeof PickupEventRow>;
export type SafeguardingCase = InferEntity<typeof SafeguardingCaseRow>;
export type StaffCredential = InferEntity<typeof StaffCredentialRow>;
export type RatioRule = InferEntity<typeof RatioRuleRow>;
export type EmergencyBroadcast = InferEntity<typeof EmergencyBroadcastRow>;
export type EmergencyAcknowledgement = InferEntity<typeof EmergencyAcknowledgementRow>;
export type AccessLog = InferEntity<typeof AccessLogRow>;
export type IncidentReport = InferEntity<typeof IncidentReportRow>;
export type ConsentRecord = InferEntity<typeof ConsentRecordRow>;
// Read model types
export type Athlete = InferEntity<typeof AthleteRow>;
export type AthleteTeam = InferEntity<typeof AthleteTeamRow>;
export type Guardian = InferEntity<typeof GuardianRow>;
export type Directory = InferEntity<typeof DirectoryRow>;
export type Staff = InferEntity<typeof StaffRow>;
export type Dsl = InferEntity<typeof DslRow>;
export type Settings = InferEntity<typeof SettingsRow>;
export type Counter = InferEntity<typeof CounterRow>;
export type Mark = InferEntity<typeof MarkRow>;
export type Start = InferEntity<typeof StartRow>;

// Convenience aliases for backward compatibility
export const AuthorisationRow = PickupAuthorisationRow;
export type Authorisation = PickupAuthorisation;

export const CodeRow = PickupCodeRow;
export type Code = PickupCode;

export const CaseRow = SafeguardingCaseRow;
export type Case = SafeguardingCase;

export const BroadcastRow = EmergencyBroadcastRow;
export type Broadcast = EmergencyBroadcast;

export const CredentialRow = StaffCredentialRow;

export const IncidentRow = IncidentReportRow;
export type Incident = IncidentReport;

export const ConsentRow = ConsentRecordRow;

// For emergency acknowledgements (recipients)
export const RecipientRow = EmergencyAcknowledgementRow;
export type Recipient = EmergencyAcknowledgement;

// Access log alias
export const AccessRow = AccessLogRow;
