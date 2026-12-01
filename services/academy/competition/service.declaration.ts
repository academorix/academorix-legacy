import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the competition service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 14 of 37 endpoints are generated, 23 stay by hand.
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
      { name: "fixture-changed", export: "fixtureChanged", file: "./events" },
      { name: "match-events", export: "matchEvents", file: "./events" },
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
      { export: "competitions", file: "./endpoints" },
      // the endpoint is called as a function from other code of its own file
      { export: "fixtures", file: "./endpoints" },
      // the endpoint is called as a function from other code of its own file
      { export: "fixture", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "enterFixtureResult", file: "./endpoints" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "archiveCompetition", file: "./endpoints" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "addCompetitionEntry", file: "./endpoints" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "withdrawCompetitionEntry", file: "./endpoints" },
      // a return before the transaction (an early answer)
      { export: "cancelFixture", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "seedDemoMatchDay", file: "./demo-match-day" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "linkFixtureEvent", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "videoFixture", file: "./video-fixture" },
      // the endpoint is called as a function from other code of its own file
      { export: "ladders", file: "./ladders" },
      // the endpoint is called as a function from other code of its own file
      { export: "ladder", file: "./ladders" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "archiveLadder", file: "./ladders" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "removeLadderPlayer", file: "./ladders" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "syncMatchEvents", file: "./match-events" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "voidMatchEvent", file: "./match-events" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "matchFacts", file: "./match-events" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "importPastMatches", file: "./past-matches-import" },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "siteResultTeams", file: "./site-results" },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "teamSite", file: "./site-results" },
      // the website's results and team pages (sites revamp, ACA-1987): written by hand in their own file
      { export: "saveTeamSite", file: "./site-results" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "siteResults", file: "./site-results" },
      // live scoreboard links (L-C1, ACA-1452): a second transaction (the global token table, withGlobal)
      { export: "createScoreboardLink", file: "./scoreboard-links" },
      // live scoreboard links (L-C1, ACA-1452): written by hand in their own file beside the public read
      { export: "scoreboardLinks", file: "./scoreboard-links" },
      // live scoreboard links (L-C1, ACA-1452): a second transaction (the global token table, withGlobal)
      { export: "revokeScoreboardLink", file: "./scoreboard-links" },
      // PUBLIC (auth: false): the token is the credential; a global read before the tenant's (withGlobal)
      { export: "publicScoreboardLink", file: "./scoreboard-links" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "athleteSeasonMatches", file: "./season-reads" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "receptionScores", file: "./season-reads" },
    ],
  },
});
