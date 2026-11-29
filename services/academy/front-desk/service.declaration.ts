import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the front-desk service (Encore name `frontdesk`): what
 * tools/scripts/gen-service.mjs reads (it never runs this file). Texts (summary, doc, request,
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
      prepare: { file: "./passes", export: "prepareDayPassVenues", caller: true, async: true },
      request: '{ date?: Query<"date"> }',
      response: "{ venues: DayPassVenueViewWire[] }",
      typeImports: [{ from: "./wire", names: ["DayPassVenueViewWire"] }],
      handler: { file: "./passes", export: "dayPassVenuesHandler" },
      meta: { risk: "L0", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "dayPasses",
      doc: "Passes valid on `date`, newest sale first.",
      http: { method: "GET", path: "/front-desk/day-passes", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./passes", export: "prepareDayPasses", caller: true, async: true },
      request: '{ date?: Query<"date"> }',
      response: "{ passes: DayPassViewWire[] }",
      typeImports: [{ from: "./wire", names: ["DayPassViewWire"] }],
      handler: { file: "./passes", export: "dayPassesHandler" },
      meta: { risk: "L1", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "tillState",
      doc: "The caller's till (open or waiting for review) and what they may do.",
      http: { method: "GET", path: "/front-desk/till", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./till", export: "prepareTillState", caller: true, async: true },
      request: null,
      response: "TillStateWire",
      typeImports: [{ from: "./wire", names: ["TillStateWire"] }],
      handler: { file: "./till", export: "tillStateHandler" },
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
      prepare: { file: "./till", export: "prepareOpenTill" },
      before: { file: "./till", export: "openTillBefore" },
      request: '{ idempotencyKey: Header<"Idempotency-Key">; floatMinor: number }',
      response: "TillSessionWire",
      typeImports: [{ from: "./wire", names: ["TillSessionWire"] }],
      handler: { file: "./till", export: "openTillHandler" },
      meta: { risk: "L3", module: "frontDesk" },
    },
    {
      kind: "query",
      name: "tillDay",
      doc: `The day at the desk (end of day / Z-report): every till opened that day with its movements,
plus the day's totals and the tills still waiting for a review (any day).`,
      http: { method: "GET", path: "/front-desk/till/day", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./till", export: "prepareTillDay", caller: true, async: true },
      request: '{ date?: Query<"date"> }',
      response: "TillDayWire",
      typeImports: [{ from: "./wire", names: ["TillDayWire"] }],
      handler: { file: "./till", export: "tillDayHandler" },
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
      prepare: { file: "./till", export: "prepareTillReceipt", caller: true, async: true },
      request: "{ movementId: string }",
      response: "TillReceiptWire",
      typeImports: [{ from: "./wire", names: ["TillReceiptWire"] }],
      handler: { file: "./till", export: "tillReceiptHandler" },
      meta: { risk: "L1", module: "frontDesk" },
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
      meta: { risk: "L1", module: "frontDesk" },
    },
  ],
  handWritten: {
    endpoints: [
      // the reception screen's read (L-C1, ACA-1452): calls competition, notifications and tenancy after the board's session read
      { export: "receptionScreen", file: "./reception-screen" },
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
      { export: "frontDeskToday", file: "./today" },
      { export: "redactVisitorsDaily", file: "./visitors" },
      { export: "saveDayPassVenue", file: "./passes" },
      { export: "sellDayPass", file: "./passes" },
      { export: "redeemDayPass", file: "./passes" },
      { export: "recordTillMovement", file: "./till" },
      { export: "takeTillPayment", file: "./till" },
      { export: "closeTill", file: "./till" },
      { export: "reviewTill", file: "./till" },
      { export: "raiseApprovalRequest", file: "./approvals" },
      { export: "decideApprovals", file: "./approvals" },
      { export: "demoCoverage", file: "./demo-data" },
      { export: "purgeAll", file: "./demo-purge" },
      { export: "purgeReviewTenant", file: "./demo-purge" },
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
