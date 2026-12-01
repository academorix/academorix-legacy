import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the development service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 25 of 96 endpoints are generated, 71 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "development",
  summary: `development — the player card (current values + assessment history per season), performance
tests (bulk atomic results, norms, PB detection), the card-suggestion queue (coach approval;
applied only when an assessment is saved), pathways (promotion opens a transfer in people),
scouting (restricted) and awards / certificates (the minors consent rule).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "retryAfterHeader",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  edgeProof: true,
  database: {
    name: "development",
    migrations: "./migrations",
    entities: [
      "DevTeamRow",
      "DevAthleteRow",
      "DevEnrollmentRow",
      "DevGuardianRow",
      "DevMarkRow",
      "CardRow",
      "AssessmentRow",
      "SuggestionRow",
      "TestSessionRow",
      "TestResultRow",
      "MetricReadingRow",
      "PathwayRow",
      "RecommendationRow",
      "PromotionRow",
      "ProspectRow",
      "ScoutingNoteRow",
      "WatchListRow",
      "AwardTemplateRow",
      "AwardRow",
      "GradingSessionRow",
      "GradingCandidateRow",
      "DevTenantRow",
      "GoalRow",
      "GoalCheckInRow",
      "GoalCheerRow",
      "CoachNoteRow",
      "DevSettingsRow",
      "CardSettingsRow",
      "ShareRow",
      "ShareTokenRow",
      "SpecialCardRow",
      "CardPhotoRow",
      "CardAvatarRow",
      "AthleteMatchStatRow",
      "AthleteSeasonStatRow",
      "MilestoneAwardRow",
    ],
  },
  audit: { recorders: ["recordAudit"] },
  erasure: { mode: "hand" },
  resources: {
    topics: [
      { name: "card-updated", export: "cardUpdated", file: "./events" },
      { name: "award-issued", export: "awardIssued", file: "./events" },
      { name: "goal-proposed", export: "goalProposed", file: "./events" },
      { name: "goal-status-changed", export: "goalStatusChanged", file: "./events" },
      { name: "goal-achieved", export: "goalAchieved", file: "./events" },
      { name: "goal-due-soon", export: "goalDueSoon", file: "./events" },
      { name: "goal-nudged", export: "goalNudged", file: "./events" },
      { name: "goal-cheered", export: "goalCheered", file: "./events" },
      { name: "coach-note-shared", export: "coachNoteShared", file: "./events" },
    ],
  },
  order: [
    "awardTemplates",
    "shareAward",
    "playerCard",
    "athleteAssessments",
    "developmentOverview",
    "cardHistoryOf",
    "athleteGoals",
    "goal",
    "goalOptions",
    "teamGoals",
    "goalSettings",
    "gradings",
    "grading",
    "gradingReadiness",
    "athleteGradings",
    "athleteNotes",
    "coachNotes",
    "pathwayBoard",
    "scoutingOverview",
    "scoutingNotes",
    "testBattery",
    "testSessions",
    "testSession",
    "teamTestBoard",
    "athletePerformance",
  ],
  handWritten: {
    endpoints: [
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "athleteSeasonRecords", file: "./season-records" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 3 transactions
      { export: "createCardAvatar", file: "./api-avatars" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveAwardTemplate", file: "./api-awards" },
      // the endpoint is called as a function from other code of its own file
      { export: "awards", file: "./api-awards" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "issueAward", file: "./api-awards" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "revokeAward", file: "./api-awards" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "exportCertificatesPdf", file: "./api-awards" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveAssessment", file: "./api-cards" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "proposeCardSuggestion", file: "./api-cards" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordGalaTimes", file: "./api-cards" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestWearableSession", file: "./api-cards" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "createGoal", file: "./api-goals" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "decideGoal", file: "./api-goals" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "checkInGoal", file: "./api-goals" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "cheerGoal", file: "./api-goals" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "confirmMilestone", file: "./api-goals" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "extendGoal", file: "./api-goals" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "dropGoal", file: "./api-goals" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveGoalSettings", file: "./api-goals" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runGoalsDaily", file: "./api-goals" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "relayOutbox", file: "./api-goals" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "goalsDaily", file: "./api-goals" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "seedGoals", file: "./api-goals" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedGoalsDemo", file: "./api-goals" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "createGrading", file: "./api-gradings" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "updateGrading", file: "./api-gradings" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "recordGradingResult", file: "./api-gradings" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "completeGrading", file: "./api-gradings" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "cancelGrading", file: "./api-gradings" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "addCoachNote", file: "./api-notes" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "setCoachNoteVisibility", file: "./api-notes" },
      // the endpoint is called as a function from other code of its own file
      { export: "pathways", file: "./api-pathways" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "savePathway", file: "./api-pathways" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "recommendForPromotion", file: "./api-pathways" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "promoteAthlete", file: "./api-pathways" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "playerCardSettings", file: "./api-player-card" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "savePlayerCardSettings", file: "./api-player-card" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "playerCardExtras", file: "./api-player-card" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "awardSpecialCard", file: "./api-player-card" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "setCardPhoto", file: "./api-player-card" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "addScoutingNote", file: "./api-scouting" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveProspect", file: "./api-scouting" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveWatchList", file: "./api-scouting" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "setWatchListEntry", file: "./api-scouting" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "inviteProspectToTrial", file: "./api-scouting" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withGlobal
      { export: "createShareLink", file: "./api-shares" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withGlobal
      { export: "revokeShareLink", file: "./api-shares" },
      // the same revoke, token in the body (trace leak f2); shares revokeShare with the legacy row above
      { export: "revokeShareLinkByBody", file: "./api-shares" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "publicShare", file: "./api-shares" },
      // unauthenticated (auth: false): the public view, token in the body (trace leak f2)
      { export: "publicShareView", file: "./api-shares" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "recordTestResults", file: "./api-tests" },
      // the endpoint is called as a function from other code of its own file
      { export: "normTable", file: "./api-tests" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "saveNormTable", file: "./api-tests" },
      // a return before the transaction (an early answer)
      { export: "pbSuggestions", file: "./api-tests" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "decidePbSuggestion", file: "./api-tests" },
      // a return before the transaction (an early answer)
      { export: "wearableSuggestions", file: "./api-tests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedDemoMatchStats", file: "./demo-match-stats" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAthlete", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAcademy", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "digestCountsInternal", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "cardAvatarRendersInternal", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "termReviewInternal", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "goalPhotosShown", file: "./media-library" },
      // internal (expose: false), called by Showcase (spec 059): the athlete of a goal photo
      { export: "goalPhotoAthletes", file: "./media-library" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "moveDevelopmentToRegistry", file: "./settings-read" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "skillsTeam", file: "./skills" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "skillsTeams", file: "./skills" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordSkillResult", file: "./skills" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "forgetSkillResults", file: "./skills" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "storyTeamFacts", file: "./story-facts" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordVideoMeasurements", file: "./video" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "forgetVideoMeasurements", file: "./video" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "videoPurgePlacements", file: "./video" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSampleDerived", file: "./sample-purge" },
    ],
  },
});
