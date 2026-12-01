import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type {
  PlatformTourRelease,
  PlatformTourSlide,
  StoryCard,
  StoryConsentCheck,
  StoryMediaRef,
} from "@academorix/domain";

import type { AssistantBlockWire, GuideWire } from "../../modules/chat/functions/blocks.function";
import type { DraftChecks } from "../../modules/capabilities/functions/checks.function";

/*
 * assistant's tables: interest capture (migrations/1_assistant.up.sql), AI drafts + feedback
 * (2_ai_drafts.up.sql), saved conversations (4_assistant_threads.up.sql), scheduled workflow
 * opt-ins and runs (5_workflow_runs.up.sql), outside assistant consents (7_connector_grants.up.sql,
 * 21_connector_grants_v2.up.sql: kind, area scopes, the academy's staff switch),
 * saved AI guides (9_saved_guides.up.sql), Match Day reports (10_match_reports.up.sql), auto
 * story drafts (11_story_drafts.up.sql), the academy's chat channel providers
 * (17_channel_providers.up.sql), channel consent records and channel links
 * (18_channel_consents.up.sql), approvals for writes outside assistants ask for
 * (23_outside_approvals.up.sql), the platform tours Ops manages (15_platform_guides.up.sql;
 * GLOBAL by design, no tenant column: access is code-enforced in guides-platform.ts), the
 * approval controls of writes previewed in chat apps (29_approval_sets.up.sql), the morning
 * brief's schedules and runs (30_morning_brief.up.sql) and the academy's AI policy with its
 * organization's ceiling (33_ai_policies.up.sql; the ceiling is GLOBAL by design, code-enforced).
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
    /**
     * Made from the demo engine's numbers (video-analysis' `sample` mark), not from the video; the
     * apps show the "Sample result" notice with it (14_sample_marks.up.sql).
     */
    sample: p.boolean().default(false),
    /**
     * The surface a chat turn was answered on: in_app | mcp | whatsapp | telegram | email | apple
     * (ACA-2717, 31_turn_channel.up.sql); null for drafts that aren't chat turns or predate it.
     */
    channel: p.text().nullable(),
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
    /**
     * An answer in this thread used sample facts (the demo engine's video numbers): every later
     * answer keeps the "Sample result" block (14_sample_marks.up.sql). Never cleared.
     */
    sample: p.boolean().default(false),
    /**
     * The chat channel the conversation took place on (whatsapp | telegram | email | apple); null
     * = in the app. A channel transcript is kept 90 days at most (thread-retention.ts, ACA-2755).
     */
    channel: p.text().nullable(),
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
    /** The athletes (ath_…) whose records this message's turn read (C9: 6_message_athletes). */
    athleteIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    /** A question's attachments: file ids only (ACA-1513, 16_message_attachments). */
    attachmentIds: p.array().columnType("text[]").defaultRaw("'{}'"),
  },
});

/** A member asked for one scheduled AI workflow here (5_workflow_runs.up.sql). */
export const AssistantWorkflowOptInRow = defineEntity({
  name: "AssistantWorkflowOptInRow",
  tableName: "assistant_workflow_optins",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiWorkflowOptIn"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** coach_brief | family_weekly | term_report (12_term_report_optin) */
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

/**
 * A member's consent for one outside assistant in one academy (7_connector_grants.up.sql, v2 in
 * 21_connector_grants_v2.up.sql; token stored hashed).
 */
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
    /** Area scopes (v2) or, on a guardian's earlier grant, billing.read | bookings.with_confirmation. */
    scopes: p.array().columnType("text[]"),
    /** family (`ai.connectors.consent`) | staff (`ai.connectors.staff`: the flag and the owner's switch) */
    kind: p.text().default("family"),
    /** SHA-256 hex of the connector token (the token itself is shown once, never stored). */
    tokenHash: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
    lastUsedAt: ts().nullable(),
    revokedAt: ts().nullable(),
  },
});

/**
 * One write the assistant previewed in a chat app, with its three approval controls
 * (29_approval_sets.up.sql, ACA-2724, approvals/store.ts): hashes only (each control's id, the
 * confirmation token, the channel and sender); the preview only while the set is open.
 */
export const AssistantApprovalSetRow = defineEntity({
  name: "AssistantApprovalSetRow",
  tableName: "assistant_approval_sets",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** whatsapp | telegram | apple | email */
    channel: p.text(),
    senderHash: p.text(),
    turnId: p.text(),
    toolCallId: p.text(),
    tool: p.text(),
    confirmationHash: p.text(),
    approveHash: p.text(),
    changeHash: p.text(),
    cancelHash: p.text(),
    locale: p.text(),
    previewTitle: p.text().nullable(),
    previewLines: p.array().columnType("text[]").nullable(),
    previewAmountMinor: p.bigint("number").nullable(),
    previewCurrency: p.text().nullable(),
    createdAt: ts(),
    expiresAt: ts(),
    usedAt: ts().nullable(),
    /** approved | change | cancelled, once used */
    outcome: p.text().nullable(),
  },
});

/**
 * A member switched the morning brief on here (30_morning_brief.up.sql, ACA-2736, brief/api.ts):
 * the time they chose in their own time zone, the extra channels and the language.
 */
export const AssistantBriefScheduleRow = defineEntity({
  name: "AssistantBriefScheduleRow",
  tableName: "assistant_brief_schedules",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** Minutes after local midnight: a quarter hour between 05:00 (300) and 21:45 (1305). */
    localMinutes: p.integer(),
    /** IANA time zone (the member's own). */
    timeZone: p.text(),
    /** ⊂ email | whatsapp | telegram (the app's own copy is always on) */
    channels: p.array().columnType("text[]"),
    /** en | ar | ru */
    locale: p.text(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * One morning brief for one member and local date (brief/runner.ts): the idempotency record (ids,
 * a reason word, where it went and the SHA-256 of its opt-out token; never the text).
 */
export const AssistantBriefRunRow = defineEntity({
  name: "AssistantBriefRunRow",
  tableName: "assistant_brief_runs",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** 2026-11-30, in the member's time zone */
    localDate: p.text(),
    /** pending | sent | skipped | failed */
    status: p.text(),
    reason: p.text().nullable(),
    /** ⊂ in_app | email | whatsapp | telegram */
    channels: p.array().columnType("text[]"),
    draftId: publicIdRef("aiDraft").nullable(),
    callId: publicIdRef("aiCall").nullable(),
    stopHash: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * The provider one assistant chat channel passes through, recorded by the academy
 * (17_channel_providers.up.sql; ACA-2747 residency). One row per academy and channel.
 */
export const AssistantChannelProviderRow = defineEntity({
  name: "AssistantChannelProviderRow",
  tableName: "assistant_channel_providers",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiChannelProvider"),
    ...tenantColumns(),
    /** whatsapp | telegram | email | apple */
    channel: p.text(),
    /** The processor register key (PROCESSOR_CATALOGUE) recorded. */
    processorKey: p.text(),
    /** The register's place when recorded (residency.ts `placeOf`). */
    place: p.text(),
    recordedBy: publicIdRef("user").nullable(),
    recordedAt: ts(),
  },
});

/**
 * One consent record for one of a person's channel switches in one academy
 * (18_channel_consents.up.sql; ACA-2755, consent-channels.ts). Never edited: the latest row is
 * the answer, no row is no; only the person's own switch records a yes.
 */
export const AssistantChannelConsentRow = defineEntity({
  name: "AssistantChannelConsentRow",
  tableName: "assistant_channel_consents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiChannelConsent"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** whatsapp | telegram | email | apple | morning_brief */
    channel: p.text(),
    granted: p.boolean(),
    /** settings | stop_reply | unlink */
    source: p.text(),
    actorId: publicIdRef("user").nullable(),
    /** The consent text a yes was given against; null for a no. */
    textVersion: p.text().nullable(),
    recordedAt: ts(),
  },
});

/**
 * A person's link between one channel sender and their account in one academy
 * (18_channel_consents.up.sql). Only the sender id's SHA-256 and a four-character hint are kept.
 */
export const AssistantChannelLinkRow = defineEntity({
  name: "AssistantChannelLinkRow",
  tableName: "assistant_channel_links",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiChannelLink"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** whatsapp | telegram | email | apple */
    channel: p.text(),
    /** SHA-256 hex of the channel and the normalised sender id (consent-channels-rule.ts). */
    senderHash: p.text(),
    /** •••1234: what the person sees of the sender. */
    senderHint: p.text(),
    verifiedAt: ts().nullable(),
    createdAt: ts(),
    expiresAt: ts(),
    lastUsedAt: ts().nullable(),
    /** The person's last step-up for this link (ACA-2718: a fresh second factor on the page). */
    steppedUpAt: ts().nullable(),
    revokedAt: ts().nullable(),
    revokedReason: p.text().nullable(),
  },
});

/** The academy's switch for staff connector grants (21_connector_grants_v2.up.sql; no row = off). */
export const AssistantConnectorSwitchRow = defineEntity({
  name: "AssistantConnectorSwitchRow",
  tableName: "assistant_connector_switches",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    staffOn: p.boolean().default(false),
    changedAt: ts(),
  },
});

/**
 * A write an outside assistant asked for, waiting for the person's approval (ACA-2723,
 * 23_outside_approvals.up.sql): bound to the exact preview, single use, ten minutes at most. The
 * confirmation token and the asking credential are stored only as hashes; the card only while
 * the approval waits.
 */
export const AssistantOutsideApprovalRow = defineEntity({
  name: "AssistantOutsideApprovalRow",
  tableName: "assistant_outside_approvals",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiOutsideApproval"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** mcp */
    channel: p.text(),
    tool: p.text(),
    clientName: p.text().nullable(),
    /** Hash of the asking credential (approvals/outside-rule.ts `requesterKey`). */
    requester: p.text(),
    /** Key of the session the asking MCP message came on (never presses it: outside-rule.ts). */
    askerSession: p.text().nullable(),
    oauthGrantId: p.text().nullable(),
    stepUpRequired: p.boolean().default(false),
    /** Hash of the single-use channel button id (outside-rule.ts `channelButtonHash`). */
    channelButtonHash: p.text().nullable(),
    tokenHash: p.text(),
    previewHash: p.text(),
    previewTitle: p.text().nullable(),
    previewLines: p.array().columnType("text[]").nullable(),
    previewAmountMinor: p.bigint("number").nullable(),
    previewCurrency: p.text().nullable(),
    /** pending | approved | declined | expired */
    state: p.text(),
    decidedSource: p.text().nullable(),
    createdAt: ts(),
    expiresAt: ts(),
    decidedAt: ts().nullable(),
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

/** Platform tours (15_platform_guides.up.sql): one row per tour an operator changed or adopted; no row = the app's own tour. */
export const AssistantPlatformGuideRow = defineEntity({
  name: "AssistantPlatformGuideRow",
  tableName: "assistant_platform_guides",
  properties: {
    id: p.text().primary(),
    /** story | whats_new | welcome */
    kind: p.text(),
    /** console | mobile */
    app: p.text(),
    surface: p.text(),
    version: p.integer(),
    module: p.text().nullable(),
    audience: p.json<string[]>(),
    sortOrder: p.integer(),
    enabled: p.boolean(),
    href: p.text().nullable(),
    release: p.json<PlatformTourRelease>().nullable(),
    slides: p.json<PlatformTourSlide[]>(),
    updatedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * The operator's block list of outside assistant apps (24_ai_client_blocks.up.sql, ACA-2746):
 * GLOBAL by design (an app is blocked in every academy); code-enforced access (policy/client-blocks.ts).
 */
export const AssistantAiClientBlockRow = defineEntity({
  name: "AssistantAiClientBlockRow",
  tableName: "assistant_ai_client_blocks",
  properties: {
    /** Normalised: trimmed, lower case. */
    clientId: p.text().primary(),
    /**
     * The origins the client's OAuth registration answered from when it was blocked (ACA-2895,
     * 28_ai_client_block_origins.up.sql): a new registration from one of them is refused too.
     */
    origins: p.array().columnType("text[]").defaultRaw("'{}'"),
    reason: p.text(),
    /** usr_… the operator. */
    blockedBy: p.text(),
    createdAt: ts(),
  },
});

/** Match Day M2 (10_match_reports.up.sql): one per-role match report; families read it only once a coach approved it. */
export const MatchReportRow = defineEntity({
  name: "MatchReportRow",
  tableName: "match_report_drafts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("matchReportDraft"),
    ...tenantColumns(),
    fixtureId: publicIdRef("fixture"),
    teamId: publicIdRef("team"),
    teamName: p.text(),
    role: p.text(),
    subjectAthleteId: publicIdRef("athlete").nullable(),
    locale: p.text(),
    draftId: publicIdRef("aiDraft").nullable(),
    body: p.text(),
    status: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: ts().nullable(),
    /** Fixed at approval (7 years if it concerns an under-18, else 2); the purge deletes at this time. */
    retainUntil: ts().nullable(),
    updatedAt: ts(),
  },
});

/** Auto stories (plan ai-full-scope §17): one branded story draft (11_story_drafts.up.sql). */
export const StoryDraftRow = defineEntity({
  name: "StoryDraftRow",
  tableName: "assistant_story_drafts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("storyDraft"),
    ...tenantColumns(),
    triggerKind: p.text(),
    dedupeKey: p.text().nullable(),
    sourceRefs: p.json<StorySourceRefs>(),
    fixtureId: publicIdRef("fixture").nullable(),
    teamId: publicIdRef("team"),
    teamName: p.text(),
    scopePath: p.text(),
    sportKey: p.text(),
    template: p.text(),
    frame: p.text(),
    card: p.json<StoryCard>(),
    mediaRefs: p.json<StoryMediaRef[]>(),
    audience: p.text(),
    captions: p.json<Record<string, string>>(),
    captionSource: p.text(),
    draftId: publicIdRef("aiDraft").nullable(),
    taggedAthleteIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    consentCheck: p.json<StoryConsentCheck>(),
    saveToHighlights: p.boolean(),
    status: p.text(),
    communityStoryId: p.text().nullable(),
    createdBy: publicIdRef("user").nullable(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** Ids only: where a story draft came from. */
export interface StorySourceRefs {
  fixtureId?: string | null;
  eventId?: string | null;
  awardId?: string | null;
  drillId?: string | null;
  milestone?: string | null;
  /** The athlete an athlete story is about (milestone, result, player of the match). */
  athleteId?: string | null;
}

/**
 * The academy's AI policy (33_ai_policies.up.sql, ACA-2744, policy/): channels, who may connect,
 * generated tools by role, the approval mode, the morning brief and transcript days. No row = the
 * default policy; `version` counts saves.
 */
export const AssistantAiPolicyRow = defineEntity({
  name: "AssistantAiPolicyRow",
  tableName: "assistant_ai_policies",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    /** AiPolicy (@academorix/domain ai-policy.ts), validated on save and read with parseAiPolicy. */
    policy: p.json<unknown>(),
    version: p.integer(),
    updatedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * An organization's AI ceiling over its academies (33_ai_policies.up.sql; GLOBAL by design, no
 * tenant column: access is code-enforced in policy/api.ts and policy/store.ts).
 */
export const AssistantAiPolicyCeilingRow = defineEntity({
  name: "AssistantAiPolicyCeilingRow",
  tableName: "assistant_ai_policy_ceilings",
  properties: {
    accountId: publicIdPk("account"),
    /** AiPolicyCeiling, validated on save and read with parseAiPolicyCeiling. */
    ceiling: p.json<unknown>(),
    version: p.integer(),
    updatedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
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
  AssistantApprovalSetRow,
  AssistantBriefScheduleRow,
  AssistantBriefRunRow,
  AssistantChannelProviderRow,
  AssistantChannelConsentRow,
  AssistantChannelLinkRow,
  AssistantConnectorSwitchRow,
  AssistantOutsideApprovalRow,
  AssistantAiPolicyRow,
  AssistantAiPolicyCeilingRow,
  AssistantSavedGuideRow,
  AssistantPlatformGuideRow,
  AssistantAiClientBlockRow,
  MatchReportRow,
  StoryDraftRow,
];

export type AssistantRequest = InferEntity<typeof AssistantRequestRow>;
export type StoryDraft = InferEntity<typeof StoryDraftRow>;
