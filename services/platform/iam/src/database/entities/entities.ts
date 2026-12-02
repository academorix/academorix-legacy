import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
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
    /** ACA-1372: a volunteer here (their grants lose medical, safeguarding and payroll). */
    volunteer: p.boolean().default(false),
    /** ACA-1372: the day they turn 18 while that is ahead (`YYYY-MM-DD`), never a date of birth. */
    adultOn: p.text().nullable(),
  },
});

/** An academy-defined role (ADR 0032): a named set of permissions from the key permission groups. */
export const CustomRoleRow = defineEntity({
  name: "CustomRoleRow",
  tableName: "custom_roles",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("customRole"),
    ...tenantColumns(),
    name: p.text(),
    description: p.text().nullable(),
    /** Permission-group id -> "full" | "read". */
    groups: p.json<Record<string, string>>(),
    /** The permission keys expanded at the last save. */
    permissions: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdBy: publicIdRef("user").nullable(),
    updatedBy: publicIdRef("user").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

export type Grant = InferEntity<typeof GrantRow>;

export type CustomRole = InferEntity<typeof CustomRoleRow>;
