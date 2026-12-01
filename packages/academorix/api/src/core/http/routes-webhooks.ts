import type {
  WebhookCatalogEvent,
  WebhookDeliveryView,
  WebhookEndpointView,
  WebhookEndpointWithSecret,
} from "../platform/webhooks";
import type { HttpRoutes } from "./routes";

/* Outbound webhooks (services/platform/webhooks, rows 20.29 + 2.35) — spread into `HTTP_ROUTES`. */

export const WEBHOOKS_ROUTES: HttpRoutes = {
  webhookCatalog: {
    service: "webhooks",
    endpoint: "GET /webhooks/catalog",
    impl: (c) => async () => (await c.enc.webhooks.catalog()) as { events: WebhookCatalogEvent[] },
  },
  webhookEndpoints: {
    service: "webhooks",
    endpoint: "GET /webhooks/endpoints",
    impl: (c) => async () =>
      (await c.enc.webhooks.listEndpoints()) as { items: WebhookEndpointView[] },
  },
  createWebhookEndpoint: {
    service: "webhooks",
    endpoint: "POST /webhooks/endpoints",
    impl: (c) => async (i) =>
      (await c.enc.webhooks.createEndpoint({
        idempotencyKey: i.idempotencyKey,
        url: i.url,
        events: [...i.events],
        description: i.description ?? null,
      })) as WebhookEndpointWithSecret,
  },
  updateWebhookEndpoint: {
    service: "webhooks",
    endpoint: "PATCH /webhooks/endpoints/:id",
    impl:
      (c) =>
      async ({ id, idempotencyKey, url, events, description, enabled }) =>
        (await c.enc.webhooks.updateEndpoint(id, {
          idempotencyKey,
          url,
          events: events ? [...events] : undefined,
          description,
          enabled,
        })) as WebhookEndpointView,
  },
  rotateWebhookSecret: {
    service: "webhooks",
    endpoint: "POST /webhooks/endpoints/:id/rotate-secret",
    impl: (c) => async (i) =>
      (await c.enc.webhooks.rotateSecret(i.id, {
        idempotencyKey: i.idempotencyKey,
      })) as WebhookEndpointWithSecret,
  },
  sendWebhookTest: {
    service: "webhooks",
    endpoint: "POST /webhooks/endpoints/:id/test",
    impl: (c) => (i) => c.enc.webhooks.sendTest(i.id, { idempotencyKey: i.idempotencyKey }),
  },
  webhookDeliveries: {
    service: "webhooks",
    endpoint: "GET /webhooks/deliveries",
    impl:
      (c) =>
      async (f = {}) =>
        (await c.enc.webhooks.listDeliveries({
          endpointId: f.endpointId,
          status: f.status,
          cursor: f.cursor,
          limit: f.limit,
        })) as { items: WebhookDeliveryView[]; nextCursor: string | null },
  },
  replayWebhookDelivery: {
    service: "webhooks",
    endpoint: "POST /webhooks/deliveries/:id/replay",
    impl: (c) => async (i) =>
      (await c.enc.webhooks.replayDelivery(i.id, {
        idempotencyKey: i.idempotencyKey,
      })) as WebhookDeliveryView,
  },
};
