// Academorix file contract:
// Purpose: The `GET /webhooks/endpoints` query (key `endpoint.list`).
// Boundary: what list-endpoints.query declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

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
