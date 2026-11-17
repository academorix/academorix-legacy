import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PATCH /webhooks/endpoints/:id` action (key `endpoint.update`). */
export const updateEndpoint = defineAction({
  key: "endpoint.update",
  doc: null,
  endpoint: { method: "PATCH", path: "/webhooks/endpoints/:id" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "updateEndpoint:{req.id}" },
  audit: { action: "webhook_endpoint.updated" },
  prepare: { file: "../services/webhook-handlers.service", export: "prepareUpdateEndpoint" },
  input: "UpdateEndpointRequest",
  output: "WebhookEndpointWire",
  typeImports: [
    { from: "../../../../wire", names: ["UpdateEndpointRequest", "WebhookEndpointWire"] },
  ],
  handler: { file: "../services/webhook-handlers.service", export: "updateEndpointHandler" },
});
