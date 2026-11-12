import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type { AssistantBlockWire, GuideWire } from "./blocks";
import type { DraftChecks } from "./checks";

/*
 * assistant's tables: interest capture (migrations/1_assistant.up.sql), AI drafts + feedback
 * (2_ai_drafts.up.sql), saved conversations (3_assistant_threads.up.sql), scheduled workflow
 * opt-ins and runs (4_workflow_runs.up.sql), outside assistant consents (6_connector_grants.up.sql),
 * saved AI guides (8_saved_guides.up.sql).
 */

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

/** One saved chat thread, the owner's own (written only while `ai.threads` is on). */
export const AssistantThreadRow = defineEntity({
  name: "AssistantThreadRow",
  tableName: "assistant_threads",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiThread"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    title: p.text(),
    /** question | model | user */
    titleSource: p.text().default("question"),
    createdAt: ts(),
    updatedAt: ts(),
    lastMessageAt: ts(),
  },
});

/**
 * One message of a thread: a question, a checked answer (with its resolved blocks and the tool
 * names used), or a question-picker ask / answer. Anything but `done` keeps no text.
 */
export const AssistantMessageRow = defineEntity({
  name: "AssistantMessageRow",
  tableName: "assistant_messages",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiMessage"),
    ...tenantColumns(),
    threadId: publicIdRef("aiThread"),
    userId: publicIdRef("user"),
    /** user | assistant */
    role: p.text(),
    /** message | ask | answer */
    kind: p.text().default("message"),
    text: p.text().default(""),
    blocks: p.json<AssistantBlockWire[]>().nullable(),
    /** done | held | refused | failed | cancelled */
    status: p.text(),
    toolNames: p.array().columnType("text[]").defaultRaw("'{}'"),
    draftId: publicIdRef("aiDraft").nullable(),
    callId: publicIdRef("aiCall").nullable(),
    createdAt: ts(),
    /** The athletes (ath_…) whose records this message's turn read (C9: 5_message_athletes). */
    athleteIds: p.array().columnType("text[]").defaultRaw("'{}'"),
  },
});

/** A member asked for one scheduled AI workflow here (4_workflow_runs.up.sql). */
export const AssistantWorkflowOptInRow = defineEntity({
  name: "AssistantWorkflowOptInRow",
  tableName: "assistant_workflow_optins",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiWorkflowOptIn"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** coach_brief | family_weekly */
    kind: p.text(),
    /** en | ar | ru */
    locale: p.text().default("en"),
    createdAt: ts(),
  },
});

/** One workflow run for one recipient and period: the idempotency record (ids and a reason only). */
export const AssistantWorkflowRunRow = defineEntity({
  name: "AssistantWorkflowRunRow",
  tableName: "assistant_workflow_runs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiWorkflowRun"),
    ...tenantColumns(),
    kind: p.text(),
    subjectId: publicIdRef("user"),
    periodKey: p.text(),
    /** pending | sent | skipped | failed */
    status: p.text(),
    reason: p.text().nullable(),
    draftId: publicIdRef("aiDraft").nullable(),
    callId: publicIdRef("aiCall").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A member's consent for one outside assistant (6_connector_grants.up.sql; token stored hashed). */
export const AssistantConnectorGrantRow = defineEntity({
  name: "AssistantConnectorGrantRow",
  tableName: "assistant_connector_grants",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiConnectorGrant"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    clientId: p.text(),
    clientName: p.text(),
    /** ⊂ billing.read | bookings.with_confirmation */
    scopes: p.array().columnType("text[]"),
    /** SHA-256 hex of the connector token (the token itself is shown once, never stored). */
    tokenHash: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
    lastUsedAt: ts().nullable(),
    revokedAt: ts().nullable(),
  },
});

export const AssistantSavedGuideRow = defineEntity({
  name: "AssistantSavedGuideRow",
  tableName: "assistant_saved_guides",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiSavedGuide"),
    ...tenantColumns(),
    /** console | mobile */
    app: p.text(),
    title: p.text(),
    plan: p.json<GuideWire>(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    archivedAt: ts().nullable(),
  },
});

export const ENTITIES = [
  AssistantRequestRow,
  AssistantWaitlistRow,
  AiDraftRow,
  AiFeedbackRow,
  AssistantThreadRow,
  AssistantMessageRow,
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
  AssistantConnectorGrantRow,
  AssistantSavedGuideRow,
];

export type AssistantRequest = InferEntity<typeof AssistantRequestRow>;
