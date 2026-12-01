import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the front-desk service (Encore name `frontdesk`): what
 * packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this file). Texts (summary, doc, request,
 * response) are copied character for character from the source they replace.
 *
 * Every exposed endpoint, generated or written by hand, is refused by business type (ACA-2583):
 * `meta.module: "frontDesk"` here, `gate.requireModule("frontDesk", …)` in the hand-written files
 * (./gate.ts, makeTypeGate).
 *
 * Generated: the six reads that run an input check which needs the caller or another service
 * BEFORE the connection (`prepare` with the caller, awaited) and `openTill` (a call to tenancy
 * inside the replay, ahead of the database: `before`; tag `financial`). The seven boilerplate
 * files and the visitor-retention cron are generated too. The six subscriptions are written by
 * hand (approvals.ts, settings-read.ts): a subscription in a generated file is not registered in
 * an `encore test` process.
 *
 * Written by hand, listed under handWritten, byte for byte as they are today: everything that
 * calls another service between or inside transactions, has more than one audit line or
 * transaction, a dynamic audit action, no replay, or is a POST read. The child-safety endpoints
 * `visitorLog`, `stationBoard`, `checkInVisitor`, `checkOutVisitor` and `assignVisitorEscort`
 * are supported by the generator (`http.tags`, `finish.caller`) but stay where they are:
 * `services/platform/service-kit/__tests__/read-only.test.ts` pins the file of each owner-reviewed tag, so moving them is
 * the owner's call, not a side effect of the conversion.
 *
 * `stationLookups` (cache.ts) and `recordSystemAudit` + `SYSTEM` (audit-publish.ts, whose
 * request id comes from the call's trace) move verbatim to station-cache.ts and system-audit.ts:
 * the generated files would drop or change them.
 */
export const declaration = defineService({
  name: "frontdesk",
  summary: `frontdesk — the reception board (arrivals per session; the desk records Arrived / Checked
in only), walk-in lookup, the visitor log (redacted 30 days after sign-out), day passes sold
as commerce orders, and the approvals inbox (a read model; decisions call the owner).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "frontdesk",
    migrations: "./migrations",
    entities: [
      "ArrivalRow",
      "VisitorRow",
      "VenueRow",
      "PassRow",
      "ApprovalRow",
      "InvoiceRefRow",
      "SettingsRow",
      "CashierSessionRow",
      "TillMovementRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    name: "front-desk",
    summary: `front-desk's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — the till, passes, visitors and approvals are operational /
personal data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes
zero rows.`,
  },
  generated: {
    crons: [
      {
        name: "frontdesk-visitor-retention",
        export: "_visitorRetention",
        title: "Redact visitor names 30 days after sign-out",
        schedule: "30 2 * * *",
        endpoint: {
          file: "./modules/visitors/actions/visitors.action",
          export: "redactVisitorsDaily",
        },
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "dayPassVenues",
      doc: "Venues with what's left for `date`.",
      http: { method: "GET", path: "/front-desk/day-pass-venues", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/day_passes/actions/passes.action",
        export: "prepareDayPassVenues",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "{ venues: DayPassVenueViewWire[] }",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["DayPassVenueViewWire"] },
      ],
      handler: {
        file: "./modules/day_passes/actions/passes.action",
        export: "dayPassVenuesHandler",
      },
      meta: { risk: "L0", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "dayPasses",
      doc: "Passes valid on `date`, newest sale first.",
      http: { method: "GET", path: "/front-desk/day-passes", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/day_passes/actions/passes.action",
        export: "prepareDayPasses",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "{ passes: DayPassViewWire[] }",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["DayPassViewWire"] },
      ],
      handler: { file: "./modules/day_passes/actions/passes.action", export: "dayPassesHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "tillState",
      doc: "The caller's till (open or waiting for review) and what they may do.",
      http: { method: "GET", path: "/front-desk/till", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/till/actions/till.action",
        export: "prepareTillState",
        caller: true,
        async: true,
      },
      request: null,
      response: "TillStateWire",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["TillStateWire"] },
      ],
      handler: { file: "./modules/till/actions/till.action", export: "tillStateHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
    {
      kind: "action",
      name: "openTill",
      doc: "Open a till with the float counted into the drawer. One live till per cashier.",
      http: {
        method: "POST",
        path: "/front-desk/till/open",
        expose: true,
        auth: true,
        tags: ["financial"],
      },
      permission: { key: "payments.record_desk", scope: null },
      idempotency: { op: "openTill" },
      audit: { action: "till.opened" },
      prepare: { file: "./modules/till/actions/till.action", export: "prepareOpenTill" },
      before: { file: "./modules/till/actions/till.action", export: "openTillBefore" },
      request: '{ idempotencyKey: Header<"Idempotency-Key">; floatMinor: number }',
      response: "TillSessionWire",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["TillSessionWire"] },
      ],
      handler: { file: "./modules/till/actions/till.action", export: "openTillHandler" },
      meta: { risk: "L3", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "tillDay",
      doc: `The day at the desk (end of day / Z-report): every till opened that day with its movements,
plus the day's totals and the tills still waiting for a review (any day).`,
      http: { method: "GET", path: "/front-desk/till/day", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/till/actions/till.action",
        export: "prepareTillDay",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "TillDayWire",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["TillDayWire"] },
      ],
      handler: { file: "./modules/till/actions/till.action", export: "tillDayHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "tillReceipt",
      doc: "One receipt (a desk payment), for print.",
      http: {
        method: "GET",
        path: "/front-desk/till/receipts/:movementId",
        expose: true,
        auth: true,
      },
      permission: "member",
      prepare: {
        file: "./modules/till/actions/till.action",
        export: "prepareTillReceipt",
        caller: true,
        async: true,
      },
      request: "{ movementId: string }",
      response: "TillReceiptWire",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["TillReceiptWire"] },
      ],
      handler: { file: "./modules/till/actions/till.action", export: "tillReceiptHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "approvals",
      doc: "Everything waiting for a decision the caller can see. `approvals.view`.",
      http: { method: "GET", path: "/front-desk/approvals", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/approvals/actions/approvals.action",
        export: "prepareApprovals",
        caller: true,
      },
      request: '{ kind?: Query<"kind"> }',
      response: "ApprovalInboxWire",
      typeImports: [
        { from: "./modules/front_desk/functions/wire.function", names: ["ApprovalInboxWire"] },
      ],
      handler: { file: "./modules/approvals/actions/approvals.action", export: "approvalsHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
  ],
  handWritten: {
    endpoints: [
      // the reception screen's read (L-C1, ACA-1452): calls competition, notifications and tenancy after the board's session read
      { export: "receptionScreen", file: "./modules/front_desk/actions/reception-screen" },
      { export: "visitorLog", file: "./modules/visitors/actions/visitors.action" },
      { export: "checkInVisitor", file: "./modules/visitors/actions/visitors.action" },
      { export: "checkOutVisitor", file: "./modules/visitors/actions/visitors.action" },
      { export: "assignVisitorEscort", file: "./modules/visitors/actions/visitors.action" },
      { export: "stationBoard", file: "./modules/reception/actions/station.action" },
      { export: "receptionBoard", file: "./modules/front_desk/actions/reception.action" },
      { export: "deskCheckIn", file: "./modules/front_desk/actions/reception.action" },
      { export: "deskVerifyPickup", file: "./modules/front_desk/actions/reception.action" },
      { export: "walkInLookupEndpoint", file: "./modules/front_desk/actions/reception.action" },
      { export: "stationLookup", file: "./modules/reception/actions/station.action" },
      { export: "stationCheckIn", file: "./modules/reception/actions/station.action" },
      { export: "frontDeskToday", file: "./modules/reception/actions/today.action" },
      { export: "redactVisitorsDaily", file: "./modules/visitors/actions/visitors.action" },
      { export: "saveDayPassVenue", file: "./modules/day_passes/actions/passes.action" },
      { export: "sellDayPass", file: "./modules/day_passes/actions/passes.action" },
      { export: "redeemDayPass", file: "./modules/day_passes/actions/passes.action" },
      { export: "recordTillMovement", file: "./modules/till/actions/till.action" },
      { export: "takeTillPayment", file: "./modules/till/actions/till.action" },
      { export: "closeTill", file: "./modules/till/actions/till.action" },
      { export: "reviewTill", file: "./modules/till/actions/till.action" },
      { export: "raiseApprovalRequest", file: "./modules/approvals/actions/approvals.action" },
      { export: "decideApprovals", file: "./modules/approvals/actions/approvals.action" },
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
    ],
  },
});
