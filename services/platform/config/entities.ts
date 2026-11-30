import { publicIdPk, publicIdRef, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Entity schemas for config's tables (migrations/*.up.sql). The store reads and writes
 * through SQL in `store.ts` (small upserts with jsonb values); these schemas exist so
 * `migrations.test.ts` can prove entities and migrations describe the same columns, and so the
 * tenant-owned table carries the ORM tenant guard.
 */

const ts = () => p.datetime().columnType("timestamptz");

export const ReleasePolicyRow = defineEntity({
  name: "ReleasePolicyRow",
  tableName: "release_policies",
  properties: {
    platform: p.text().primary(),
    minimumVersion: p.text(),
    forceUpdateBelow: p.text(),
    updateUrl: p.text().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const PlatformStatusRow = defineEntity({
  name: "PlatformStatusRow",
  tableName: "platform_status",
  properties: {
    id: p.integer().primary().autoincrement(false),
    state: p.text(),
    message: p.text().nullable(),
    until: ts().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const FlagOverrideGlobalRow = defineEntity({
  name: "FlagOverrideGlobalRow",
  tableName: "flag_overrides_global",
  properties: {
    key: p.text().primary(),
    value: p.json<unknown>(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** Tenant-owned (RLS ENABLE + FORCE). */
export const FlagOverrideTenantRow = defineEntity({
  name: "FlagOverrideTenantRow",
  tableName: "flag_overrides_tenant",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    key: p.text().primary(),
    value: p.json<unknown>(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** Global by design: a user spans academies. */
export const FlagOverrideUserRow = defineEntity({
  name: "FlagOverrideUserRow",
  tableName: "flag_overrides_user",
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    key: p.text().primary(),
    value: p.json<unknown>(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** Global, append-only (trigger). */
export const OverrideHistoryRow = defineEntity({
  name: "OverrideHistoryRow",
  tableName: "override_history",
  properties: {
    id: p.uuid().primary(),
    layer: p.text(),
    subject: p.uuid().nullable(),
    key: p.text(),
    before: p.json<unknown>().nullable(),
    after: p.json<unknown>().nullable(),
    reason: p.text(),
    actor: p.uuid(),
    idempotencyKey: p.text().nullable(),
    at: ts(),
  },
});

/** Global, append-only (trigger): every release-policy and platform-status change. */
export const PlatformChangeHistoryRow = defineEntity({
  name: "PlatformChangeHistoryRow",
  tableName: "platform_change_history",
  properties: {
    id: p.uuid().primary(),
    kind: p.text(),
    subject: p.text(),
    before: p.json<unknown>().nullable(),
    after: p.json<unknown>(),
    reason: p.text(),
    actor: p.uuid(),
    idempotencyKey: p.text().nullable(),
    at: ts(),
  },
});

/**
 * Global, append-only (trigger): every attestation of an attestation flag (ACA-2587, migration 6):
 * who, when, which version, and the override_history row of the same write.
 */
export const FlagAttestationRow = defineEntity({
  name: "FlagAttestationRow",
  tableName: "flag_attestations",
  properties: {
    id: p.uuid().primary(),
    key: p.text(),
    state: p.text(),
    version: p.text(),
    historyId: p.uuid(),
    actor: p.uuid(),
    at: ts(),
  },
});

export const ENTITIES = [
  ReleasePolicyRow,
  PlatformStatusRow,
  FlagOverrideGlobalRow,
  FlagOverrideTenantRow,
  FlagOverrideUserRow,
  OverrideHistoryRow,
  PlatformChangeHistoryRow,
  FlagAttestationRow,
];

export type FlagOverrideTenantEntity = InferEntity<typeof FlagOverrideTenantRow>;
