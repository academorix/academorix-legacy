import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the front-desk service (Encore name `frontdesk`): what
 * tools/scripts/gen-service.mjs reads (it never runs this file). Texts (summary, doc, request,
 * response) are copied character for character from the source they replace.
 *
 * Generated: the six reads that run an input check which needs the caller or another service
 * BEFORE the connection (`prepare` with the caller, awaited) and `openTill` (a call to tenancy
 * inside the replay, ahead of the database: `before`; tag `financial`). The seven boilerplate
 * files, the six subscriptions and the visitor-retention cron are generated too.
 *
 * Written by hand, listed under handWritten, byte for byte as they are today: everything that
 * calls another service between or inside transactions, has more than one audit line or
 * transaction, a dynamic audit action, no replay, or is a POST read. The child-safety endpoints
 * `visitorLog`, `stationBoard`, `checkInVisitor`, `checkOutVisitor` and `assignVisitorEscort`
 * are supported by the generator (`http.tags`, `finish.caller`) but stay where they are:
 * `services/lib/read-only.test.ts` pins the file of each owner-reviewed tag, so moving them is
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
    summary: `front-desk's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — the till, passes, visitors and approvals are operational /
personal data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes
zero rows.`,
  },
  generated: {
    subscriptions: [
      {
        name: "frontdesk-approvals-refunds",
        export: "_refunds",
        topic: { file: "../../money/commerce/events", export: "refundChanged" },
        handler: { file: "./approvals", export: "onRefundChanged" },
      },
      {
        name: "frontdesk-approvals-extra-sessions",
        export: "_extraSessions",
        topic: { file: "../../money/commerce/events", export: "extraSessionChanged" },
        handler: { file: "./approvals", export: "onExtraSessionChanged" },
      },
      {
        name: "frontdesk-approvals-transfers",
        export: "_transfers",
        topic: { file: "../people/events", export: "transferChanged" },
        handler: { file: "./approvals", export: "onTransferChanged" },
      },
      {
        name: "frontdesk-approvals-documents",
        export: "_documents",
        topic: { file: "../people/events", export: "documentChanged" },
        handler: { file: "./approvals", export: "onDocumentChanged" },
      },
      {
        name: "frontdesk-invoices",
        export: "_invoices",
        topic: { file: "../../money/commerce/events", export: "invoiceChanged" },
        handler: { file: "./approvals", export: "onInvoiceChanged" },
      },
      {
        name: "frontdesk-settings-cache",
        export: "_frontDeskSettingsCache",
        topic: { file: "../../platform/settings/events", export: "settingsChanged" },
        handler: {
          file: "./src/modules/front_desk/services/settings-read.service",
          export: "onSettingsChanged",
        },
      },
    ],
    crons: [
      {
        name: "frontdesk-visitor-retention",
        export: "_visitorRetention",
        title: "Redact visitor names 30 days after sign-out",
        schedule: "30 2 * * *",
        endpoint: { file: "./visitors", export: "redactVisitorsDaily" },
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
        file: "./src/modules/front_desk/actions/passes.action",
        export: "prepareDayPassVenues",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "{ venues: DayPassVenueViewWire[] }",
      typeImports: [{ from: "./wire", names: ["DayPassVenueViewWire"] }],
      handler: {
        file: "./src/modules/front_desk/actions/passes.action",
        export: "dayPassVenuesHandler",
      },
    },
    {
      kind: "query",
      name: "dayPasses",
      doc: "Passes valid on `date`, newest sale first.",
      http: { method: "GET", path: "/front-desk/day-passes", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./src/modules/front_desk/actions/passes.action",
        export: "prepareDayPasses",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "{ passes: DayPassViewWire[] }",
      typeImports: [{ from: "./wire", names: ["DayPassViewWire"] }],
      handler: {
        file: "./src/modules/front_desk/actions/passes.action",
        export: "dayPassesHandler",
      },
    },
    {
      kind: "query",
      name: "tillState",
      doc: "The caller's till (open or waiting for review) and what they may do.",
      http: { method: "GET", path: "/front-desk/till", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./src/modules/front_desk/actions/till.action",
        export: "prepareTillState",
        caller: true,
        async: true,
      },
      request: null,
      response: "TillStateWire",
      typeImports: [{ from: "./wire", names: ["TillStateWire"] }],
      handler: { file: "./src/modules/front_desk/actions/till.action", export: "tillStateHandler" },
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
      prepare: { file: "./src/modules/front_desk/actions/till.action", export: "prepareOpenTill" },
      before: { file: "./src/modules/front_desk/actions/till.action", export: "openTillBefore" },
      request: '{ idempotencyKey: Header<"Idempotency-Key">; floatMinor: number }',
      response: "TillSessionWire",
      typeImports: [{ from: "./wire", names: ["TillSessionWire"] }],
      handler: { file: "./src/modules/front_desk/actions/till.action", export: "openTillHandler" },
    },
    {
      kind: "query",
      name: "tillDay",
      doc: `The day at the desk (end of day / Z-report): every till opened that day with its movements,
plus the day's totals and the tills still waiting for a review (any day).`,
      http: { method: "GET", path: "/front-desk/till/day", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./src/modules/front_desk/actions/till.action",
        export: "prepareTillDay",
        caller: true,
        async: true,
      },
      request: '{ date?: Query<"date"> }',
      response: "TillDayWire",
      typeImports: [{ from: "./wire", names: ["TillDayWire"] }],
      handler: { file: "./src/modules/front_desk/actions/till.action", export: "tillDayHandler" },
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
        file: "./src/modules/front_desk/actions/till.action",
        export: "prepareTillReceipt",
        caller: true,
        async: true,
      },
      request: "{ movementId: string }",
      response: "TillReceiptWire",
      typeImports: [{ from: "./wire", names: ["TillReceiptWire"] }],
      handler: {
        file: "./src/modules/front_desk/actions/till.action",
        export: "tillReceiptHandler",
      },
    },
    {
      kind: "query",
      name: "approvals",
      doc: "Everything waiting for a decision the caller can see. `approvals.view`.",
      http: { method: "GET", path: "/front-desk/approvals", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./approvals", export: "prepareApprovals", caller: true },
      request: '{ kind?: Query<"kind"> }',
      response: "ApprovalInboxWire",
      typeImports: [{ from: "./wire", names: ["ApprovalInboxWire"] }],
      handler: { file: "./approvals", export: "approvalsHandler" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "visitorLog", file: "./visitors" },
      { export: "checkInVisitor", file: "./visitors" },
      { export: "checkOutVisitor", file: "./visitors" },
      { export: "assignVisitorEscort", file: "./visitors" },
      { export: "stationBoard", file: "./station" },
      { export: "receptionBoard", file: "./reception" },
      { export: "deskCheckIn", file: "./reception" },
      { export: "deskVerifyPickup", file: "./reception" },
      { export: "walkInLookupEndpoint", file: "./reception" },
      { export: "stationLookup", file: "./station" },
      { export: "stationCheckIn", file: "./station" },
      { export: "frontDeskToday", file: "./src/modules/front_desk/queries/today.query" },
      { export: "redactVisitorsDaily", file: "./visitors" },
      { export: "saveDayPassVenue", file: "./src/modules/front_desk/actions/passes.action" },
      { export: "sellDayPass", file: "./src/modules/front_desk/actions/passes.action" },
      { export: "redeemDayPass", file: "./src/modules/front_desk/actions/passes.action" },
      { export: "recordTillMovement", file: "./src/modules/front_desk/actions/till.action" },
      { export: "takeTillPayment", file: "./src/modules/front_desk/actions/till.action" },
      { export: "closeTill", file: "./src/modules/front_desk/actions/till.action" },
      { export: "reviewTill", file: "./src/modules/front_desk/actions/till.action" },
      { export: "raiseApprovalRequest", file: "./approvals" },
      { export: "decideApprovals", file: "./approvals" },
      { export: "demoCoverage", file: "./src/database/seeders/demo-data.seeder" },
      { export: "purgeAll", file: "./src/database/seeders/demo-purge.seeder" },
      { export: "purgeReviewTenant", file: "./src/database/seeders/demo-purge.seeder" },
      { export: "purgeSample", file: "./src/database/seeders/demo-purge.seeder" },
    ],
  },
});
