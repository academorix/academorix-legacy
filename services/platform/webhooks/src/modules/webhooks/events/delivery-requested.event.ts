// Academorix file contract:
// Purpose: Declares the internal webhook-delivery-requested topic (version 1: tenant and delivery id) that queues one delivery for the worker.
// Boundary: what delivery-requested.event declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/**
 * `webhooks.delivery-requested` v1 — internal work queue: send one delivery now. The worker
 * (dispatch.ts) throws on failure so Encore's retry policy backs off; nobody else subscribes.
 */
export interface DeliveryRequestedV1 {
  version: 1;
  tenantId: string;
  deliveryId: string;
}

export const deliveryRequested = new Topic<DeliveryRequestedV1>("webhook-delivery-requested", {
  deliveryGuarantee: "at-least-once",
});
