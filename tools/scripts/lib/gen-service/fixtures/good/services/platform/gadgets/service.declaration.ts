import { defineService } from "../../lib/kit/declaration";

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
  endpoints: [
    {
      kind: "action",
      name: "removeGadget",
      doc: "`DELETE /gadgets/:id` — remove a gadget.",
      http: { method: "DELETE", path: "/gadgets/:id", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "removeGadget" },
      audit: { action: "gadget.removed" },
      request: "Idem & { id: string }",
      response: "{ removed: boolean }",
      typeImports: [],
      handler: { file: "./gadgets", export: "removeGadgetHandler" },
    },
  ],
  handWritten: { endpoints: [] },
});
