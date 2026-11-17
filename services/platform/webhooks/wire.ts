// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header, Query } from "encore.dev/api";

import type { DeliveryStatus } from "./domain";

/*
 * The wire types of webhooks, moved unchanged from api.ts (the typed client names each one, and
 * copies the field comments, so none is renamed, reordered or re-worded). The three request
 * interfaces that were file-local are exported now: handlers.ts, the hand-written endpoints and
 * the generated api.ts import them.
 */

export interface WebhookEndpointWire {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryWire {
  id: string;
  endpointId: string;
  /** The `webhook-id` the receiver dedupes on. */
  messageId: string;
  eventType: string;
  status: DeliveryStatus;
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

export interface CatalogResponse {
  events: { type: string; group: string; version: number }[];
}

export interface CreateEndpointRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  url: string;
  events: string[];
  description?: string | null;
}

export interface EndpointWithSecret {
  endpoint: WebhookEndpointWire;
  /** `whsec_…`, shown once. Null when an idempotent retry answered (rotate to get a new one). */
  secret: string | null;
}

export interface UpdateEndpointRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  url?: string;
  events?: string[];
  description?: string | null;
  enabled?: boolean;
}

export interface ListDeliveriesRequest {
  endpointId?: Query<string>;
  status?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}
