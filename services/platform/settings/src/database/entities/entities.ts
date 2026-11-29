import { publicIdPk, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p } from "@mikro-orm/core";

/*
 * settings' tables. Reads and writes go through SQL inside `withTenant` / `withGlobal` (the
 * write path needs `nextval('settings_seq')` and row locks in one statement); the entities
 * describe the schema so `migrations.test.ts` catches drift between them and the SQL.
 */

const ts = () => p.datetime().columnType("timestamptz");
const jsonb = () => p.json<unknown>().nullable();

/** Platform-scope values. Global by design: only an operator writes them (code). */
export const PlatformValueRow = defineEntity({
  name: "PlatformValueRow",
  tableName: "platform_values",
  properties: {
    key: p.text().primary(),
    value: jsonb(),
    cleared: p.boolean(),
    enforced: p.boolean(),
    version: p.integer(),
    seq: p.bigint("number"),
    updatedBy: p.text(),
    updatedAt: ts(),
  },
});

/** A person's own values across academies. Global by design: owner-only (code). */
export const UserValueRow = defineEntity({
  name: "UserValueRow",
  tableName: "user_values",
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    key: p.text().primary(),
    value: jsonb(),
    cleared: p.boolean(),
    version: p.integer(),
    seq: p.bigint("number"),
    updatedAt: ts(),
  },
});

/** Append-only history of platform and user values (masked by sensitivity). */
export const GlobalHistoryRow = defineEntity({
  name: "GlobalHistoryRow",
  tableName: "global_history",
  properties: {
    id: publicIdPk("event"),
    layer: p.text(),
    ref: p.text(),
    key: p.text(),
    before: jsonb(),
    after: jsonb(),
    version: p.integer(),
    actor: p.text(),
    /** The operator's reason (platform layer only; null for user rows and older rows). */
    reason: p.text().nullable(),
    at: ts(),
  },
});

/** Tenant, node and per-tenant user values. */
export const ScopeValueRow = defineEntity({
  name: "ScopeValueRow",
  tableName: "scope_values",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    scopeKind: p.text().primary(),
    scopeRef: p.text().primary(),
    key: p.text().primary(),
    value: jsonb(),
    cleared: p.boolean(),
    enforced: p.boolean(),
    version: p.integer(),
    seq: p.bigint("number"),
    updatedBy: p.text(),
    updatedAt: ts(),
  },
});

/** Append-only history of tenant-owned values (masked by sensitivity), kept 7 years. */
export const ValueHistoryRow = defineEntity({
  name: "ValueHistoryRow",
  tableName: "value_history",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("event"),
    ...tenantColumns(),
    scopeKind: p.text(),
    scopeRef: p.text(),
    key: p.text(),
    before: jsonb(),
    after: jsonb(),
    version: p.integer(),
    actor: p.text(),
    at: ts(),
  },
});

/** Tenant-provided secrets: ciphertext only, never returned to a client. */
export const SecretValueRow = defineEntity({
  name: "SecretValueRow",
  tableName: "secret_values",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    key: p.text().primary(),
    ciphertext: p.text().nullable(),
    seq: p.bigint("number"),
    setBy: p.text(),
    setAt: ts(),
  },
});

/** Each academy's data key, sealed by the SettingsEnvelopeKey keyring. */
export const TenantDataKeyRow = defineEntity({
  name: "TenantDataKeyRow",
  tableName: "tenant_data_keys",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    wrappedKey: p.text(),
    kekId: p.text(),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  PlatformValueRow,
  UserValueRow,
  GlobalHistoryRow,
  ScopeValueRow,
  ValueHistoryRow,
  SecretValueRow,
  TenantDataKeyRow,
];
