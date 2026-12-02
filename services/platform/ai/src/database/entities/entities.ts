import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p } from "@mikro-orm/core";

/* ai's tables (see migrations/1_ai.up.sql … 14_ai_channel_metering.up.sql). None ever holds a prompt or an output. */

const ts = () => p.datetime().columnType("timestamptz");

/** One row per academy once an admin has saved the settings; no row = engine off. */
export const AiSettingsRow = defineEntity({
  name: "AiSettingsRow",
  tableName: "ai_settings",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    enabled: p.boolean(),
    /** default (follow `ai.provider.default`) | anthropic | bedrock (migration 8). */
    provider: p.text(),
    monthlyCap: p.integer().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** Append-only metering: one row per model call (counts only). */
export const AiUsageRow = defineEntity({
  name: "AiUsageRow",
  tableName: "ai_usage",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiCall"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    capability: p.text(),
    provider: p.text(),
    model: p.text(),
    inputTokens: p.integer(),
    outputTokens: p.integer(),
    redactions: p.integer(),
    contextRecords: p.integer(),
    outcome: p.text(),
    createdAt: ts(),
    /** A product tool loop's question (migration 3); null for a one-shot call. */
    turnId: p.uuid().nullable(),
    /** The step within that question (1..6; 0 = a side task such as the classifier, migration 9); credits count step 1 only. */
    step: p.integer().nullable(),
    cacheReadTokens: p.integer().default(0),
    cacheWriteTokens: p.integer().default(0),
    serverToolUses: p.integer().default(0),
    /** Provider cost in whole micro-US$ (migration 4, ADR 0038), every outcome. */
    costMicros: p.bigint("number").default(0),
    /** The row's share of its question's rounded credits; 0 unless `outcome = 'ok'`. */
    credits: p.integer().default(0),
    /** The price table the row was charged with (prices.ts); null for rows before migration 4. */
    priceVersion: p.text().nullable(),
    /** The assistant conversation the question belongs to, when there is one. */
    conversationId: p.uuid().nullable(),
    /** Which pool paid: plan | top_up. */
    source: p.text().default("plan"),
    /** The Bedrock Region the call ran in (migration 8); null on the Claude API. */
    region: p.text().nullable(),
    /**
     * The model tier the call ran on: deep | main | fast (migration 12) | vision (a call with an
     * image, migration 13); null before migration 12.
     */
    tier: p.text().nullable(),
    /**
     * The Assistant's quality mode the call ran in: fast | balanced | smart (migration 15,
     * ACA-1515); a mode word, never a model. Null when no mode applied or before migration 15.
     */
    qualityMode: p.text().nullable(),
    /** On a fallback's row: the model the first attempt ran on (migration 12); else null. */
    fallbackFrom: p.text().nullable(),
    /** Why it moved: timeout | overload | server_error | throttle (migration 12); else null. */
    fallbackTrigger: p.text().nullable(),
    /**
     * The channel the call served (ACA-2751, migration 14): in_app | whatsapp | telegram | email |
     * apple | brief, named by the calling service; the credits are the in-app ones.
     */
    channel: p.text().default("in_app"),
  },
});

/**
 * Monthly totals per capability, provider and outcome (DPIA C7): what is left of ai_usage after
 * the retention period. No user id, prompt or output.
 */
export const AiUsageMonthlyRow = defineEntity({
  name: "AiUsageMonthlyRow",
  tableName: "ai_usage_monthly",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    month: p.text(),
    capability: p.text(),
    provider: p.text(),
    outcome: p.text(),
    calls: p.integer(),
    inputTokens: p.integer(),
    outputTokens: p.integer(),
    /** Credits and provider cost totals (migration 4), kept after the fold. */
    credits: p.integer().default(0),
    costMicros: p.bigint("number").default(0),
    /** The channel the calls served (ACA-2751, migration 14); part of the fold's key. */
    channel: p.text().default("in_app"),
  },
});

/** An owner's per-member monthly cap override (credits; 0 = no cap). Migration 4. */
export const AiMemberCapRow = defineEntity({
  name: "AiMemberCapRow",
  tableName: "ai_member_caps",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    cap: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/**
 * One sent 80% / 100% alert per (tenant, month, pool, threshold). Migration 4; `pool` (credits |
 * video) migration 7, so each allowance alerts on its own.
 */
export const AiCreditAlertRow = defineEntity({
  name: "AiCreditAlertRow",
  tableName: "ai_credit_alerts",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    month: p.text(),
    threshold: p.integer(),
    sentAt: ts(),
    pool: p.text().default("credits"),
  },
});

/** A turn's 1-credit reservation until its first step is metered (expires after 10 min). */
export const AiCreditHoldRow = defineEntity({
  name: "AiCreditHoldRow",
  tableName: "ai_credit_holds",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    turnId: p.uuid().nullable(),
    source: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
  },
});

/**
 * Platform metering (phase 4, migration 5): calls made for no academy — the operator's assist and
 * the public help chat. Counts only; no tenant, user, IP, prompt or output. Access in code.
 */
export const AiPlatformUsageRow = defineEntity({
  name: "AiPlatformUsageRow",
  tableName: "ai_platform_usage",
  properties: {
    id: p.uuid().primary(),
    bucket: p.text(),
    capability: p.text(),
    provider: p.text(),
    model: p.text(),
    inputTokens: p.integer(),
    outputTokens: p.integer(),
    costMicros: p.bigint("number"),
    outcome: p.text(),
    createdAt: ts(),
  },
});

/**
 * The platform's AI spend a calendar month (migration 10, budget.ts): every academy and platform
 * bucket together, integer micro-US$. Not tenant data; no user or academy.
 */
export const AiPlatformSpendRow = defineEntity({
  name: "AiPlatformSpendRow",
  tableName: "ai_platform_spend",
  properties: {
    month: p.text().primary(),
    costMicros: p.bigint("number"),
    updatedAt: ts(),
  },
});

/** One row per (month, threshold) platform spend alert sent (migration 10). */
export const AiPlatformBudgetAlertRow = defineEntity({
  name: "AiPlatformBudgetAlertRow",
  tableName: "ai_platform_budget_alerts",
  properties: {
    id: p.uuid().primary(),
    month: p.text(),
    threshold: p.integer(),
    sentAt: ts(),
  },
});

/**
 * Work metered into AI credits that is not a model call (migration 6): a video job's GPU
 * seconds. One row per job (`refId`); counts and integer micro-US$ only, no user id.
 */
export const AiExternalUsageRow = defineEntity({
  name: "AiExternalUsageRow",
  tableName: "ai_external_usage",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("aiExternalUsage"),
    ...tenantColumns(),
    capability: p.text(),
    provider: p.text(),
    refId: p.text(),
    gpuSeconds: p.integer(),
    costMicros: p.integer(),
    credits: p.integer(),
    priceVersion: p.text(),
    createdAt: ts(),
  },
});

/**
 * One Video Analytics job's videos (migration 7): reserved when the job is accepted, settled when
 * it finishes, released (no longer counted) when it fails or is cancelled. Counts and ids only.
 */
export const AiVideoUsageRow = defineEntity({
  name: "AiVideoUsageRow",
  tableName: "ai_video_usage",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    refId: p.text(),
    minutes: p.integer(),
    videos: p.integer(),
    planVideos: p.integer(),
    topUpVideos: p.integer(),
    /** reserved | settled | released */
    status: p.text(),
    /** failed | cancelled | unpaid (released rows only). */
    releaseReason: p.text().nullable(),
    createdAt: ts(),
    settledAt: ts().nullable(),
    releasedAt: ts().nullable(),
    /** When the row was handed to video-allowance (ACA-2797, migration 16); null = still ai's. */
    carvedAt: ts().nullable(),
  },
});

/**
 * Outside-assistant MCP calls (ACA-2751, migration 14): counted, never charged (the model runs on
 * the person's own plan with that app). One row per (member, app, month). Ids, a public app name
 * and counts only; never a tool's arguments or output.
 */
export const AiOutsideCallRow = defineEntity({
  name: "AiOutsideCallRow",
  tableName: "ai_outside_calls",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    /** The app's client id, or `personal_token` for the person's own pasted token. */
    clientId: p.text(),
    /** The app's public name when the grant carries one. */
    clientName: p.text().nullable(),
    /** YYYY-MM (UTC). */
    month: p.text(),
    calls: p.integer().default(0),
    refused: p.integer().default(0),
    updatedAt: ts(),
  },
});

/**
 * What one send on a chat app or email cost the platform, per academy (ACA-2751, migration 14):
 * channel, kind, the provider's message id or our run id, messages and integer micro-US$ priced
 * with `CHANNEL_PRICES` (channel-metering-rule.ts). Never a number, an address or a body.
 */
export const AiChannelCostRow = defineEntity({
  name: "AiChannelCostRow",
  tableName: "ai_channel_costs",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    channel: p.text(),
    kind: p.text(),
    refId: p.text(),
    messages: p.integer(),
    costMicros: p.bigint("number"),
    priceVersion: p.text(),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  AiSettingsRow,
  AiUsageRow,
  AiUsageMonthlyRow,
  AiMemberCapRow,
  AiCreditAlertRow,
  AiCreditHoldRow,
  AiPlatformUsageRow,
  AiPlatformSpendRow,
  AiPlatformBudgetAlertRow,
  AiExternalUsageRow,
  AiVideoUsageRow,
  AiOutsideCallRow,
  AiChannelCostRow,
];
