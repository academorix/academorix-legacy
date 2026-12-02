import { defineService } from "../../platform/service-kit/kit/declaration";

export const declaration = defineService({
  name: "neg",
  summary: `neg — the base of the negative fixtures: valid, and each test breaks one thing.`,
  middlewares: ["principalGuard", "impersonationGuard(supportRecorder)"],
  database: {
    name: "neg",
    migrations: "./migrations",
    entities: ["ThingRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: { mode: "standard", summary: `neg's part of tenant erasure.` },
  endpoints: [
    {
      kind: "query",
      name: "listThings",
      doc: "List the things.",
      http: { method: "GET", path: "/neg/things", expose: true, auth: true },
      permission: { key: "structure.view", scope: null },
      request: null,
      response: "{ items: ThingWire[] }",
      typeImports: [{ from: "./wire", names: ["ThingWire"] }],
      handler: { file: "./things", export: "listThingsHandler" },
    },
    {
      kind: "action",
      name: "createThing",
      doc: "Add a thing.",
      http: { method: "POST", path: "/neg/things", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "createThing" },
      audit: { action: "thing.created" },
      request: "Idem & ThingDraftWire",
      response: "ThingWire",
      typeImports: [{ from: "./wire", names: ["ThingDraftWire", "ThingWire"] }],
      handler: { file: "./things", export: "createThingHandler" },
    },
  ],
  handWritten: { endpoints: [{ export: "ping", file: "./hand" }] },
});
