import { defineService } from "../../../platform/service-kit/kit/declaration";

export const declaration = defineService({
  name: "metas",
  summary: `metas — the fixture for \`meta\`: one write per block the wrapper may add (none, app, input, live, all three) and two reads.`,
  middlewares: ["principalGuard"],
  database: {
    name: "metas",
    migrations: "./migrations",
    entities: ["MetaRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: { mode: "hand" },
  order: [
    "listMetas",
    "summariseMetas",
    "plainMeta",
    "appMeta",
    "inputMeta",
    "liveMeta",
    "fullMeta",
  ],
  handWritten: { endpoints: [] },
});
