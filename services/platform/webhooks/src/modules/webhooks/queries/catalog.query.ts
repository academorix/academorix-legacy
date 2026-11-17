import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /webhooks/catalog` query (key `catalog.list`). */
export const catalog = defineQuery({
  key: "catalog.list",
  doc: null,
  endpoint: { method: "GET", path: "/webhooks/catalog" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  db: false,
  input: null,
  output: "CatalogResponse",
  typeImports: [{ from: "../../../../wire", names: ["CatalogResponse"] }],
  handler: { file: "../services/webhook-handlers.service", export: "catalogHandler" },
});
