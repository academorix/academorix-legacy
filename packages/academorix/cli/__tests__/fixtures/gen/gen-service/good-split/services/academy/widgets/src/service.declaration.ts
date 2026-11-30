import { defineService } from "../../../platform/service-kit/kit/declaration";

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
  order: ["listWidgets", "widgetSummary", "createWidget", "renameWidget"],
  handWritten: {
    endpoints: [{ export: "sweepArchived", file: "./hand" }],
  },
});
