/*
 * Wire types for development, field-for-field with the @academorix/api `DevelopmentApi`
 * contract (branded ids and literal unions widen to string). `lib/contracts.test.ts` checks the
 * contract still fits these. The player card view is the domain's `PlayerCardView` union,
 * passed through as JSON (`unknown` on the wire, like the audit log's before / after).
 */

export type CardValuesWire = Record<string, number | string | boolean>;

export interface TeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
}

export interface PerformanceTestDefWire {
  key: string;
  label: string;
  short: string;
  unit: string;
  lowerIsBetter: boolean;
  decimals: number;
  min: number;
  max: number;
  format: string;
  description: string;
  cardAttribute?: Record<string, string>;
}

// --- performance tests -------------------------------------------------------------------------

export interface TestBatteryViewWire {
  team: TeamRefWire;
  age: number | null;
  tests: PerformanceTestDefWire[];
}

export interface TestSessionRowWire {
  id: string;
  team: TeamRefWire;
  title: string;
  testedOn: string;
  testKeys: string[];
  athletes: number;
  resultCount: number;
  personalBests: number;
  recordedByName: string;
}

export interface TestResultViewWire {
  id: string;
  sessionId: string;
  athleteId: string;
  athleteName: string;
  testKey: string;
  value: number;
  formatted: string;
  recordedAt: string;
  percentile: number | null;
  band: string | null;
  pb: boolean;
  baseline: boolean;
  improvement: number | null;
}

export interface TestRosterRowWire {
  athleteId: string;
  name: string;
  gender: string;
  age: number;
}

export interface TestSessionDetailWire extends TestSessionRowWire {
  tests: PerformanceTestDefWire[];
  roster: TestRosterRowWire[];
  results: TestResultViewWire[];
  canRecord: boolean;
}

export interface RecordedPersonalBestWire {
  athleteId: string;
  athleteName: string;
  testKey: string;
  value: number;
  formatted: string;
  previous: number | null;
  improvement: number | null;
}

export interface RecordTestResultsOutcomeWire {
  session: TestSessionDetailWire;
  personalBests: RecordedPersonalBestWire[];
  suggestions: number;
}

export interface TeamTestCellWire {
  latest: number | null;
  formatted: string;
  percentile: number | null;
  band: string | null;
  trend: string;
}

export interface TeamTestBoardWire {
  team: TeamRefWire;
  tests: PerformanceTestDefWire[];
  rows: (TestRosterRowWire & { cells: Record<string, TeamTestCellWire> })[];
}

export interface TrendWire {
  direction: string;
  changePct: number | null;
  first: number | null;
  latest: number | null;
  points: number;
}

export interface AthleteTestSummaryWire {
  test: PerformanceTestDefWire;
  latest: TestResultViewWire | null;
  best: number | null;
  bestFormatted: string;
  history: { value: number; recordedAt: string; pb: boolean }[];
  trend: TrendWire;
  median: string | null;
}

export interface AthletePerformanceWire {
  athleteId: string;
  athleteName: string;
  age: number;
  gender: string;
  sports: string[];
  tests: AthleteTestSummaryWire[];
  personalBests: TestResultViewWire[];
}

export interface PbSuggestionViewWire {
  id: string;
  athleteId: string;
  athleteName: string;
  team: TeamRefWire;
  enrollmentId: string;
  testKey: string;
  testLabel: string;
  value: number;
  formattedValue: string;
  attribute: string;
  attributeLabel: string;
  from: number | null;
  to: number;
  basis: string;
  source: string;
  status: string;
  createdAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  note: string | null;
  canDecide: boolean;
}

export interface NormRowWire {
  testKey: string;
  gender: string;
  age: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

export interface NormTableViewWire {
  test: PerformanceTestDefWire;
  source: string;
  rows: NormRowWire[];
}

// --- player card -------------------------------------------------------------------------------

export interface CardViewWire {
  enrollmentId: string;
  athleteId: string;
  athleteName: string;
  team: TeamRefWire;
  sportKey: string;
  seasonId: string | null;
  seasonName: string | null;
  values: CardValuesWire;
  /** Approved suggestions not yet saved — pre-fill for the assessment form. */
  suggested: CardValuesWire;
  overall: number | null;
  /** The domain's PlayerCardView (layout-specific). */
  card: unknown;
  version: number;
  canAssess: boolean;
}

export interface AssessmentWire {
  id: string;
  enrollmentId: string;
  athleteId: string;
  teamId: string;
  sportKey: string;
  seasonId: string | null;
  seasonName: string | null;
  values: CardValuesWire;
  changed: string[];
  /** Staff only (null for families). */
  note: string | null;
  assessedByName: string;
  assessedAt: string;
}

export interface CardEvolutionWire {
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
}

export interface SaveAssessmentOutcomeWire {
  card: CardViewWire;
  assessment: AssessmentWire;
  evolved: CardEvolutionWire | null;
  /** Approved suggestions this save applied. */
  appliedSuggestions: number;
}

export interface CardHistoryEntryWire {
  seasonId: string;
  seasonName: string;
  card: unknown;
  evolved: CardEvolutionWire | null;
}

// --- pathways & scouting -----------------------------------------------------------------------

export interface PromotionCriteriaWire {
  minAge?: number;
  minAttendancePct?: number;
  minMonthsInStage?: number;
  tests?: { testKey: string; minPercentile: number }[];
  minOverall?: number;
  coachRecommendation?: boolean;
}

export interface PathwayStageWire {
  key: string;
  label: string;
  teamIds: string[];
  criteria: PromotionCriteriaWire;
}

export interface PathwayStageViewWire extends PathwayStageWire {
  teams: TeamRefWire[];
  athleteCount: number;
}

export interface PathwayViewWire {
  id: string;
  name: string;
  sportKey: string;
  updatedAt: string;
  stages: PathwayStageViewWire[];
  canManage: boolean;
}

export interface CriterionCheckWire {
  key: string;
  label: string;
  met: boolean | null;
  detail: string;
}

export interface PromotionCandidateWire {
  athleteId: string;
  athleteName: string;
  age: number;
  team: TeamRefWire;
  enrollmentId: string;
  fromStage: { key: string; label: string };
  toStage: { key: string; label: string; teams: TeamRefWire[] };
  evaluation: { eligible: boolean; checks: CriterionCheckWire[]; metCount: number };
  recommended: boolean;
  pendingTransfer: boolean;
}

export interface PathwayBoardWire {
  pathway: PathwayViewWire;
  candidates: PromotionCandidateWire[];
  canPromote: boolean;
}

export interface ScoutingSubjectWire {
  kind: string;
  athleteId?: string;
  prospectId?: string;
}

export interface ScoutingSubjectViewWire {
  subject: ScoutingSubjectWire;
  name: string;
  detail: string;
}

export interface ScoutingNoteViewWire {
  id: string;
  subject: ScoutingSubjectViewWire;
  authorName: string;
  isMine: boolean;
  visibility: string;
  rating: number;
  tags: string[];
  body: string;
  context: string | null;
  createdAt: string;
}

export interface TrialInviteViewWire {
  invitedAt: string;
  trialOn: string | null;
  leadId: string | null;
  leadHref: string | null;
}

export interface ProspectViewWire {
  id: string;
  firstName: string;
  lastName: string;
  birthYear: number | null;
  sportKey: string;
  currentClub: string | null;
  position: string | null;
  contactName: string | null;
  contactEmail: string | null;
  createdAt: string;
  createdBy: string;
  age: number | null;
  notes: number;
  avgRating: number | null;
  watchLists: string[];
  invite: TrialInviteViewWire | null;
}

export interface WatchListViewWire {
  id: string;
  name: string;
  sportKey: string | null;
  visibility: string;
  ownerName: string;
  isMine: boolean;
  entries: {
    subject: ScoutingSubjectViewWire;
    addedAt: string;
    addedByName: string;
    note: string | null;
    avgRating: number | null;
  }[];
}

export interface ScoutingOverviewWire {
  prospects: ProspectViewWire[];
  watchLists: WatchListViewWire[];
  recentNotes: ScoutingNoteViewWire[];
  can: { write: boolean; panel: boolean; invite: boolean };
  crm: boolean;
}

// --- awards ------------------------------------------------------------------------------------

export interface CertificateWire {
  title: string;
  body: string;
  accent: string;
}

export interface AwardTemplateViewWire {
  id: string;
  kind: string;
  name: string;
  description: string;
  sportKey: string | null;
  levels: string[];
  oncePerPeriod: boolean;
  certificate: CertificateWire;
  active: boolean;
  updatedAt: string;
  issuedCount: number;
}

export interface CertificateViewWire {
  awardId: string;
  title: string;
  body: string;
  recipientName: string;
  awardName: string;
  level: string | null;
  period: string | null;
  academyName: string;
  issuedOn: string;
  accent: string;
  code: string;
}

export interface AwardViewWire {
  id: string;
  templateId: string;
  athleteId: string;
  teamId: string | null;
  level: string | null;
  period: string | null;
  reason: string | null;
  issuedAt: string;
  issuedBy: string;
  revokedAt: string | null;
  revokedReason: string | null;
  templateName: string;
  kind: string;
  athleteName: string;
  teamName: string | null;
  issuedByName: string;
  certificate: CertificateViewWire;
  share: { allowed: boolean; minor: boolean; reason: string | null };
  can: { revoke: boolean };
}

export interface AwardShareWire {
  certificate: CertificateViewWire;
  text: string;
}
