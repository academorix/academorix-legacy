import { defineService } from "../../../platform/service-kit/kit/declaration";

export const declaration = defineService({
  name: "gadgets",
  summary: `gadgets — the second fixture: another middleware list, the short audit variant, hand erasure.`,
  middlewares: ["principalGuard", "humanOnly", "retryAfterHeader", "noStore"],
  database: {
    name: "gadgets",
    migrations: "./migrations",
    entities: ["GadgetRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 48 },
  audit: { recorders: ["recordAudit"] },
  erasure: { mode: "hand" },
  order: ["listGadgets", "renameGadget", "removeGadget"],
  handWritten: { endpoints: [] },
});
