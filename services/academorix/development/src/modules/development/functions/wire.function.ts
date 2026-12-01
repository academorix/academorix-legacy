/*
 * Wire types for development, field-for-field with the @academorix/api `DevelopmentApi`
 * contract (branded ids and literal unions widen to string). `platform/service-kit/__tests__/contracts.test.ts` checks the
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
  /** The academy replaced some rows of the coded norms for this test. */
  custom: boolean;
  /** Owners / admins (`settings.tenant.edit`) may edit or reset the table. */
  canEdit: boolean;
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

/** One skill category across the athletes the caller covers (`skillSummary`). */
export interface SkillCategorySummaryWire {
  category: string;
  rated: number;
  current: number | null;
  previous: number | null;
  improving: number;
  steady: number;
  declining: number;
}

export interface RecentAssessmentWire {
  id: string;
  athleteId: string;
  athleteName: string;
  sportKey: string;
  assessedByName: string;
  assessedAt: string;
}

/** `GET /development/overview` — Development › Overview (plan §27). */
export interface DevelopmentOverviewWire {
  /** Active athletes on a team the caller covers. */
  athletes: number;
  /** Of those, athletes assessed in the last 90 days. */
  assessedRecently: number;
  /** Assessments saved in the last 30 days. */
  assessmentsLast30Days: number;
  categories: SkillCategorySummaryWire[];
  /** The latest assessments, newest first (no notes). */
  recent: RecentAssessmentWire[];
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
  /** When set, the award issues by itself (row 2.34); null = issued by hand. */
  autoRule: AwardAutoRuleWire | null;
}

/** `attendance_streak` (sessions), `goal_achieved`, `grade_passed` (grade or null = any). */
export interface AwardAutoRuleWire {
  trigger: string;
  sessions?: number;
  grade?: string | null;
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
  /** null for an automatic grant. */
  issuedBy: string | null;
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

/** Certificates as one printable PDF (row 2.34): base64 content, built per request. */
export interface CertificatesPdfWire {
  filename: string;
  contentType: "application/pdf";
  content: string;
  count: number;
}

// --- gradings (row 2.34) ----------------------------------------------------------------------

export interface GradeLadderWire {
  attribute: string;
  stripesAttribute: string;
  maxStripes: number;
  order: string[];
}

export interface GradingSessionRowWire {
  id: string;
  teamId: string;
  teamName: string;
  sportKey: string;
  title: string;
  heldOn: string;
  examinerName: string;
  status: string;
  createdByName: string;
  createdAt: string;
  completedAt: string | null;
  version: number;
  tally: { candidates: number; passed: number; failed: number; absent: number; pending: number };
  canManage: boolean;
}

export interface GradingCandidateWire {
  id: string;
  enrollmentId: string;
  athleteId: string;
  athleteName: string;
  fromGrade: string;
  fromStripes: number;
  outcome: string;
  toGrade: string | null;
  note: string | null;
  awardId: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
}

export interface GradingSessionDetailWire {
  session: GradingSessionRowWire;
  ladder: GradeLadderWire;
  candidates: GradingCandidateWire[];
}

/** A student of a graded team and where they stand (the "ready to grade" list). */
export interface GradingReadinessWire {
  enrollmentId: string;
  athleteId: string;
  athleteName: string;
  grade: string | null;
  stripes: number;
  maxStripes: number;
  next: string | null;
  readyToGrade: boolean;
  /** Why they can't be entered yet; null when they can. */
  blocker: string | null;
  /** Already a candidate in a planned grading. */
  inSessionId: string | null;
}

export interface GradingReadinessListWire {
  teamId: string;
  ladder: GradeLadderWire | null;
  students: GradingReadinessWire[];
}

/** One passed or failed grading on an athlete's record (newest first). */
export interface GradingHistoryEntryWire {
  candidateId: string;
  sessionId: string;
  title: string;
  heldOn: string;
  teamName: string;
  fromGrade: string;
  toGrade: string | null;
  outcome: string;
  note: string | null;
  awardId: string | null;
}

// --- goals -------------------------------------------------------------------------------------

export interface GoalTargetWire {
  attribute: string | null;
  metricKey: string | null;
  unit: string | null;
  direction: string;
  commitment: string | null;
  baseline: number | null;
  target: number | null;
}

export interface GoalProgressWire {
  current: number | null;
  pct: number;
  expectedPct: number;
  onTrack: boolean;
  pace: string;
  met: boolean;
  daysLeft: number;
}

export interface GoalCanWire {
  approve: boolean;
  decline: boolean;
  checkIn: boolean;
  /** A check-in may carry photos: `checkIn` and the minors photo-consent rule both allow it. */
  attachPhoto: boolean;
  cheer: boolean;
  confirmMilestone: boolean;
  extend: boolean;
  drop: boolean;
}

export interface GoalViewWire {
  id: string;
  athleteId: string;
  athleteName: string;
  teamId: string | null;
  teamName: string | null;
  sport: string;
  type: string;
  title: string;
  description: string | null;
  status: string;
  source: string;
  target: GoalTargetWire;
  targetLabel: string;
  targetSummary: string | null;
  createdBy: string;
  createdByName: string;
  role: string;
  approvedBy: string | null;
  approvedByName: string | null;
  startedOn: string;
  dueDate: string;
  createdAt: string;
  achievedAt: string | null;
  reason: string | null;
  visibility: string;
  progress: GoalProgressWire;
  numbersHidden: boolean;
  checkIns: number;
  cheers: number;
  can: GoalCanWire;
}

export interface GoalHistoryPointWire {
  at: string;
  value: number | null;
  pct: number;
  source: string;
}

/** A check-in photo: a signed download URL (5 minutes), null while the virus scan runs. */
export interface GoalCheckInPhotoWire {
  fileId: string;
  url: string | null;
}

export interface GoalCheckInViewWire {
  id: string;
  date: string;
  value: number | null;
  note: string | null;
  /** Empty when there are none, or while photo consent is missing for a minor. */
  photos: GoalCheckInPhotoWire[];
  /** The check-in has photos that the minors photo-consent rule keeps unseen for now. */
  photosWithheld: boolean;
  byName: string;
  byRole: string;
  createdAt: string;
}

export interface GoalCheerViewWire {
  id: string;
  message: string;
  byName: string;
  createdAt: string;
}

export interface GoalEventViewWire {
  at: string;
  kind: string;
  byName: string;
  note: string | null;
}

export interface GoalDetailWire extends GoalViewWire {
  history: GoalHistoryPointWire[];
  checkInList: GoalCheckInViewWire[];
  cheerList: GoalCheerViewWire[];
  timeline: GoalEventViewWire[];
}

export interface AthleteGoalsWire {
  athleteId: string;
  athleteName: string;
  age: number;
  numbersHidden: boolean;
  limit: number;
  activeCount: number;
  current: GoalViewWire[];
  past: GoalViewWire[];
  can: { propose: boolean; create: boolean };
}

export interface GoalOptionsWire {
  athleteId: string;
  sport: string;
  teamId: string | null;
  numbersHidden: boolean;
  defaultDueDate: string;
  attributes: { key: string; label: string; max: number | null; current: number | null }[];
  metrics: {
    key: string;
    label: string;
    unit: string;
    direction: string;
    latest: number | null;
  }[];
  commitments: string[];
  startsAs: string;
}

export interface GoalStatusCountsWire {
  proposed: number;
  active: number;
  achieved: number;
  missed: number;
  dropped: number;
  declined: number;
}

export interface TeamGoalsOverviewWire {
  team: TeamRefWire | null;
  counts: GoalStatusCountsWire;
  behind: number;
  dueSoon: number;
  proposals: GoalViewWire[];
  behindGoals: GoalViewWire[];
  dueSoonGoals: GoalViewWire[];
  recentlyAchieved: GoalViewWire[];
  /** Goals achieved / missed in the last 30 days and in the 30 before (by their settled date). */
  settled: {
    achieved: { value: number; previous: number };
    missed: { value: number; previous: number };
  };
}

export interface GoalSettingsViewWire {
  goalLimit: number;
  canManage: boolean;
}

// --- share links -------------------------------------------------------------------------------

/** The public snapshot behind a share token (`ShareSnapshot`). */
export interface ShareSnapshotWire {
  kind: string;
  locale: string;
  displayName: string | null;
  sportKey: string | null;
  sportName: string | null;
  headline: string;
  detail: string | null;
  academyName: string | null;
  achievedOn: string;
  accent: string;
  expiresAt: string;
}

/** A created link (`ShareLink`): the raw token is returned here once and never again. */
export interface ShareLinkWire {
  token: string;
  url: string;
  expiresAt: string;
  text: string;
  snapshot: ShareSnapshotWire;
}

/** `GET /public/shares/:token` — `null` for an unknown, expired or revoked token. */
export interface PublicShareWire {
  snapshot: ShareSnapshotWire | null;
}

// --- player card extras (PlayerCardApi) ---------------------------------------------------------

/** `CardSettings`: the academy-wide card setting (Settings → Sports → Player card). */
export interface CardSettingsWire {
  hideNumbersUnderAge: number | null;
}

/** `GET /development/player-card/settings` (`CardSettingsView`). */
export interface CardSettingsViewWire {
  settings: CardSettingsWire;
  canManage: boolean;
}

/** `SpecialCardView`: a coach-awarded special card, labelled. */
export interface SpecialCardViewWire {
  id: string;
  kind: string;
  athleteId: string;
  sportKey: string;
  title: string | null;
  awardedOn: string;
  awardedBy: string;
  createdAt: string;
  label: string;
  awardedByName: string;
}

/** `CardPortrait` — consent already applied (`silhouette` + reason, or a photo / cut-out uri). */
export interface CardPortraitWire {
  kind: string;
  uri?: string;
  reason?: string;
}

/** `GET /development/athletes/:athleteId/card-extras` (`PlayerCardExtras`). */
export interface PlayerCardExtrasWire {
  athleteId: string;
  numbersHidden: boolean;
  hideNumbersUnderAge: number | null;
  specials: SpecialCardViewWire[];
  portrait: CardPortraitWire;
  photoConsent: boolean;
  /** The stylised avatar's render (`avatar_render` file), null without one or without consent. */
  avatarFileId: string | null;
  /** Match Day (`match.realtimeProfiles`): the current season's match totals; null when none recorded. */
  season: SeasonMatchStatsWire | null;
  can: { awardSpecial: boolean; setPhoto: boolean; makeAvatar: boolean };
}

/** Match Day: an athlete's season totals from the match log (counts only) and their milestones. */
export interface SeasonMatchStatsWire {
  seasonKey: string;
  appearances: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  /** first_goal | ten_appearances | hat_trick, each with its award (the apps celebrate it once). */
  milestones: { kind: string; awardId: string | null; fixtureId: string }[];
}

// --- coach notes ---------------------------------------------------------------------------------

export interface CoachNoteWire {
  id: string;
  athleteId: string;
  athleteName: string;
  teamId: string;
  teamName: string;
  authorName: string;
  body: string;
  visibility: string;
  period: string | null;
  sharedAt: string | null;
  createdAt: string;
  /** The viewer may share / unshare it (the author, or staff who may assess on its team). */
  canShare: boolean;
}

export interface CoachNoteListWire {
  items: CoachNoteWire[];
  nextCursor: string | null;
  /** The viewer may add a note here (staff who may assess on one of the athlete's teams). */
  canAdd: boolean;
}
