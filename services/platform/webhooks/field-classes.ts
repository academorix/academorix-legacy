import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of webhooks' entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 *
 * The choices, from the PII table in AGENTS.md. An endpoint's signing secret (the sealed blob and
 * its key id) is secret. The endpoint url, description and events may identify the academy's
 * vendor, not a person: internal. Delivery payloads hold public ids, amounts and counts by catalog
 * rule, and are deleted after 30 days: internal. Attempt outcomes are internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  WebhookEndpointRow: {
    id: "internal",
    tenantId: "internal",
    url: "internal",
    description: "internal",
    events: "internal",
    status: "internal",
    createdBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    secretKeyId: "secret",
    secretBlob: "secret",
  },
  WebhookDeliveryRow: {
    id: "internal",
    tenantId: "internal",
    endpointId: "internal",
    messageId: "internal",
    eventType: "internal",
    eventKey: "internal",
    payload: "internal",
    status: "internal",
    attempts: "internal",
    lastAttemptAt: "internal",
    lastStatusCode: "internal",
    lastError: "internal",
    durationMs: "internal",
    replayOf: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
});
