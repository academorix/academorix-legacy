import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the studio service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * packages/academorix/cli/src/core/scripts/codemod/codemods/to-declaration.script.mjs; 11 of 47 endpoints are generated, 36 stay by hand.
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
      "SeasonPlanRow",
      "BoardVersionRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `studio's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — drills, plans, formations, line-ups, boards and their Live Board
documents are the academy's own content. \`requested\` / \`cancelled\` change nothing.
Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [{ name: "studio-record-changed", export: "recordChanged", file: "./infra/topics" }],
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
      { export: "proposeStudioBoardChanges", file: "./modules/ai/actions/ai.action" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "studioTeams", file: "./modules/boards/actions/boards.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioSquad", file: "./modules/boards/actions/boards.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioBoard", file: "./modules/boards/actions/boards.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "saveStudioBoard", file: "./modules/boards/actions/boards.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "recordStudioBoardBatches", file: "./modules/boards/actions/boards.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioRecordAccess", file: "./modules/boards/actions/collab.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioBoardDocument", file: "./modules/boards/actions/collab.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "saveStudioBoardDocument", file: "./modules/boards/actions/collab.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "studioRecordReaders", file: "./modules/boards/actions/collab.action" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "saveStudioCurriculum", file: "./modules/library/actions/curricula.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "archiveStudioCurriculum", file: "./modules/library/actions/curricula.action" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "planFromCurriculumUnit", file: "./modules/library/actions/curricula.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // the generator refuses the declaration: G1, action saveStudioDrill: SaveDrillRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "saveStudioDrill", file: "./modules/library/actions/drills.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "voidMapEvent", file: "./modules/event_maps/actions/event-map.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "teamEventMap", file: "./modules/event_maps/actions/event-map.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "athleteEventMap", file: "./modules/event_maps/actions/event-map.action" },
      // the generator refuses the declaration: G1, action createStudioFormation: CreateFormationRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "createStudioFormation", file: "./modules/planning/actions/formations.action" },
      // the generator refuses the declaration: G1, action updateStudioFormation: UpdateFormationRequest extends another type; a named request is read from its own members, so declare them in the interface itself
      { export: "updateStudioFormation", file: "./modules/planning/actions/formations.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioLineup", file: "./modules/planning/actions/lineups.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "saveStudioLineup", file: "./modules/planning/actions/lineups.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioPlanStaff", file: "./modules/studio/actions/plan-staff.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "sendStudioPlanToCoaches", file: "./modules/studio/actions/plan-staff.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "studioPlan", file: "./modules/planning/actions/plans.action" },
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "saveStudioPlan", file: "./modules/planning/actions/plans.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 2 transactions
      { export: "createStudioProp", file: "./modules/props/actions/props.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "eventMapRetentionDaily", file: "./modules/event_maps/actions/retention.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "archiveSampleBoards", file: "./modules/studio/actions/sample-purge.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioSeason", file: "./modules/studio/actions/season.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioSeasonWeek", file: "./modules/studio/actions/season.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "saveStudioSeasonWeek", file: "./modules/studio/actions/season.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "saveStudioSeasonPhase", file: "./modules/studio/actions/season.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "removeStudioSeasonPhase", file: "./modules/studio/actions/season.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "startStudioSeason", file: "./modules/studio/actions/season.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "draftStudioSession", file: "./modules/ai/actions/session-draft.action" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction: the action is not a literal
      { export: "archiveStudioItem", file: "./modules/planning/actions/sessions.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "sessionStudio", file: "./modules/planning/actions/sessions.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "attachToSession", file: "./modules/planning/actions/sessions.action" },
      // a return before the transaction (an early answer)
      { export: "myRoles", file: "./modules/planning/actions/sessions.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "myRole", file: "./modules/planning/actions/sessions.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioBoardVersions", file: "./modules/studio/actions/versions.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "studioBoardVersion", file: "./modules/studio/actions/versions.action" },
      // written by hand in studio-to-canvas after this declaration; not yet run through the generator
      { export: "restoreStudioBoardVersion", file: "./modules/studio/actions/versions.action" },
    ],
  },
});
