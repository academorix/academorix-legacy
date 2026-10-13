import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/* assistant's tables: interest capture only (see migrations/1_assistant.up.sql). */

const ts = () => p.datetime().columnType("timestamptz");

export const AssistantRequestRow = defineEntity({
  name: "AssistantRequestRow",
  tableName: "assistant_requests",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("assistantRequest"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    route: p.text(),
    kind: p.text().nullable(),
    recordId: p.text().nullable(),
    prompt: p.text().default(""),
    assistant: p.text().nullable(),
    notify: p.boolean(),
    createdAt: ts(),
  },
});

export const AssistantWaitlistRow = defineEntity({
  name: "AssistantWaitlistRow",
  tableName: "assistant_waitlist",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    createdAt: ts(),
  },
});

export const ENTITIES = [AssistantRequestRow, AssistantWaitlistRow];

export type AssistantRequest = InferEntity<typeof AssistantRequestRow>;
