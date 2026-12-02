import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type {
  AwardAutoRule,
  GoalTarget,
  NormRow,
  PathwayStage,
  SuggestionEvidence,
  WatchListEntry,
} from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * development's tables. Read models (teams, athletes, enrollments, guardian links, attendance
 * marks) are fed by their owners' events (people, attendance) and internal sync endpoints —
 * never from request input. Everything else is this service's own record: the player card's
 * current values and its assessment history, performance tests, the card-suggestion queue,
 * pathways, scouting (restricted) and awards.
 */

const ts = () => p.datetime().columnType("timestamptz");
/** double precision read back as a JS number (MikroORM defaults doubles to strings). */
const num = () => p.double().$type<number>().runtimeType("number");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");
type Values = Record<string, number | string | boolean>;

// --- read models --------------------------------------------------------------------------------

/** Read model: a team (a scope node — its id and scope_id are the same UUID). */
export const DevTeamRow = defineEntity({
  name: "DevTeamRow",
  tableName: "dev_teams",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("team"),
    ...scopedColumns(),
    name: p.text(),
    sportKey: p.text(),
    ageGroup: p.text(),
    level: p.text(),
    seasonId: p.text().nullable(),
    seasonName: p.text().nullable(),
    seasonStartsOn: p.text().nullable(),
    status: p.text(),
    updatedAt: ts(),
    /** usr_… of the team's coaches (tenancy.team-changed) — goal proposals notify them. */
    coachUserIds: textArray(),
    /** The season's last day: a goal's default due date. */
    seasonEndsOn: p.text().nullable(),
  },
});

/** Read model: the athlete facts development needs (names, age, gender, photo consent). */
export const DevAthleteRow = defineEntity({
  name: "DevAthleteRow",
  tableName: "dev_athletes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...tenantColumns(),
    firstName: p.text(),
    lastName: p.text(),
    dateOfBirth: p.text(),
    gender: p.text().nullable(),
    /**
     * The photo consent every reader uses: the guardians' yes (people) and no Consent Centre
     * Photos "no" (safety). `effectivePhotoConsent` in internal.ts keeps it in step.
     */
    photoConsent: p.boolean(),
    /** people's answer: every linked guardian said yes (athlete-updated `photoConsent`). */
    guardianPhotoConsent: p.boolean().default(false),
    /** The Consent Centre's latest Photos answer (safety.consent-changed); null = none seen. */
    ccPhoto: p.boolean().nullable(),
    /** When that answer was given (the decision row's own time); orders redeliveries. */
    ccPhotoAt: ts().nullable(),
    selfUserId: publicIdRef("user").nullable(),
    status: p.text(),
    updatedAt: ts(),
    /** When the stored facts were true (people.athlete-updated `occurredAt`); X15 ordering. */
    factsAt: ts().nullable(),
    /** The people snapshot seq last applied (athlete-updated `sourceSeq`); null = none yet. */
    sourceSeq: p.bigint("number").nullable(),
    /** A consent withdrawal was applied (at this time) and its avatar purge hasn't succeeded yet. */
    purgeOwedAt: ts().nullable(),
  },
});

/** Read model: a placement of an athlete on a team (the card belongs to it). */
export const DevEnrollmentRow = defineEntity({
  name: "DevEnrollmentRow",
  tableName: "dev_enrollments",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("enrollment"),
    ...scopedColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    seasonId: p.text().nullable(),
    startedOn: p.text(),
    endedOn: p.text().nullable(),
    updatedAt: ts(),
  },
});

/** Read model: guardian ↔ athlete links (own-children). */
export const DevGuardianRow = defineEntity({
  name: "DevGuardianRow",
  tableName: "dev_guardians",
  filters: tenantFilters(),
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    updatedAt: ts(),
  },
});

/** Read model: one athlete's mark on one register (attendance-submitted). */
export const DevMarkRow = defineEntity({
  name: "DevMarkRow",
  tableName: "dev_attendance_marks",
  filters: tenantFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    attended: p.boolean(),
    at: ts(),
  },
});

// --- player card ----------------------------------------------------------------------------------

/** The card's current values per enrollment (the one writer of a rating). */
export const CardRow = defineEntity({
  name: "CardRow",
  tableName: "cards",
  filters: tenantFilters(),
  properties: {
    enrollmentId: publicIdPk("enrollment").fieldName("enrollment_id"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    seasonId: p.text().nullable(),
    values: p.json<Values>().fieldName("card_values"),
    attributeSetVersion: p.integer(),
    version: p.integer(),
    updatedAt: ts(),
  },
});

/** Append-only history: one row per saved assessment (card history per season). */
export const AssessmentRow = defineEntity({
  name: "AssessmentRow",
  tableName: "assessments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("assessment"),
    ...tenantColumns(),
    enrollmentId: publicIdRef("enrollment"),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    seasonId: p.text().nullable(),
    seasonName: p.text().nullable(),
    seasonStartsOn: p.text().nullable(),
    values: p.json<Values>().fieldName("card_values"),
    changed: textArray(),
    note: p.text().nullable(),
    assessedBy: publicIdRef("user"),
    assessedByName: p.text(),
    assessedAt: ts(),
  },
});

/** The card-suggestion queue: PBs, gala times and wearable data, pending a coach's review. */
export const SuggestionRow = defineEntity({
  name: "SuggestionRow",
  tableName: "card_suggestions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("suggestion"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    enrollmentId: publicIdRef("enrollment"),
    teamId: publicIdRef("team"),
    source: p.text(),
    testKey: p.text().nullable(),
    value: num().nullable(),
    attribute: p.text(),
    fromValue: num().nullable(),
    toValue: num(),
    basis: p.text(),
    /** Wearable evidence (aggregates: sessions, metric, value, basis); null for tests / galas. */
    evidence: p.json<SuggestionEvidence[]>().nullable(),
    status: p.text(),
    createdAt: ts(),
    decidedBy: publicIdRef("user").nullable(),
    decidedByName: p.text().nullable(),
    decidedAt: ts().nullable(),
    note: p.text().nullable(),
    appliedAt: ts().nullable(),
  },
});

// --- performance tests ------------------------------------------------------------------------------

export const TestSessionRow = defineEntity({
  name: "TestSessionRow",
  tableName: "test_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("testSession"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    title: p.text(),
    testedOn: p.text(),
    testKeys: textArray(),
    source: p.text(),
    recordedBy: publicIdRef("user"),
    recordedByName: p.text(),
    createdAt: ts(),
  },
});

export const TestResultRow = defineEntity({
  name: "TestResultRow",
  tableName: "test_results",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("testResult"),
    ...tenantColumns(),
    sessionId: publicIdRef("testSession"),
    athleteId: publicIdRef("athlete"),
    testKey: p.text(),
    value: num(),
    recordedAt: ts(),
    pb: p.boolean(),
    baseline: p.boolean(),
    improvement: num().nullable(),
  },
});

/** One wearable session's reading of a goal metric (`wearable.*`), in the metric's unit. */
export const MetricReadingRow = defineEntity({
  name: "MetricReadingRow",
  tableName: "metric_readings",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("metricReading"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    metricKey: p.text(),
    value: num(),
    source: p.text(),
    measuredAt: ts(),
  },
});

// --- pathways -----------------------------------------------------------------------------------------

export const PathwayRow = defineEntity({
  name: "PathwayRow",
  tableName: "pathways",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("pathway"),
    ...tenantColumns(),
    name: p.text(),
    sportKey: p.text(),
    stages: p.json<PathwayStage[]>(),
    updatedAt: ts(),
  },
});

export const RecommendationRow = defineEntity({
  name: "RecommendationRow",
  tableName: "pathway_recommendations",
  filters: tenantFilters(),
  properties: {
    pathwayId: publicIdPk("pathway").fieldName("pathway_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    recommendedBy: publicIdRef("user"),
    at: ts(),
  },
});

/** A promotion that opened a transfer in people (pending until the enrollment moves). */
export const PromotionRow = defineEntity({
  name: "PromotionRow",
  tableName: "promotions",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    pathwayId: publicIdRef("pathway"),
    athleteId: publicIdRef("athlete"),
    enrollmentId: publicIdRef("enrollment"),
    toTeamId: publicIdRef("team"),
    transferId: p.text(),
    overrideReason: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

// --- scouting (restricted) -------------------------------------------------------------------------------

export const ProspectRow = defineEntity({
  name: "ProspectRow",
  tableName: "prospects",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("prospect"),
    ...tenantColumns(),
    firstName: p.text(),
    lastName: p.text(),
    birthYear: p.integer().nullable(),
    sportKey: p.text(),
    currentClub: p.text().nullable(),
    position: p.text().nullable(),
    contactName: p.text().nullable(),
    contactEmail: p.text().nullable(),
    createdAt: ts(),
    createdBy: publicIdRef("user"),
    invitedAt: ts().nullable(),
    trialOn: p.text().nullable(),
    leadId: p.text().nullable(),
  },
});

export const ScoutingNoteRow = defineEntity({
  name: "ScoutingNoteRow",
  tableName: "scouting_notes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("scoutingNote"),
    ...tenantColumns(),
    subjectKind: p.text(),
    subjectId: p.text(),
    authorUserId: publicIdRef("user"),
    authorName: p.text(),
    visibility: p.text(),
    rating: p.integer(),
    tags: textArray(),
    body: p.text(),
    context: p.text().nullable(),
    createdAt: ts(),
  },
});

export interface WatchEntryRec extends WatchListEntry {
  addedByName: string;
}

export const WatchListRow = defineEntity({
  name: "WatchListRow",
  tableName: "watch_lists",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("watchList"),
    ...tenantColumns(),
    name: p.text(),
    sportKey: p.text().nullable(),
    ownerUserId: publicIdRef("user"),
    ownerName: p.text(),
    visibility: p.text(),
    entries: p.json<WatchEntryRec[]>(),
    updatedAt: ts(),
  },
});

// --- awards --------------------------------------------------------------------------------------------------

export const AwardTemplateRow = defineEntity({
  name: "AwardTemplateRow",
  tableName: "award_templates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("awardTemplate"),
    ...tenantColumns(),
    kind: p.text(),
    name: p.text(),
    description: p.text(),
    sportKey: p.text().nullable(),
    levels: textArray(),
    oncePerPeriod: p.boolean(),
    certificate: p.json<{ title: string; body: string; accent: string }>(),
    active: p.boolean(),
    updatedAt: ts(),
    /** When set, the award issues by itself (attendance streak, goal achieved, grade passed). */
    autoRule: p.json<AwardAutoRule>().nullable(),
  },
});

export const AwardRow = defineEntity({
  name: "AwardRow",
  tableName: "awards",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("award"),
    ...tenantColumns(),
    templateId: publicIdRef("awardTemplate"),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team").nullable(),
    level: p.text().nullable(),
    period: p.text().nullable(),
    reason: p.text().nullable(),
    issuedAt: ts(),
    /** null for an automatic grant (no person issued it). */
    issuedBy: publicIdRef("user").nullable(),
    issuedByName: p.text(),
    revokedAt: ts().nullable(),
    revokedReason: p.text().nullable(),
    /** The trigger's own key (`streak:<event>`, `goal:<goal>`, `grading:<candidate>`) for an
     *  automatic grant; unique per template and athlete, so a redelivery grants nothing twice. */
    autoKey: p.text().nullable(),
  },
});

// --- gradings (row 2.34) ----------------------------------------------------------------------

/** A grading session: one sitting where a team's students are tested for their next grade. */
export const GradingSessionRow = defineEntity({
  name: "GradingSessionRow",
  tableName: "grading_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("gradingSession"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    title: p.text(),
    /** YYYY-MM-DD. */
    heldOn: p.text(),
    examinerName: p.text(),
    /** planned | completed | cancelled */
    status: p.text(),
    createdBy: publicIdRef("user"),
    createdByName: p.text(),
    createdAt: ts(),
    completedAt: ts().nullable(),
    version: p.integer(),
  },
});

/** One student in a grading session and their result. */
export const GradingCandidateRow = defineEntity({
  name: "GradingCandidateRow",
  tableName: "grading_candidates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("gradingCandidate"),
    ...tenantColumns(),
    sessionId: publicIdRef("gradingSession"),
    enrollmentId: publicIdRef("enrollment"),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    fromGrade: p.text(),
    fromStripes: p.integer(),
    /** pending | passed | failed | absent */
    outcome: p.text(),
    toGrade: p.text().nullable(),
    note: p.text().nullable(),
    /** The assessment a pass wrote to the card. */
    assessmentId: publicIdRef("assessment").nullable(),
    /** The grading certificate (an award) a pass issued. */
    awardId: publicIdRef("award").nullable(),
    decidedBy: publicIdRef("user").nullable(),
    decidedByName: p.text().nullable(),
    decidedAt: ts().nullable(),
  },
});

// --- goals --------------------------------------------------------------------------------------------------

/** One line of a goal's own timeline (proposed, approved, extended, achieved…). */
export interface GoalTimelineRec {
  at: string;
  kind: string;
  by: string | null;
  byName: string;
  note: string | null;
}

export const GoalRow = defineEntity({
  name: "GoalRow",
  tableName: "goals",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("goal"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team").nullable(),
    sportKey: p.text(),
    type: p.text(),
    title: p.text(),
    description: p.text().nullable(),
    status: p.text(),
    source: p.text(),
    target: p.json<GoalTarget>(),
    createdBy: publicIdRef("user"),
    createdByName: p.text(),
    role: p.text(),
    approvedBy: publicIdRef("user").nullable(),
    approvedByName: p.text().nullable(),
    startedOn: p.text(),
    dueDate: p.text(),
    createdAt: ts(),
    achievedAt: ts().nullable(),
    /** Row 2.20: when the daily sweep marked the goal missed; cleared when it is extended. */
    missedAt: ts().nullable(),
    reason: p.text().nullable(),
    milestoneDone: p.boolean(),
    dueSoonSent: p.boolean(),
    /** Spec 057 V.44: the last fortnightly check-in prompt (YYYY-MM-DD); null = none yet. */
    checkInPromptedOn: p.text().nullable(),
    /** Spec 057 V.44: the one "nearly there" nudge went out. */
    nearlySent: p.boolean().default(false),
    timeline: p.json<GoalTimelineRec[]>(),
    updatedAt: ts(),
  },
});

export const GoalCheckInRow = defineEntity({
  name: "GoalCheckInRow",
  tableName: "goal_check_ins",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("goalCheckIn"),
    ...tenantColumns(),
    goalId: publicIdRef("goal"),
    athleteId: publicIdRef("athlete"),
    date: p.text(),
    value: num().nullable(),
    note: p.text().nullable(),
    /** fil_… ids of `goal_photo` uploads attached to this check-in (never bytes or a URL). */
    photoFileIds: textArray(),
    byUserId: publicIdRef("user"),
    byName: p.text(),
    byRole: p.text(),
    createdAt: ts(),
  },
});

export const GoalCheerRow = defineEntity({
  name: "GoalCheerRow",
  tableName: "goal_cheers",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("goalCheer"),
    ...tenantColumns(),
    goalId: publicIdRef("goal"),
    athleteId: publicIdRef("athlete"),
    message: p.text(),
    byUserId: publicIdRef("user"),
    byName: p.text(),
    createdAt: ts(),
  },
});

/** A coach's note on an athlete: `coach_only` (team staff) or `family` (also guardians + athlete). */
export const CoachNoteRow = defineEntity({
  name: "CoachNoteRow",
  tableName: "coach_notes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("coachNote"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    authorUserId: publicIdRef("user"),
    authorName: p.text(),
    body: p.text(),
    visibility: p.text(),
    period: p.text().nullable(),
    sharedAt: ts().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** The academy's development settings (one row per tenant; absent = defaults). */
export const DevSettingsRow = defineEntity({
  name: "DevSettingsRow",
  tableName: "dev_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    goalLimit: p.integer(),
    /** The academy's own norm rows by test key (`saveNormTable`); null / missing = coded norms. */
    normTables: p.json<Record<string, NormRow[]>>().nullable(),
    updatedAt: ts(),
  },
});

/** The academy's player-card settings (one row per tenant; absent = never hide numbers). */
export const CardSettingsRow = defineEntity({
  name: "CardSettingsRow",
  tableName: "card_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    /** Hide card (and goal) numbers for athlete / family viewers under this age. */
    hideNumbersUnderAge: p.integer().nullable(),
    updatedAt: ts(),
  },
});

/** Read model: the academy's display name (certificates). */
export const DevTenantRow = defineEntity({
  name: "DevTenantRow",
  tableName: "dev_tenant",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    academyName: p.text(),
    updatedAt: ts(),
  },
});

// --- share links ------------------------------------------------------------------------------------

/**
 * A public share link (tenant-owned half). `snapshot` is the only thing the public page ever
 * reads; the token is never stored — `tokenHash` is its SHA-256 (the global `share_tokens`
 * row resolves a token to this tenant).
 */
export const ShareRow = defineEntity({
  name: "ShareRow",
  tableName: "shares",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("shareLink"),
    ...tenantColumns(),
    tokenHash: p.text(),
    kind: p.text(),
    subjectId: p.text(),
    athleteId: publicIdRef("athlete").nullable(),
    locale: p.text(),
    snapshot: p.json<Record<string, unknown>>(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    expiresAt: ts(),
    revokedAt: ts().nullable(),
    revokedBy: publicIdRef("user").nullable(),
  },
});

/**
 * Global by design: resolves a public `/s/<token>` to its tenant before any tenant is set.
 * Holds no PII — the token's SHA-256, the share id, its tenant, expiry and revocation time.
 */
export const ShareTokenRow = defineEntity({
  name: "ShareTokenRow",
  tableName: "share_tokens",
  properties: {
    tokenHash: p.text().primary(),
    shareId: publicIdRef("shareLink"),
    tenantId: publicIdRef("tenant"),
    expiresAt: ts(),
    revokedAt: ts().nullable(),
  },
});

// --- player card extras -----------------------------------------------------------------------------

/** A coach-awarded special card (Player of the Match, Most Improved, Tournament, Graduate). */
export const SpecialCardRow = defineEntity({
  name: "SpecialCardRow",
  tableName: "special_cards",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("specialCard"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    sportKey: p.text(),
    kind: p.text(),
    title: p.text().nullable(),
    awardedOn: p.text(),
    awardedBy: publicIdRef("user"),
    awardedByName: p.text(),
    createdAt: ts(),
  },
});

/** The card photo of one athlete (object-storage refs); consent is applied on read. */
export const CardPhotoRow = defineEntity({
  name: "CardPhotoRow",
  tableName: "card_photos",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    photoUri: p.text().nullable(),
    cutoutUri: p.text().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/**
 * The stylised avatar made from an athlete's consented photo (row 12.25): two private file slots
 * in platform/files (owner = the athlete id) plus the provider's own ref, kept so a consent
 * withdrawal can delete the provider copy too.
 */
export const CardAvatarRow = defineEntity({
  name: "CardAvatarRow",
  tableName: "card_avatars",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    provider: p.text(),
    providerRef: p.text(),
    modelFileId: publicIdRef("file"),
    renderFileId: publicIdRef("file"),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

// --- Match Day (plan ai-full-scope §16): real-time profiles -------------------------------------------

/** One athlete in one fixture, recomputed from competition's match log (counts only). */
export const AthleteMatchStatRow = defineEntity({
  name: "AthleteMatchStatRow",
  tableName: "athlete_match_stats",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    fixtureId: publicIdPk("fixture").fieldName("fixture_id"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    seasonKey: p.text(),
    started: p.boolean(),
    minutes: p.integer(),
    goals: p.integer(),
    assists: p.integer(),
    cleanSheet: p.boolean(),
    playedAt: ts(),
    updatedAt: ts(),
  },
});

/** An athlete's season totals (the sum of their match rows for the season). */
export const AthleteSeasonStatRow = defineEntity({
  name: "AthleteSeasonStatRow",
  tableName: "athlete_season_stats",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    seasonKey: p.text().primary(),
    ...tenantColumns(),
    appearances: p.integer(),
    minutes: p.integer(),
    goals: p.integer(),
    assists: p.integer(),
    cleanSheets: p.integer(),
    updatedAt: ts(),
  },
});

/** A match milestone, awarded once (first goal / 10 appearances ever; a hat-trick per fixture). */
export const MilestoneAwardRow = defineEntity({
  name: "MilestoneAwardRow",
  tableName: "milestone_awards",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("milestoneAward"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    fixtureId: publicIdRef("fixture"),
    awardId: publicIdRef("award").nullable(),
    celebrate: p.boolean().default(true),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  DevTeamRow,
  DevAthleteRow,
  DevEnrollmentRow,
  DevGuardianRow,
  DevMarkRow,
  CardRow,
  AssessmentRow,
  SuggestionRow,
  TestSessionRow,
  TestResultRow,
  MetricReadingRow,
  PathwayRow,
  RecommendationRow,
  PromotionRow,
  ProspectRow,
  ScoutingNoteRow,
  WatchListRow,
  AwardTemplateRow,
  AwardRow,
  GradingSessionRow,
  GradingCandidateRow,
  DevTenantRow,
  GoalRow,
  GoalCheckInRow,
  GoalCheerRow,
  CoachNoteRow,
  DevSettingsRow,
  CardSettingsRow,
  ShareRow,
  ShareTokenRow,
  SpecialCardRow,
  CardPhotoRow,
  CardAvatarRow,
  AthleteMatchStatRow,
  AthleteSeasonStatRow,
  MilestoneAwardRow,
];

export type DevTeam = InferEntity<typeof DevTeamRow>;
export type DevAthlete = InferEntity<typeof DevAthleteRow>;
export type DevEnrollment = InferEntity<typeof DevEnrollmentRow>;
export type Card = InferEntity<typeof CardRow>;
export type Assessment = InferEntity<typeof AssessmentRow>;
export type Suggestion = InferEntity<typeof SuggestionRow>;
export type TestSession = InferEntity<typeof TestSessionRow>;
export type TestResult = InferEntity<typeof TestResultRow>;
export type PathwayRec = InferEntity<typeof PathwayRow>;
export type ProspectRec = InferEntity<typeof ProspectRow>;
export type ScoutingNoteRec = InferEntity<typeof ScoutingNoteRow>;
export type WatchListRec = InferEntity<typeof WatchListRow>;
export type AwardTemplateRec = InferEntity<typeof AwardTemplateRow>;
export type AwardRec = InferEntity<typeof AwardRow>;
export type GradingSessionRec = InferEntity<typeof GradingSessionRow>;
export type GradingCandidateRec = InferEntity<typeof GradingCandidateRow>;
export type GoalRec = InferEntity<typeof GoalRow>;
export type GoalCheckInRec = InferEntity<typeof GoalCheckInRow>;
export type GoalCheerRec = InferEntity<typeof GoalCheerRow>;
export type CoachNoteRec = InferEntity<typeof CoachNoteRow>;
export type ShareRec = InferEntity<typeof ShareRow>;
export type SpecialCardRec = InferEntity<typeof SpecialCardRow>;
export type CardAvatarRec = InferEntity<typeof CardAvatarRow>;
