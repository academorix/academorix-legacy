// Academorix file contract:
// Purpose: The `POST /webhooks/endpoints/:id/test` action (key `send_test.run`).
// Boundary: what send-test.action declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `POST /webhooks/endpoints/:id/test` action (key `send_test.run`). */
export const sendTest = defineAction({
  key: "send_test.run",
  doc: null,
  endpoint: { method: "POST", path: "/webhooks/endpoints/:id/test" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "sendTest:{req.id}" },
  audit: null,
  finish: { file: "../services/webhook-handlers.service", export: "finishSendTest" },
  input: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
  output: "{ deliveryId: string | null }",
  typeImports: [],
  handler: { file: "../services/webhook-handlers.service", export: "sendTestHandler" },
});
