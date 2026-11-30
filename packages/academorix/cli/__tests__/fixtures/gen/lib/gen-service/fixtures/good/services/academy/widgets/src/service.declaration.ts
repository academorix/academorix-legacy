import {
  defineAction,
  defineQuery,
  defineService,
} from "../../../platform/service-kit/kit/declaration";

export const declaration = defineService({
  name: "widgets",
  summary: `widgets — the fixture service of the generator's tests.

Everything the generator can write: a query for any member, a query with a permission and a
request, an action with and without a prepare step, a topic, two subscriptions and a cron job.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "widgets",
    migrations: "./migrations",
    entities: ["WidgetRow", "PartRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `widgets' part of tenant erasure: hard-delete every tenant-owned table.`,
  },
  resources: {
    topics: [{ name: "widget-changed", export: "widgetChanged", file: "./events" }],
  },
  generated: {
    topics: [
      {
        name: "widget-archived",
        export: "widgetArchived",
        payload: "WidgetArchivedV1",
        typeImports: [{ from: "./events", names: ["WidgetArchivedV1"] }],
        version: 1,
      },
    ],
    subscriptions: [
      {
        name: "widgets-on-change",
        export: "_onWidgetChange",
        topic: { file: "./events", export: "widgetChanged" },
        handler: { file: "./jobs", export: "onWidgetChanged" },
        ackDeadline: "60s",
        maxConcurrency: 4,
      },
    ],
    crons: [
      {
        name: "widgets-sweep",
        export: "_sweep",
        title: "Sweep archived widgets",
        every: "1h",
        endpoint: { file: "./hand", export: "sweepArchived" },
      },
    ],
  },
  endpoints: [
    defineQuery({
      name: "listWidgets",
      doc: "List the academy's widgets.",
      http: { method: "GET", path: "/widgets", expose: true, auth: true },
      permission: "member",
      request: `{
    includeArchived?: Query<boolean>;
  }`,
      response: "{ items: WidgetWire[] }",
      typeImports: [{ from: "./wire", names: ["WidgetWire"] }],
      handler: { file: "./widgets", export: "listWidgetsHandler" },
    }),
    defineQuery({
      name: "widgetSummary",
      doc: "The totals shown on the widgets page.",
      http: { method: "GET", path: "/widgets/summary", expose: true, auth: true },
      permission: { key: "structure.view", scope: null },
      request: null,
      response: "{ total: number }",
      typeImports: [],
      handler: { file: "./widgets", export: "widgetSummaryHandler" },
    }),
    defineAction({
      name: "createWidget",
      doc: "`POST /widgets` — add a widget.",
      http: { method: "POST", path: "/widgets", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "createWidget" },
      audit: { action: "widget.created" },
      prepare: { file: "./widgets", export: "prepareCreateWidget" },
      request: "Idem & WidgetDraftWire",
      response: "WidgetWire",
      typeImports: [{ from: "./wire", names: ["WidgetDraftWire", "WidgetWire"] }],
      handler: { file: "./widgets", export: "createWidgetHandler" },
    }),
    {
      kind: "action",
      name: "renameWidget",
      doc: `\`PATCH /widgets/:id\` — rename a widget. A rename that changes nothing writes no audit
line.`,
      http: { method: "PATCH", path: "/widgets/:id", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "renameWidget" },
      audit: { action: "widget.renamed" },
      request: "Idem & { id: string; name: string }",
      response: "WidgetWire",
      typeImports: [{ from: "./wire", names: ["WidgetWire"] }],
      handler: { file: "./widgets", export: "renameWidgetHandler" },
    },
  ],
  handWritten: {
    endpoints: [{ export: "sweepArchived", file: "./hand" }],
  },
});
