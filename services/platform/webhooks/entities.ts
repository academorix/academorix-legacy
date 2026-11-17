// Academorix file contract:
// Purpose: entities, part of this unit.
// Boundary: what entities declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/* webhooks' entities (BL 20.29). Both tenant-owned: tenant filter + RLS (migrations/1_webhooks.up.sql). */

const ts = () => p.datetime().columnType("timestamptz");

export const WebhookEndpointRow = defineEntity({
  name: "WebhookEndpointRow",
  tableName: "webhook_endpoints",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("webhookEndpoint"),
    ...tenantColumns(),
    url: p.text(),
    description: p.text().nullable(),
    events: p.array().columnType("text[]").defaultRaw("'{}'"),
    status: p.text(),
    secretKeyId: p.text(),
    secretBlob: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const WebhookDeliveryRow = defineEntity({
  name: "WebhookDeliveryRow",
  tableName: "webhook_deliveries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("webhookDelivery"),
    ...tenantColumns(),
    endpointId: publicIdRef("webhookEndpoint"),
    messageId: p.text(),
    eventType: p.text(),
    eventKey: p.text(),
    payload: p.text(),
    status: p.text(),
    attempts: p.integer().default(0),
    lastAttemptAt: ts().nullable(),
    lastStatusCode: p.integer().nullable(),
    lastError: p.text().nullable(),
    durationMs: p.integer().nullable(),
    replayOf: publicIdRef("webhookDelivery").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const ENTITIES = [WebhookEndpointRow, WebhookDeliveryRow];

export type WebhookEndpointEntity = InferEntity<typeof WebhookEndpointRow>;
export type WebhookDeliveryEntity = InferEntity<typeof WebhookDeliveryRow>;
