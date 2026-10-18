import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type { DraftChecks } from "./checks";

/* assistant's tables: interest capture (migrations/1_assistant.up.sql), AI drafts + feedback (2_ai_drafts.up.sql). */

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

/** One `/assistant/run` answer and its output-check results; a held draft keeps no text. */
export const AiDraftRow = defineEntity({
  name: "AiDraftRow",
  tableName: "ai_drafts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiDraft"),
    ...tenantColumns(),
    askerId: publicIdRef("user"),
    capability: p.text(),
    subjectKind: p.text().nullable(),
    subjectId: p.text().nullable(),
    locale: p.text(),
    status: p.text(),
    content: p.text().default(""),
    checks: p.json<DraftChecks>(),
    model: p.text(),
    callId: publicIdRef("aiCall").nullable(),
    createdAt: ts(),
  },
});

/** The asker's verdict on a draft (one per person per draft; goes with the draft). */
export const AiFeedbackRow = defineEntity({
  name: "AiFeedbackRow",
  tableName: "ai_feedback",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiFeedback"),
    ...tenantColumns(),
    draftId: publicIdRef("aiDraft"),
    verdict: p.text(),
    note: p.text().default(""),
    actorId: publicIdRef("user"),
    createdAt: ts(),
  },
});

export const ENTITIES = [AssistantRequestRow, AssistantWaitlistRow, AiDraftRow, AiFeedbackRow];

export type AssistantRequest = InferEntity<typeof AssistantRequestRow>;
