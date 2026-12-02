import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the development service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 25 of 96 endpoints are generated, 71 stay by hand.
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
      { name: "card-updated", export: "cardUpdated", file: "./infra/topics" },
      { name: "award-issued", export: "awardIssued", file: "./infra/topics" },
      { name: "goal-proposed", export: "goalProposed", file: "./infra/topics" },
      { name: "goal-status-changed", export: "goalStatusChanged", file: "./infra/topics" },
      { name: "goal-achieved", export: "goalAchieved", file: "./infra/topics" },
      { name: "goal-due-soon", export: "goalDueSoon", file: "./infra/topics" },
      { name: "goal-nudged", export: "goalNudged", file: "./infra/topics" },
      { name: "goal-cheered", export: "goalCheered", file: "./infra/topics" },
      { name: "coach-note-shared", export: "coachNoteShared", file: "./infra/topics" },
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
      { export: "athleteSeasonRecords", file: "./modules/development/actions/season-records" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 3 transactions
      { export: "createCardAvatar", file: "./modules/development/actions/api-avatars.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveAwardTemplate", file: "./modules/development/actions/api-awards.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "awards", file: "./modules/development/actions/api-awards.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "issueAward", file: "./modules/development/actions/api-awards.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "revokeAward", file: "./modules/development/actions/api-awards.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "exportCertificatesPdf", file: "./modules/development/actions/api-awards.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveAssessment", file: "./modules/development/actions/api-cards.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "proposeCardSuggestion", file: "./modules/development/actions/api-cards.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordGalaTimes", file: "./modules/development/actions/api-cards.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestWearableSession", file: "./modules/development/actions/api-cards.action" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "createGoal", file: "./modules/development/actions/api-goals.action" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "decideGoal", file: "./modules/development/actions/api-goals.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "checkInGoal", file: "./modules/development/actions/api-goals.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "cheerGoal", file: "./modules/development/actions/api-goals.action" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "confirmMilestone", file: "./modules/development/actions/api-goals.action" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "extendGoal", file: "./modules/development/actions/api-goals.action" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: coachWrite(...)
      { export: "dropGoal", file: "./modules/development/actions/api-goals.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveGoalSettings", file: "./modules/development/actions/api-goals.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runGoalsDaily", file: "./modules/development/actions/api-goals.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "relayOutbox", file: "./modules/development/actions/api-goals.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "goalsDaily", file: "./modules/development/actions/api-goals.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "seedGoals", file: "./modules/development/actions/api-goals.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedGoalsDemo", file: "./modules/development/actions/api-goals.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "createGrading", file: "./modules/development/actions/api-gradings.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "updateGrading", file: "./modules/development/actions/api-gradings.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "recordGradingResult", file: "./modules/development/actions/api-gradings.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "completeGrading", file: "./modules/development/actions/api-gradings.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "cancelGrading", file: "./modules/development/actions/api-gradings.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "addCoachNote", file: "./modules/development/actions/api-notes.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "setCoachNoteVisibility", file: "./modules/development/actions/api-notes.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "pathways", file: "./modules/development/actions/api-pathways.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "savePathway", file: "./modules/development/actions/api-pathways.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      {
        export: "recommendForPromotion",
        file: "./modules/development/actions/api-pathways.action",
      },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "promoteAthlete", file: "./modules/development/actions/api-pathways.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      {
        export: "playerCardSettings",
        file: "./modules/development/actions/api-player-card.action",
      },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      {
        export: "savePlayerCardSettings",
        file: "./modules/development/actions/api-player-card.action",
      },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "playerCardExtras", file: "./modules/development/actions/api-player-card.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "awardSpecialCard", file: "./modules/development/actions/api-player-card.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "setCardPhoto", file: "./modules/development/actions/api-player-card.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "addScoutingNote", file: "./modules/development/actions/api-scouting.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveProspect", file: "./modules/development/actions/api-scouting.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveWatchList", file: "./modules/development/actions/api-scouting.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "setWatchListEntry", file: "./modules/development/actions/api-scouting.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      {
        export: "inviteProspectToTrial",
        file: "./modules/development/actions/api-scouting.action",
      },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withGlobal
      { export: "createShareLink", file: "./modules/development/actions/api-shares.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): withGlobal
      { export: "revokeShareLink", file: "./modules/development/actions/api-shares.action" },
      // the same revoke, token in the body (trace leak f2); shares revokeShare with the legacy row above
      { export: "revokeShareLinkByBody", file: "./modules/development/actions/api-shares.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "publicShare", file: "./modules/development/actions/api-shares.action" },
      // unauthenticated (auth: false): the public view, token in the body (trace leak f2)
      { export: "publicShareView", file: "./modules/development/actions/api-shares.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "recordTestResults", file: "./modules/development/actions/api-tests.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "normTable", file: "./modules/development/actions/api-tests.action" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "saveNormTable", file: "./modules/development/actions/api-tests.action" },
      // a return before the transaction (an early answer)
      { export: "pbSuggestions", file: "./modules/development/actions/api-tests.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "decidePbSuggestion", file: "./modules/development/actions/api-tests.action" },
      // a return before the transaction (an early answer)
      { export: "wearableSuggestions", file: "./modules/development/actions/api-tests.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedDemoMatchStats", file: "./database/seeders/demo-match-stats.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./modules/development/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAthlete", file: "./modules/development/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAcademy", file: "./modules/development/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "digestCountsInternal", file: "./modules/development/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "cardAvatarRendersInternal",
        file: "./modules/development/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "termReviewInternal", file: "./modules/development/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "goalPhotosShown", file: "./modules/development/actions/media-library.action" },
      // internal (expose: false), called by Showcase (spec 059): the athlete of a goal photo
      { export: "goalPhotoAthletes", file: "./modules/development/actions/media-library.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "moveDevelopmentToRegistry",
        file: "./modules/development/actions/settings-read.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "skillsTeam", file: "./modules/development/actions/skills.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "skillsTeams", file: "./modules/development/actions/skills.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordSkillResult", file: "./modules/development/actions/skills.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "forgetSkillResults", file: "./modules/development/actions/skills.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "storyTeamFacts", file: "./modules/development/actions/story-facts.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordVideoMeasurements", file: "./modules/development/actions/video.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "forgetVideoMeasurements", file: "./modules/development/actions/video.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "videoPurgePlacements", file: "./modules/development/actions/video.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSampleDerived", file: "./modules/development/actions/sample-purge.action" },
    ],
  },
});
