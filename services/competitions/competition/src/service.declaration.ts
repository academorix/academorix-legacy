import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the competition service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 14 of 37 endpoints are generated, 23 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "competition",
  summary: `competition — competitions (league, cup, gala, tournament), generated fixtures, results
validated by the sport's rules, standings with the sport's points and tie-breakers, gala
times → personal bests (through development). Our fixtures become schedule match events
through the \`fixture-changed\` event (scheduling owns the event).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "competition",
    migrations: "./migrations",
    entities: [
      "CompTeamRow",
      "CompAthleteRow",
      "CompSquadRow",
      "CompGuardianRow",
      "CompetitionRow",
      "EntryRow",
      "FixtureRow",
      "MatchEventRow",
      "LadderRow",
      "LadderPlayerRow",
      "LadderChallengeRow",
      "ScoreboardLinkRow",
      "ScoreboardTokenRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  // Written by hand (erasure.ts): the global scoreboard_tokens rows go with the academy too.
  erasure: { mode: "hand" },
  resources: {
    topics: [
      { name: "fixture-changed", export: "fixtureChanged", file: "./infra/topics" },
      { name: "match-events", export: "matchEvents", file: "./infra/topics" },
    ],
  },
  order: [
    "competition",
    "createCompetition",
    "rescheduleFixture",
    "createLadder",
    "updateLadder",
    "addLadderPlayer",
    "reorderLadder",
    "challengeLadderPlayer",
    "enterLadderResult",
    "forfeitLadderChallenge",
    "withdrawLadderChallenge",
    "matchEventLog",
    "confirmFullTime",
    "matchLive",
  ],
  handWritten: {
    endpoints: [
      // the endpoint is called as a function from other code of its own file
      { export: "competitions", file: "./modules/competition/actions/endpoints.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "fixtures", file: "./modules/competition/actions/endpoints.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "fixture", file: "./modules/competition/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "enterFixtureResult", file: "./modules/competition/actions/endpoints.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "archiveCompetition", file: "./modules/competition/actions/endpoints.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "addCompetitionEntry", file: "./modules/competition/actions/endpoints.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      {
        export: "withdrawCompetitionEntry",
        file: "./modules/competition/actions/endpoints.action",
      },
      // a return before the transaction (an early answer)
      { export: "cancelFixture", file: "./modules/competition/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedDemoMatchDay", file: "./database/seeders/demo-match-day.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./modules/competition/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "linkFixtureEvent", file: "./modules/competition/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "videoFixture", file: "./modules/competition/actions/video-fixture" },
      // the endpoint is called as a function from other code of its own file
      { export: "ladders", file: "./modules/ladders/actions/ladders.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "ladder", file: "./modules/ladders/actions/ladders.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "archiveLadder", file: "./modules/ladders/actions/ladders.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "removeLadderPlayer", file: "./modules/ladders/actions/ladders.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "syncMatchEvents", file: "./modules/match_day/events/match-events.event" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "voidMatchEvent", file: "./modules/match_day/events/match-events.event" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "matchFacts", file: "./modules/match_day/events/match-events.event" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      {
        export: "importPastMatches",
        file: "./modules/competition/actions/past-matches-import.action",
      },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "siteResultTeams", file: "./modules/competition/actions/site-results.action" },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "teamSite", file: "./modules/competition/actions/site-results.action" },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "saveTeamSite", file: "./modules/competition/actions/site-results.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteResults", file: "./modules/competition/actions/site-results.action" },
      // live scoreboard links (L-C1, ACA-1452): a second transaction (the global token table, withGlobal)
      { export: "createScoreboardLink", file: "./modules/competition/actions/scoreboard-links" },
      // live scoreboard links (L-C1, ACA-1452): written by hand in their own file beside the public read
      { export: "scoreboardLinks", file: "./modules/competition/actions/scoreboard-links" },
      // live scoreboard links (L-C1, ACA-1452): a second transaction (the global token table, withGlobal)
      { export: "revokeScoreboardLink", file: "./modules/competition/actions/scoreboard-links" },
      // PUBLIC (auth: false): the token is the credential; a global read before the tenant's (withGlobal)
      { export: "publicScoreboardLink", file: "./modules/competition/actions/scoreboard-links" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "athleteSeasonMatches", file: "./modules/competition/actions/season-reads" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "receptionScores", file: "./modules/competition/actions/season-reads" },
    ],
  },
});
