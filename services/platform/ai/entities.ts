import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p } from "@mikro-orm/core";

/* ai's tables (see migrations/1_ai.up.sql). Neither ever holds a prompt or an output. */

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
  },
});

export const ENTITIES = [AiSettingsRow, AiUsageRow];
