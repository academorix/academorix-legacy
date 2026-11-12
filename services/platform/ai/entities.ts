import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p } from "@mikro-orm/core";

/* ai's tables (see migrations/1_ai.up.sql, 2_ai_usage_monthly.up.sql). None ever holds a prompt or an output. */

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
    /** The step within that question (1..6); credits count step 1 only. */
    step: p.integer().nullable(),
    cacheReadTokens: p.integer().default(0),
    cacheWriteTokens: p.integer().default(0),
    serverToolUses: p.integer().default(0),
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
  },
});

/**
 * Work metered into AI credits that is not a model call (migration 20): a video job's GPU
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

export const ENTITIES = [AiSettingsRow, AiUsageRow, AiUsageMonthlyRow, AiExternalUsageRow];
