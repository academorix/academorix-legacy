// Academorix file contract:
// Purpose: The `POST /webhooks/deliveries/:id/replay` action (key `replay_delivery.run`).
// Boundary: what replay-delivery.action declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `POST /webhooks/deliveries/:id/replay` action (key `replay_delivery.run`). */
export const replayDelivery = defineAction({
  key: "replay_delivery.run",
  doc: null,
  endpoint: { method: "POST", path: "/webhooks/deliveries/:id/replay" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/webhook-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "replay:{req.id}" },
  audit: null,
  prepare: { file: "../services/webhook-handlers.service", export: "prepareReplayDelivery" },
  finish: { file: "../services/webhook-handlers.service", export: "finishReplayDelivery" },
  input: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
  output: "WebhookDeliveryWire",
  typeImports: [{ from: "../../../../wire", names: ["WebhookDeliveryWire"] }],
  handler: { file: "../services/webhook-handlers.service", export: "replayDeliveryHandler" },
});
