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
