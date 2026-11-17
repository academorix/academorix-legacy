import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /webhooks/deliveries` query (key `delivery.list`). */
export const listDeliveries = defineQuery({
  key: "delivery.list",
  doc: null,
  endpoint: { method: "GET", path: "/webhooks/deliveries" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  prepare: { file: "../services/webhook-handlers.service", export: "prepareListDeliveries" },
  input: "ListDeliveriesRequest",
  output: "{ items: WebhookDeliveryWire[]; nextCursor: string | null }",
  typeImports: [
    { from: "../../../../wire", names: ["ListDeliveriesRequest", "WebhookDeliveryWire"] },
  ],
  handler: { file: "../services/webhook-handlers.service", export: "listDeliveriesHandler" },
});
