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
