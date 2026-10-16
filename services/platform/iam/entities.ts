import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/** A role or a single permission given to a user on a scope path (covers every descendant). */
export const GrantRow = defineEntity({
  name: "GrantRow",
  tableName: "grants",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("grant"),
    ...scopedColumns(),
    subjectUserId: publicIdRef("user"),
    role: p.text().nullable(),
    permission: p.text().nullable(),
    conditions: p.array().columnType("text[]").defaultRaw("'{}'"),
    startsAt: p.datetime().columnType("timestamptz").nullable(),
    expiresAt: p.datetime().columnType("timestamptz").nullable(),
    note: p.text().nullable(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
    revokedAt: p.datetime().columnType("timestamptz").nullable(),
    revokedBy: publicIdRef("user").nullable(),
    /** The organization (`acc_…`) whose role this grant materialises; null = given here. */
    originAccountId: publicIdRef("account").nullable(),
  },
});

/** Bumped on every grant change for (tenant, user); the grants cache compares it. */
export const GrantVersion = defineEntity({
  name: "GrantVersion",
  tableName: "grant_versions",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    userId: publicIdPk("user").fieldName("user_id"),
    version: p.bigint("number"),
  },
});

export type Grant = InferEntity<typeof GrantRow>;
