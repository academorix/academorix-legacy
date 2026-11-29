/*
 * Outbound webhooks (services/platform/webhooks, ADR 0022, rows 20.29 + 2.35): the academy's
 * endpoints, the event catalog, the delivery log and replay. Owners / admins only — the server
 * checks `settings.tenant.view` / `.edit` at the academy root. A signing secret is returned once,
 * on create and on rotate; it is never readable again.
 */

import type { Idempotent } from "../core/idempotency";

export type WebhookDeliveryStatus = "pending" | "retrying" | "succeeded" | "failed";

export interface WebhookCatalogEvent {
  type: string;
  group: string;
  version: number;
}

export interface WebhookEndpointView {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEndpointWithSecret {
  endpoint: WebhookEndpointView;
  /** `whsec_…`, shown once; null when an idempotent retry answered an earlier create. */
  secret: string | null;
}

export interface WebhookDeliveryView {
  id: string;
  endpointId: string;
  /** The `webhook-id` the receiver dedupes on. */
  messageId: string;
  eventType: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  /** A short code (timeout, network, http_500, endpoint_disabled), never a response body. */
  lastError: string | null;
  durationMs: number | null;
  replayOf: string | null;
  /** The exact JSON body sent (ids and non-personal facts only). */
  payload: string;
  createdAt: string;
}

export interface WebhooksApi {
  /** `GET /webhooks/catalog` */
  webhookCatalog(): Promise<{ events: WebhookCatalogEvent[] }>;
  /** `GET /webhooks/endpoints` */
  webhookEndpoints(): Promise<{ items: WebhookEndpointView[] }>;
  /** `POST /webhooks/endpoints` */
  createWebhookEndpoint(
    input: Idempotent & { url: string; events: string[]; description?: string | null },
  ): Promise<WebhookEndpointWithSecret>;
  /** `PATCH /webhooks/endpoints/:id` */
  updateWebhookEndpoint(
    input: Idempotent & {
      id: string;
      url?: string;
      events?: string[];
      description?: string | null;
      enabled?: boolean;
    },
  ): Promise<WebhookEndpointView>;
  /** `POST /webhooks/endpoints/:id/rotate-secret` */
  rotateWebhookSecret(input: Idempotent & { id: string }): Promise<WebhookEndpointWithSecret>;
  /** `POST /webhooks/endpoints/:id/test` */
  sendWebhookTest(input: Idempotent & { id: string }): Promise<{ deliveryId: string | null }>;
  /** `GET /webhooks/deliveries` — newest first, cursor-paginated. */
  webhookDeliveries(filter?: {
    endpointId?: string;
    status?: WebhookDeliveryStatus;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: WebhookDeliveryView[]; nextCursor: string | null }>;
  /** `POST /webhooks/deliveries/:id/replay` — same body and `webhook-id`. */
  replayWebhookDelivery(input: Idempotent & { id: string }): Promise<WebhookDeliveryView>;
}
