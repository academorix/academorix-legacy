import { defineQuery } from "../../../../../../lib/kit/declaration";

export const listEndpoints = defineQuery({
  key: "endpoints.list",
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
