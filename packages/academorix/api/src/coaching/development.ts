/**
 * Development — performance tests, pathways & scouting, awards & certificates. Read models
 * carry the server's decisions (`canRecord`, `canDecide`, `share`) so no screen
 * recomputes a permission.
 */
import type {
  AttributeValues,
  Award,
  AwardAutoRule,
  AwardTemplate,
  CertificateView,
  Gender,
  GradingOutcome,
  GradingSessionStatus,
  Id,
  Iso,
  IsoDate,
  NormBand,
  NormRow,
  Pathway,
  PathwayStage,
  PerformanceTestDef,
  PromotionEvaluation,
  Prospect,
  ScoutingSubject,
  ScoutingVisibility,
  SkillCategorySummary,
  SportKey,
  SuggestionStatus,
  Trend,
  TrendDirection,
} from "@academorix/domain";

import type { TeamRef } from "../client";
import type { Idempotent } from "../core/idempotency";

// --- performance tests -------------------------------------------------------------------------

export interface TestBatteryView {
  team: TeamRef;
  /** Age used to pick the battery (from the team's age group). */
  age: number | null;
  tests: readonly PerformanceTestDef[];
}

export interface TestSessionRow {
  id: Id<"testSession">;
  team: TeamRef;
  title: string;
  testedOn: IsoDate;
  testKeys: readonly string[];
  athletes: number;
  resultCount: number;
  personalBests: number;
  recordedByName: string;
}

export interface TestResultView {
  id: Id<"testResult">;
  sessionId: Id<"testSession">;
  athleteId: Id<"athlete">;
  athleteName: string;
  testKey: string;
  value: number;
  /** "3.42 s", "1:04.10". */
  formatted: string;
  recordedAt: Iso;
  percentile: number | null;
  band: NormBand | null;
  /** A personal best when recorded. */
  pb: boolean;
  /** The athlete's first result for this test. */
  baseline: boolean;
  improvement: number | null;
}

export interface TestRosterRow {
  athleteId: Id<"athlete">;
  name: string;
  gender: Gender;
  age: number;
}

export interface TestSessionDetail extends TestSessionRow {
  tests: readonly PerformanceTestDef[];
  roster: readonly TestRosterRow[];
  results: readonly TestResultView[];
  canRecord: boolean;
}

export interface RecordTestResultsInput extends Idempotent {
  /** Append to an existing session; omit to start one. */
  sessionId?: Id<"testSession">;
  teamId: Id<"team">;
  testedOn: IsoDate;
  title?: string;
  results: readonly { athleteId: Id<"athlete">; testKey: string; value: number }[];
}

export interface RecordedPersonalBest {
  athleteId: Id<"athlete">;
  athleteName: string;
  testKey: string;
  value: number;
  formatted: string;
  previous: number | null;
  improvement: number | null;
}

export interface RecordTestResultsOutcome {
  session: TestSessionDetail;
  personalBests: readonly RecordedPersonalBest[];
  /** Card suggestions queued for coach approval. */
  suggestions: number;
}

export interface TeamTestCell {
  latest: number | null;
  formatted: string;
  percentile: number | null;
  band: NormBand | null;
  trend: TrendDirection;
}

export interface TeamTestBoard {
  team: TeamRef;
  tests: readonly PerformanceTestDef[];
  rows: readonly (TestRosterRow & { cells: Readonly<Record<string, TeamTestCell>> })[];
}

export interface AthleteTestSummary {
  test: PerformanceTestDef;
  latest: TestResultView | null;
  best: number | null;
  bestFormatted: string;
  history: readonly { value: number; recordedAt: Iso; pb: boolean }[];
  trend: Trend;
  /** P50 for the athlete's age and gender, formatted. */
  median: string | null;
}

export interface AthletePerformance {
  athleteId: Id<"athlete">;
  athleteName: string;
  age: number;
  gender: Gender;
  sports: readonly SportKey[];
  tests: readonly AthleteTestSummary[];
  /** Recent personal bests, newest first. */
  personalBests: readonly TestResultView[];
}

export interface PbSuggestionView {
  id: Id<"suggestion">;
  athleteId: Id<"athlete">;
  athleteName: string;
  team: TeamRef;
  enrollmentId: Id<"enrollment">;
  testKey: string;
  testLabel: string;
  value: number;
  formattedValue: string;
  attribute: string;
  attributeLabel: string;
  from: number | null;
  to: number;
  basis: string;
  source: "test" | "gala";
  status: SuggestionStatus;
  createdAt: Iso;
  decidedByName: string | null;
  decidedAt: Iso | null;
  note: string | null;
  /** The viewer coaches the athlete (or is an academy admin) and it's pending. */
  canDecide: boolean;
}

export interface NormTableView {
  test: PerformanceTestDef;
  source: string;
  rows: readonly NormRow[];
  /** The academy replaced some rows of the coded norms for this test. */
  custom: boolean;
  /** Owners / admins may edit or reset the table. */
  canEdit: boolean;
}

// --- pathways & scouting -----------------------------------------------------------------------

export interface PathwayStageView extends PathwayStage {
  teams: readonly TeamRef[];
  athleteCount: number;
}

export interface PathwayView extends Omit<Pathway, "stages"> {
  stages: readonly PathwayStageView[];
  canManage: boolean;
}

export interface PromotionCandidate {
  athleteId: Id<"athlete">;
  athleteName: string;
  age: number;
  team: TeamRef;
  enrollmentId: Id<"enrollment">;
  fromStage: { key: string; label: string };
  toStage: { key: string; label: string; teams: readonly TeamRef[] };
  evaluation: PromotionEvaluation;
  recommended: boolean;
  /** An open transfer already moves this athlete. */
  pendingTransfer: boolean;
}

export interface PathwayBoard {
  pathway: PathwayView;
  candidates: readonly PromotionCandidate[];
  canPromote: boolean;
}

export type PathwayDraft = {
  id?: Id<"pathway">;
  name: string;
  sportKey: SportKey;
  stages: readonly PathwayStage[];
};

export interface ScoutingSubjectView {
  subject: ScoutingSubject;
  name: string;
  /** "U10 Boys · Football" or "Al Wasl Juniors · b. 2016". */
  detail: string;
}

export interface ScoutingNoteView {
  id: Id<"scoutingNote">;
  subject: ScoutingSubjectView;
  authorName: string;
  isMine: boolean;
  visibility: ScoutingVisibility;
  rating: number;
  tags: readonly string[];
  body: string;
  context: string | null;
  createdAt: Iso;
}

export interface TrialInviteView {
  invitedAt: Iso;
  trialOn: IsoDate | null;
  /** The CRM lead created for the invite (console route), when CRM is available. */
  leadId: string | null;
  leadHref: string | null;
}

export interface ProspectView extends Prospect {
  age: number | null;
  notes: number;
  avgRating: number | null;
  watchLists: readonly string[];
  invite: TrialInviteView | null;
}

export interface WatchListView {
  id: Id<"watchList">;
  name: string;
  sportKey: SportKey | null;
  visibility: "private" | "coaches";
  ownerName: string;
  isMine: boolean;
  entries: readonly {
    subject: ScoutingSubjectView;
    addedAt: Iso;
    addedByName: string;
    note: string | null;
    avgRating: number | null;
  }[];
}

export interface ScoutingOverview {
  prospects: readonly ProspectView[];
  watchLists: readonly WatchListView[];
  recentNotes: readonly ScoutingNoteView[];
  can: { write: boolean; panel: boolean; invite: boolean };
  /** CRM is available: trial invites create a lead. */
  crm: boolean;
}

export type ProspectDraft = Pick<
  Prospect,
  | "firstName"
  | "lastName"
  | "birthYear"
  | "sportKey"
  | "currentClub"
  | "position"
  | "contactName"
  | "contactEmail"
> & { id?: Id<"prospect"> };

// --- awards ------------------------------------------------------------------------------------

export interface AwardTemplateView extends AwardTemplate {
  issuedCount: number;
  /** When set, the award issues by itself (row 2.34); null = issued by hand. */
  autoRule: AwardAutoRule | null;
}

export type AwardTemplateDraft = Pick<
  AwardTemplate,
  "kind" | "name" | "description" | "sportKey" | "levels" | "oncePerPeriod" | "certificate"
> & {
  id?: Id<"awardTemplate">;
  active?: boolean;
  /** null clears the rule; omitted keeps the template's current one. */
  autoRule?: AwardAutoRule | null;
};

/** Certificates as one printable PDF (row 2.34). */
export interface CertificatesPdf {
  filename: string;
  contentType: "application/pdf";
  /** Base64. */
  content: string;
  count: number;
}

/** The PDF bytes of a `CertificatesPdf` (its `content` is base64). */
export const certificatesPdfBytes = (file: CertificatesPdf): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));

// --- gradings (row 2.34) ----------------------------------------------------------------------

export interface GradeLadderView {
  /** The card attribute that holds the grade ("belt"). */
  attribute: string;
  /** "" when the sport has no stripes. */
  stripesAttribute: string;
  maxStripes: number;
  /** Lowest first. */
  order: readonly string[];
}

export interface GradingSessionRow {
  id: Id<"gradingSession">;
  teamId: Id<"team">;
  teamName: string;
  sportKey: SportKey;
  title: string;
  heldOn: IsoDate;
  examinerName: string;
  status: GradingSessionStatus;
  createdByName: string;
  createdAt: Iso;
  completedAt: Iso | null;
  version: number;
  tally: { candidates: number; passed: number; failed: number; absent: number; pending: number };
  /** Planned, and the caller runs gradings for this team. */
  canManage: boolean;
}

export interface GradingCandidateView {
  id: Id<"gradingCandidate">;
  enrollmentId: Id<"enrollment">;
  athleteId: Id<"athlete">;
  athleteName: string;
  fromGrade: string;
  fromStripes: number;
  outcome: GradingOutcome;
  toGrade: string | null;
  note: string | null;
  /** The grading certificate a pass issued. */
  awardId: Id<"award"> | null;
  decidedByName: string | null;
  decidedAt: Iso | null;
}

export interface GradingSessionDetail {
  session: GradingSessionRow;
  ladder: GradeLadderView;
  candidates: readonly GradingCandidateView[];
}

export interface GradingReadiness {
  enrollmentId: Id<"enrollment">;
  athleteId: Id<"athlete">;
  athleteName: string;
  grade: string | null;
  stripes: number;
  maxStripes: number;
  next: string | null;
  readyToGrade: boolean;
  /** Why they can't be entered yet; null when they can. */
  blocker: string | null;
  /** Already entered in a planned grading. */
  inSessionId: Id<"gradingSession"> | null;
}

export interface GradingReadinessList {
  teamId: Id<"team">;
  /** null when the team's sport has no grades. */
  ladder: GradeLadderView | null;
  /** Ready to grade first. */
  students: readonly GradingReadiness[];
}

export interface GradingHistoryEntry {
  candidateId: Id<"gradingCandidate">;
  sessionId: Id<"gradingSession">;
  title: string;
  heldOn: IsoDate;
  teamName: string;
  fromGrade: string;
  toGrade: string | null;
  outcome: Exclude<GradingOutcome, "pending">;
  /** Staff only. */
  note: string | null;
  awardId: Id<"award"> | null;
}

export interface AwardView extends Award {
  templateName: string;
  kind: AwardTemplate["kind"];
  athleteName: string;
  teamName: string | null;
  issuedByName: string;
  certificate: CertificateView;
  share: { allowed: boolean; minor: boolean; reason: string | null };
  can: { revoke: boolean };
}

export interface AwardShare {
  certificate: CertificateView;
  /** The text handed to the share sheet (first name only for a minor). */
  text: string;
}

// --- assessments ---------------------------------------------------------------------------------

/** One saved player-card assessment (`GET /development/athletes/:athleteId/assessments`). */
export interface AthleteAssessment {
  id: string;
  enrollmentId: Id<"enrollment">;
  athleteId: Id<"athlete">;
  teamId: Id<"team">;
  sportKey: SportKey;
  seasonId: Id<"season"> | null;
  seasonName: string | null;
  values: AttributeValues;
  /** Attribute keys this assessment changed. */
  changed: readonly string[];
  /** Staff only (null for families). */
  note: string | null;
  assessedByName: string;
  assessedAt: Iso;
}

/** Development › Overview (`GET /development/overview`, staff only). */
export interface DevelopmentOverview {
  /** Active athletes on a team the caller covers. */
  athletes: number;
  /** Of those, athletes assessed in the last 90 days. */
  assessedRecently: number;
  assessmentsLast30Days: number;
  /** All four categories, always (`skillSummary`). */
  categories: readonly SkillCategorySummary[];
  /** The latest assessments, newest first (no notes). */
  recent: readonly {
    id: string;
    athleteId: Id<"athlete">;
    athleteName: string;
    sportKey: SportKey;
    assessedByName: string;
    assessedAt: Iso;
  }[];
}

// --- surface -------------------------------------------------------------------------------------

export interface DevelopmentApi {
  // performance tests
  testBattery(teamId: Id<"team">): Promise<TestBatteryView>;
  testSessions(query?: { teamId?: Id<"team"> }): Promise<readonly TestSessionRow[]>;
  testSession(id: Id<"testSession">): Promise<TestSessionDetail>;
  /** Bulk entry: one call per session grid. Coaches of the team, or academy staff with `development.tests.record`. */
  recordTestResults(input: RecordTestResultsInput): Promise<RecordTestResultsOutcome>;
  teamTestBoard(teamId: Id<"team">): Promise<TeamTestBoard>;
  /** Coach / staff, the athlete themself, or a guardian. */
  athletePerformance(athleteId: Id<"athlete">): Promise<AthletePerformance>;
  /** Every saved assessment of an athlete, newest first (same readers as the athlete). */
  athleteAssessments(athleteId: Id<"athlete">): Promise<readonly AthleteAssessment[]>;
  /** Staff: skills by category across the teams they cover, assessment coverage, latest ones. */
  developmentOverview(): Promise<DevelopmentOverview>;
  normTable(testKey: string): Promise<NormTableView>;
  /** Owners / admins: the academy's own rows for a test; empty rows reset it to the coded norms. */
  saveNormTable(
    input: Idempotent & { testKey: string; rows: readonly NormRow[] },
  ): Promise<NormTableView>;
  pbSuggestions(query?: {
    status?: SuggestionStatus;
    athleteId?: Id<"athlete">;
  }): Promise<readonly PbSuggestionView[]>;
  /** Approve writes the card attribute (the coach's decision); a changed card aborts. */
  decidePbSuggestion(
    input: Idempotent & {
      suggestionId: Id<"suggestion">;
      decision: "approve" | "reject";
      note?: string;
    },
  ): Promise<PbSuggestionView>;

  // pathways
  pathways(): Promise<readonly PathwayView[]>;
  pathwayBoard(id: Id<"pathway">): Promise<PathwayBoard>;
  savePathway(input: Idempotent & PathwayDraft): Promise<PathwayView>;
  recommendForPromotion(
    input: Idempotent & {
      pathwayId: Id<"pathway">;
      athleteId: Id<"athlete">;
      recommended: boolean;
    },
  ): Promise<PathwayBoard>;
  /** Opens a team transfer into the next stage (approved in Athletes → Transfers). */
  promoteAthlete(
    input: Idempotent & {
      pathwayId: Id<"pathway">;
      athleteId: Id<"athlete">;
      toTeamId: Id<"team">;
      effectiveOn: IsoDate;
      /** Required when a criterion isn't met. */
      overrideReason?: string;
    },
  ): Promise<PathwayBoard>;

  // scouting (restricted: never visible to athletes or guardians)
  scoutingOverview(): Promise<ScoutingOverview>;
  scoutingNotes(subject: ScoutingSubject): Promise<readonly ScoutingNoteView[]>;
  addScoutingNote(
    input: Idempotent & {
      subject: ScoutingSubject;
      visibility: ScoutingVisibility;
      rating: number;
      tags: readonly string[];
      body: string;
      context?: string | null;
    },
  ): Promise<ScoutingNoteView>;
  saveProspect(input: Idempotent & ProspectDraft): Promise<ProspectView>;
  saveWatchList(
    input: Idempotent & {
      id?: Id<"watchList">;
      name: string;
      sportKey: SportKey | null;
      visibility: "private" | "coaches";
    },
  ): Promise<WatchListView>;
  setWatchListEntry(
    input: Idempotent & {
      watchListId: Id<"watchList">;
      subject: ScoutingSubject;
      on: boolean;
      note?: string | null;
    },
  ): Promise<WatchListView>;
  /** Records the invite and, when CRM is available, creates a lead for the trial. */
  inviteProspectToTrial(
    input: Idempotent & { prospectId: Id<"prospect">; trialOn: IsoDate | null },
  ): Promise<ProspectView>;

  // awards
  awardTemplates(): Promise<readonly AwardTemplateView[]>;
  saveAwardTemplate(input: Idempotent & AwardTemplateDraft): Promise<AwardTemplateView>;
  awards(query?: {
    athleteId?: Id<"athlete">;
    templateId?: Id<"awardTemplate">;
  }): Promise<readonly AwardView[]>;
  issueAward(
    input: Idempotent & {
      templateId: Id<"awardTemplate">;
      athleteId: Id<"athlete">;
      teamId?: Id<"team"> | null;
      level?: string | null;
      period?: string | null;
      reason?: string | null;
    },
  ): Promise<AwardView>;
  revokeAward(input: Idempotent & { awardId: Id<"award">; reason: string }): Promise<AwardView>;
  /** The shareable certificate — refused (`failed_precondition`) without a minor's consent. */
  shareAward(awardId: Id<"award">): Promise<AwardShare>;
  /** Live certificates as one printable PDF (staff; at most 200). */
  exportCertificatesPdf(query: {
    awardIds?: readonly Id<"award">[];
    templateId?: Id<"awardTemplate">;
    athleteId?: Id<"athlete">;
    teamId?: Id<"team">;
  }): Promise<CertificatesPdf>;

  // gradings (row 2.34)
  gradings(query?: {
    teamId?: Id<"team">;
    status?: GradingSessionStatus;
  }): Promise<readonly GradingSessionRow[]>;
  grading(id: Id<"gradingSession">): Promise<GradingSessionDetail>;
  gradingReadiness(teamId: Id<"team">): Promise<GradingReadinessList>;
  athleteGradings(athleteId: Id<"athlete">): Promise<readonly GradingHistoryEntry[]>;
  /** The team's coaches / staff with `playercard.assess`; students must be ready to grade. */
  createGrading(
    input: Idempotent & {
      teamId: Id<"team">;
      title: string;
      heldOn: IsoDate;
      examinerName?: string;
      enrollmentIds?: readonly Id<"enrollment">[];
    },
  ): Promise<GradingSessionDetail>;
  updateGrading(
    input: Idempotent & {
      id: Id<"gradingSession">;
      version: number;
      title?: string;
      heldOn?: IsoDate;
      examinerName?: string;
      add?: readonly Id<"enrollment">[];
      remove?: readonly Id<"gradingCandidate">[];
    },
  ): Promise<GradingSessionDetail>;
  /** A pass moves the card to the next grade and issues the certificate; it is final. */
  recordGradingResult(
    input: Idempotent & {
      id: Id<"gradingSession">;
      candidateId: Id<"gradingCandidate">;
      outcome: Exclude<GradingOutcome, "pending">;
      note?: string | null;
    },
  ): Promise<GradingSessionDetail>;
  completeGrading(
    input: Idempotent & { id: Id<"gradingSession">; version: number },
  ): Promise<GradingSessionDetail>;
  cancelGrading(
    input: Idempotent & { id: Id<"gradingSession">; version: number; reason: string },
  ): Promise<GradingSessionDetail>;
}
