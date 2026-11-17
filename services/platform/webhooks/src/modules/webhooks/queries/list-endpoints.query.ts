import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /webhooks/endpoints` query (key `endpoint.list`). */
export const listEndpoints = defineQuery({
  key: "endpoint.list",
  doc: null,
  endpoint: { method: "GET", path: "/webhooks/endpoints" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  input: null,
  output: "{ items: WebhookEndpointWire[] }",
  typeImports: [{ from: "../../../../wire", names: ["WebhookEndpointWire"] }],
  handler: { file: "../services/webhook-handlers.service", export: "listEndpointsHandler" },
});
