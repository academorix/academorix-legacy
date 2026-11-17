import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of settings's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Values of pii keys are personal (AGENTS.md), so every value column that can hold a tenant or
 * user value, and the history of it, is personal. Platform values are operator-set and internal.
 * Secrets are only ever ciphertext or a wrapped key.
 */
export const FIELD_CLASSES = defineFieldClasses({
  PlatformValueRow: {
    key: "internal",
    value: "internal",
    cleared: "internal",
    enforced: "internal",
    version: "internal",
    seq: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  UserValueRow: {
    userId: "internal",
    key: "internal",
    value: "personal",
    cleared: "internal",
    version: "internal",
    seq: "internal",
    updatedAt: "internal",
  },
  GlobalHistoryRow: {
    id: "internal",
    layer: "internal",
    ref: "internal",
    key: "internal",
    before: "personal",
    after: "personal",
    version: "internal",
    actor: "internal",
    reason: "internal",
    at: "internal",
  },
  ScopeValueRow: {
    tenantId: "internal",
    scopeKind: "internal",
    scopeRef: "internal",
    key: "internal",
    value: "personal",
    cleared: "internal",
    enforced: "internal",
    version: "internal",
    seq: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  ValueHistoryRow: {
    id: "internal",
    tenantId: "internal",
    scopeKind: "internal",
    scopeRef: "internal",
    key: "internal",
    before: "personal",
    after: "personal",
    version: "internal",
    actor: "internal",
    at: "internal",
  },
  SecretValueRow: {
    tenantId: "internal",
    key: "internal",
    ciphertext: "secret",
    seq: "internal",
    setBy: "internal",
    setAt: "internal",
  },
  TenantDataKeyRow: {
    tenantId: "internal",
    wrappedKey: "secret",
    kekId: "internal",
    createdAt: "internal",
  },
});
