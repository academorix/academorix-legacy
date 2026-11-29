import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the studio service: what packages/academorix/cli/src/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * packages/academorix/cli/src/scripts/codemod/codemods/to-declaration.script.mjs; 11 of 47 endpoints are generated, 36 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "studio",
  summary: `studio — Coach Studio: tactics boards (versioned board schema), drills (own / academy /
template), session plans and match-day lineups. The Agenda (scheduling) owns when / where /
who; Studio owns what happens inside. The one link is attaching a plan / lineup to a session.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "studio",
    migrations: "./migrations",
    entities: [
      "BoardRow",
      "DrillRow",
      "PlanRow",
      "LineupRow",
      "MedicalRow",
      "BoardDocumentRow",
      "FormationRow",
      "MapEventRow",
      "StudioPropRow",
      "CurriculumRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `studio's part of tenant erasure (apps/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — drills, plans, formations, line-ups, boards and their Live Board
documents are the academy's own content. \`requested\` / \`cancelled\` change nothing.
Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [{ name: "studio-record-changed", export: "recordChanged", file: "./events" }],
  },
  order: [
    "studioBoards",
    "studioCurricula",
    "studioCurriculum",
    "studioDrills",
    "forkStudioDrill",
    "tagMapEvent",
    "studioFormations",
    "studioLineups",
    "studioPlans",
    "studioProps",
    "archiveStudioProp",
  ],
  handWritten: {
    endpoints: [
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "proposeStudioBoardChanges", file: "./ai" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "studioTeams", file: "./boards" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioSquad", file: "./boards" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioBoard", file: "./boards" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveStudioBoard", file: "./boards" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "recordStudioBoardBatches", file: "./boards" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioRecordAccess", file: "./collab" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioBoardDocument", file: "./collab" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "saveStudioBoardDocument", file: "./collab" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioRecordReaders", file: "./collab" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "saveStudioCurriculum", file: "./curricula" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "archiveStudioCurriculum", file: "./curricula" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "planFromCurriculumUnit", file: "./curricula" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // the generator refuses the declaration: G1, action saveStudioDrill: SaveDrillRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "saveStudioDrill", file: "./drills" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "voidMapEvent", file: "./event-map" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "teamEventMap", file: "./event-map" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "athleteEventMap", file: "./event-map" },
      // the generator refuses the declaration: G1, action createStudioFormation: CreateFormationRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "createStudioFormation", file: "./formations" },
      // the generator refuses the declaration: G1, action updateStudioFormation: UpdateFormationRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "updateStudioFormation", file: "./formations" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioLineup", file: "./lineups" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "saveStudioLineup", file: "./lineups" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioPlanStaff", file: "./plan-staff" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "sendStudioPlanToCoaches", file: "./plan-staff" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioPlan", file: "./plans" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "saveStudioPlan", file: "./plans" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "createStudioProp", file: "./props" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "eventMapRetentionDaily", file: "./retention" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "archiveSampleBoards", file: "./sample-purge" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioSeason", file: "./season" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioSeasonWeek", file: "./season" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "saveStudioSeasonWeek", file: "./season" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "saveStudioSeasonPhase", file: "./season" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "removeStudioSeasonPhase", file: "./season" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "startStudioSeason", file: "./season" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "draftStudioSession", file: "./session-draft" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "archiveStudioItem", file: "./sessions" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "sessionStudio", file: "./sessions" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "attachToSession", file: "./sessions" },
      // a return before the transaction (an early answer)
      { export: "myRoles", file: "./sessions" },
      // the endpoint is called as a function from other code of its own file
      { export: "myRole", file: "./sessions" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioBoardVersions", file: "./versions" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioBoardVersion", file: "./versions" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "restoreStudioBoardVersion", file: "./versions" },
    ],
  },
});
