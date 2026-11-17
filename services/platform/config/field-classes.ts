import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of config's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * No person data is stored beyond user ids (AGENTS.md). The release policy and the platform status
 * banner are served to every signed-out client, so they are public.
 */
export const FIELD_CLASSES = defineFieldClasses({
  ReleasePolicyRow: {
    platform: "public",
    minimumVersion: "public",
    forceUpdateBelow: "public",
    updateUrl: "public",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  PlatformStatusRow: {
    id: "internal",
    state: "public",
    message: "public",
    until: "public",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  FlagOverrideGlobalRow: {
    key: "internal",
    value: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  FlagOverrideTenantRow: {
    tenantId: "internal",
    key: "internal",
    value: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  FlagOverrideUserRow: {
    userId: "internal",
    key: "internal",
    value: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  OverrideHistoryRow: {
    id: "internal",
    layer: "internal",
    subject: "internal",
    key: "internal",
    before: "internal",
    after: "internal",
    reason: "internal",
    actor: "internal",
    idempotencyKey: "internal",
    at: "internal",
  },
  PlatformChangeHistoryRow: {
    id: "internal",
    kind: "internal",
    subject: "internal",
    before: "internal",
    after: "internal",
    reason: "internal",
    actor: "internal",
    idempotencyKey: "internal",
    at: "internal",
  },
});
