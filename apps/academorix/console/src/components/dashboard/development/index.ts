/*
 * Development (M11): performance tests, pathways & scouting, awards & certificates.
 * Routes are wired in app/router.tsx; see each view's header comment for its URLs.
 */
export {
  AthletePerformanceRoute,
  PerformanceView,
  RecordResultsRoute,
  TestSessionRoute,
} from "./performance-view";
export {
  PathwaysView,
  PromoteRoute,
  ProspectCreateRoute,
  ScoutingNoteRoute,
  ScoutingSubjectRoute,
  TrialInviteRoute,
} from "./pathways-view";
export {
  AwardDetailRoute,
  AwardsView,
  AwardTemplateCreateRoute,
  CertificatePreview,
  IssueAwardRoute,
} from "./awards-view";
export { AssessmentDetailRoute } from "./assessment-detail";
export { CoachNotesView } from "./coach-notes-view";
export { GoalsView } from "./goals-view";
export { GradingCreateRoute, GradingDetailRoute, GradingsView } from "./gradings-view";
export { DevelopmentOverviewView } from "./overview-view";
export {
  AssessmentsView,
  AthleteAssessmentsRoute,
  AthleteProgressRoute,
  ProgressView,
} from "./skills-view";
